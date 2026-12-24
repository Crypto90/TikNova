/* Run by tests/test_round2_rules.py: the Goals table and its editor, the Reset of the Controls dock, sounds that are played for
 * every gift of a combo, and fields whose value the server refused. The pages' own scripts run here with stand-ins for the page. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const read = function (...parts) { return fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8"); };
const settled = function () { return new Promise(function (resolve) { setImmediate(resolve); }); };

/** A thing of the page: it remembers what is set on it. */
function element(more) {
  const names = new Set(), attributes = {};
  return Object.assign({ style: {}, dataset: {}, value: "", textContent: "", children: [],
    classList: { add: (n) => names.add(n), remove: (n) => names.delete(n), toggle: (n, on) => (on ? names.add(n) : names.delete(n)), contains: (n) => names.has(n) },
    setAttribute(name, value) { attributes[name] = value; }, removeAttribute(name) { delete attributes[name]; }, getAttribute(name) { return name in attributes ? attributes[name] : null; },
    addEventListener() {}, focus() {}, matches() { return true; }, appendChild() {}, closest() { return this; } }, more);
}

// ── The Goals table and its editor ──────────────────────────────────────────
async function goalsPage() {
  const handlers = {}, sent = [], heard = {}, parts = {};
  let builds = 0, tab = null, form = {}, confirmed = true;
  const row = function (id) { return parts[id] || (parts[id] = { id: id, "[data-bar]": element(), "[data-numbers]": element(), "input[type=checkbox]": element({ checked: true }) }); };
  const page = {};
  const TN = {
    $(selector, root) {
      if (root) return root[selector];
      const one = /^#goals-body \[data-id="(\d+)"\]$/.exec(selector);
      return one ? row(Number(one[1])) : page[selector] || (page[selector] = element());
    },
    typing() {}, html() { return "markup"; }, raw: (x) => x, setHTML(target) { if (target === "#goals-body") builds += 1; }, t: (text) => text,
    api: async () => ({ goals: list() }), post: async (url, body) => { sent.push(["POST", url, body]); return {}; }, put: async (url, body) => { sent.push(["PUT", url, body]); return {}; },
    fmt: { num: (n) => String(n) }, overlayUrl: (x) => x, linkUrl: (x) => x, on(name, fn) { handlers[name] = fn; }, tab(_name, definition) { tab = definition; }, socket: { on(name, fn) { heard[name] = fn; } },
    fillRules: async () => {}, form: { read: () => Object.assign({}, form), fill(_id, data) { form = Object.assign({}, data, { rule_id: String(data.rule_id) }); } },
    modal: { open() {}, close() {} }, toast() {}, confirm: async () => confirmed,
  };
  let value = 10;
  const list = function () { return [{ id: 1, name: "Likes", goal_type: "like", current_value: value, target_value: 100, active: true, rule_id: 0, style: "x", on_complete: "stay", hide_done: false },
    { id: 2, name: "Here", goal_type: "viewers", current_value: 3, target_value: 5, active: false, rule_id: 0, style: "x", on_complete: "stay", hide_done: false }]; };
  vm.runInNewContext(read("static", "js", "dashboard", "goals.js"), { TN: TN, console: console });
  tab.init(); await tab.show();
  assert.strictEqual(builds, 1);
  for (value = 11; value <= 60; value += 1) heard.goals_updated({ goals: list() });      // a rush of likes
  assert.strictEqual(builds, 1, "the table was built anew while likes were counted, which swallows clicks");
  assert.strictEqual(row(1)["[data-numbers]"].textContent, "60 / 100");
  assert.strictEqual(row(1)["[data-bar]"].style.width, "60%");
  assert.strictEqual(row(2)["input[type=checkbox]"].checked, false, "the switch has to follow a change made elsewhere");
  heard.goals_updated({ goals: list().slice(0, 1) });
  assert.strictEqual(builds, 2, "a goal that was removed has to leave the table");
  heard.goals_updated({ goals: list() });

  // The editor was opened at 61; meanwhile the goal counted on. Only what was changed in the editor is sent.
  await handlers["goals.edit"](element({ dataset: { id: "1" } }));
  TN.$("#goal-id").value = 1;
  form.name = "New name";
  value = 90;
  await handlers["goals.save"]();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent.pop())), ["PUT", "/api/goals/1", { name: "New name" }]);
  await handlers["goals.edit"](element({ dataset: { id: "1" } }));
  form.current_value = 5; form.rule_id = "7";
  await handlers["goals.save"]();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent.pop())), ["PUT", "/api/goals/1", { current_value: 5, rule_id: 7 }]);

  // Counting back to zero asks first.
  confirmed = false; sent.length = 0;
  await handlers["goals.reset"](element({ dataset: { id: "1" } }));
  assert.strictEqual(sent.length, 0, "a goal was set to zero without a question");
  confirmed = true;
  await handlers["goals.reset"](element({ dataset: { id: "1" } }));
  assert.strictEqual(sent[0][1], "/api/goals/1/reset");

  // The number of viewers cannot start again from zero.
  const again = TN.$('#goal-complete option[value="repeat"]'), type = TN.$("#goal-type"), after = TN.$("#goal-complete");
  type.value = "viewers"; after.value = "repeat";
  handlers["goals.fields"]();
  assert.ok(again.hidden && again.disabled && after.value === "stay");
  type.value = "like"; handlers["goals.fields"]();
  assert.ok(!again.hidden && !again.disabled);
}

// ── The dock's Reset ────────────────────────────────────────────────────────
function dock() {
  const source = /\nfunction careful\([\s\S]*?\n\}\n/.exec(read("templates", "dock.html"))[0];
  let now = 1000, timers = [], ran = 0;
  const careful = vm.runInNewContext("(" + source.trim() + ")", {
    Date: { now: () => now }, Promise: Promise, say: (text) => text, setTimeout(fn, ms) { timers.push({ fn: fn, at: now + ms }); return timers.length; }, clearTimeout(id) { if (id) timers[id - 1] = null; },
    fixed(label, run) { return element({ textContent: label, press: run }); },
  });
  const pass = function (ms) { now += ms; timers.forEach(function (timer, index) { if (timer && timer.at <= now) { timers[index] = null; timer.fn(); } }); };
  const node = careful("Reset", function () { ran += 1; });
  node.press();
  assert.strictEqual(ran, 0, "one press was enough"); assert.strictEqual(node.textContent, "Are you sure?"); assert.ok(node.classList.contains("ask"));
  pass(100); node.press(); assert.strictEqual(ran, 0, "a double click was enough");
  pass(3100); assert.strictEqual(node.textContent, "Reset"); assert.ok(!node.classList.contains("ask"));
  node.press(); assert.strictEqual(ran, 0, "the question had been taken back");
  pass(1000); node.press(); assert.strictEqual(ran, 1); assert.strictEqual(node.textContent, "Reset");
  pass(1000); node.press(); assert.strictEqual(ran, 1);
  assert.ok(/careful\("Reset", function \(\) \{ return post\("\/api\/timer\/reset"\)/.test(read("templates", "dock.html")));
}

// ── One sound for every gift of a combo ─────────────────────────────────────
function sounds() {
  function run(times, seconds, broken) {
    let now = 0, timers = [], played = 0, ended = 0;
    const later = function (fn, ms, more) { timers.push({ fn: fn, at: now + ms, more: more }); return timers.length; };
    function Audio(url) {
      const on = {};
      if (url === "/next.mp3") ended = now; else played += 1;                       // the next clip begins when this one is over
      return { duration: seconds, pause() {}, load() {}, removeAttribute() {}, addEventListener(name, fn) { on[name] = fn; }, play() {
        if (broken) return { catch(fn) { fn(new Error("no")); } };
        later(function () { if (on.loadedmetadata) on.loadedmetadata(); }, 5); later(function () { if (on.ended) on.ended(); }, seconds * 1000 + 5);
        return { catch() {} };
      } };
    }
    const window = {};
    vm.runInNewContext(read("static", "js", "speaker.js"), { window: window, Audio: Audio, Math: Math, Date: { now: () => now }, setTimeout: later, clearTimeout(id) { if (id) timers[id - 1] = null; } });
    const speaker = window.makeSpeaker();
    speaker.sound({ url: "/pop.mp3", volume: 0.5, times: times }); speaker.sound({ url: "/next.mp3" });
    for (let step = 0; step < 200000 && !ended && !broken; step += 1) { now += 1; timers.forEach(function (timer, index) { if (timer && timer.at <= now) { timers[index] = null; timer.fn(timer.more); } }); }
    return { done: ended || broken ? 1 : 0, played: played, took: now };
  }
  assert.deepStrictEqual([run(1, 1).played, run(1, 1).done], [1, 1]);
  const combo = run(12, 0.5);
  assert.ok(combo.played === 12 && combo.done === 1 && combo.took < 12 * 500, "twelve pops overlap: " + JSON.stringify(combo));
  const long = run(200, 5);
  assert.ok(long.done === 1 && long.took < 22000, "speech and alerts wait behind this: " + JSON.stringify(long));
  assert.deepStrictEqual([run(20, 1, true).done, run(20, 1, true).played], [1, 1]);
}

// ── A value the server refused ──────────────────────────────────────────────
async function refused() {
  const listeners = {}, field = function (more) { const one = element(more); one.setAttribute("data-change", "x.save"); return one; };
  let works = true;
  const world = { console: { error() {} }, setTimeout() {}, clearTimeout() {}, WeakMap: WeakMap, WeakSet: WeakSet, Promise: Promise, Set: Set, Map: Map, URLSearchParams: URLSearchParams,
    io: () => ({ on() {}, connected: false }), fetch: async () => ({ json: async () => ({ success: true, status: {} }) }), MutationObserver: function () { this.observe = function () {}; }, NodeFilter: {}, localStorage: { getItem() { return null; }, setItem() {} },
    document: { addEventListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); }, querySelector: () => element(), querySelectorAll: () => [], createElement: () => element(), body: element(), documentElement: element(), dispatchEvent() {} },
    CustomEvent: function () {}, location: { hash: "", search: "" }, Audio: function () {} };
  world.window = world;
  vm.runInNewContext(read("static", "js", "speaker.js"), world);
  vm.runInNewContext(read("static", "js", "dashboard", "core.js") + "\n;this.TN = TN;", world);
  world.TN.on("x.save", async function () { if (!works) { const error = new Error("no"); error.handled = true; throw error; } });
  world.TN.tab("live", {});
  try { world.TN.start(); } catch (error) { /* the rest of the page is not here; the listeners are */ }
  const tell = async function (name, target) { listeners[name].forEach(function (fn) { fn({ target: target, preventDefault() {} }); }); await settled(); };
  const change = async function (one, value) { await tell("focusin", one); if (one.type === "checkbox") one.checked = value; else one.value = value; await tell("change", one); };

  works = false;
  const box = field({ type: "checkbox", checked: true, tagName: "INPUT" });
  await change(box, false);
  assert.strictEqual(box.checked, true, "the switch shows off, but the rule still fires");
  const choice = field({ type: "select-one", value: "a", tagName: "SELECT" }), number = field({ type: "number", value: "30", tagName: "INPUT" }), words = field({ type: "text", value: "old", tagName: "INPUT" });
  await change(choice, "b"); assert.strictEqual(choice.value, "a");
  await change(number, "31"); assert.strictEqual(number.value, "30");
  await change(words, "a long text"); assert.strictEqual(words.value, "a long text"); assert.strictEqual(words.getAttribute("aria-invalid"), "true");
  works = true;
  await change(words, "another"); assert.strictEqual(words.getAttribute("aria-invalid"), null);
  await tell("focusin", number); number.value = "40"; await tell("change", number); assert.strictEqual(number.value, "40");
  works = false; number.value = "41"; await tell("change", number);          // the arrow keys change it again and again without leaving the field
  assert.strictEqual(number.value, "40");
  // Safari: a list that is clicked gets no focus, only the press.
  const list = field({ type: "select-one", value: "a", tagName: "SELECT" });
  await tell("pointerdown", list); list.value = "b"; await tell("change", list);
  assert.strictEqual(list.value, "a");
  world.TN.on("x.save", async function (one) { world.TN.mark(one, true); });                    // the tab says that something is still missing (a hotkey without keys)
  await change(words, ""); assert.strictEqual(words.getAttribute("aria-invalid"), "true");
  world.TN.on("x.save", async function () { const error = new Error("no"); error.handled = true; throw error; });
  // A choice that was filled in and is changed without a click or the keyboard (speech control) goes back as well.
  const filled = field({ type: "select-one", value: "a", tagName: "SELECT", name: "look" });
  world.TN.form.fill({ querySelectorAll: () => [filled] }, { look: "b" }); filled.value = "c"; await tell("change", filled);
  assert.strictEqual(filled.value, "b");
  // A click into a field somebody is just typing in must not take the half typed value for the stored one.
  world.document.activeElement = number; number.value = "4"; await tell("pointerdown", number); number.value = "45"; await tell("change", number);
  assert.strictEqual(number.value, "40");
}

// ── The wheel, which saves its segments a moment later ──────────────────────
async function wheel() {
  const handlers = {}, sent = [], marked = new Map();
  let works = false, soon = null, segments = [{ label: "A", color: "#fff", weight: 1, coins: 0, rule_id: "" }, { label: "B", color: "#fff", weight: 1, coins: 0, rule_id: "" }];
  const TN = { $: (name, row) => row ? element({ value: name === '[name="label"]' ? row.label : row.weight }) : element(), $$: () => segments, html() {}, raw() {}, setHTML() {}, api: async () => ({}), overlayUrl: (x) => x, linkUrl: (x) => x, tab() {}, on(name, fn) { handlers[name] = fn; }, socket: { on() {} },
    form: { read: (what) => Object.assign({}, typeof what === "string" ? { look: "gold" } : what) }, debounce(fn) { return function () { soon = fn; }; }, mark(field, wrong) { marked.set(field, wrong); }, typing() {},
    refuse: (why) => new Error(why), post: async (_url, body) => { if (!works) throw new Error("no"); sent.push(body); return { wheel: body }; } };
  vm.runInNewContext(read("static", "js", "dashboard", "wheel.js"), { TN: TN, console: console, Set: Set, document: {} });
  const label = element();
  handlers["wheel.changed"](label); soon(); await settled();
  assert.strictEqual(marked.get(label), true, "a segment the server refused looks as if it was stored");
  works = true; handlers["wheel.changed"](element()); soon(); await settled();
  assert.ok(marked.get(label) === false && sent.length === 1);
  segments = segments.slice(1);
  await assert.rejects(Promise.resolve(handlers["wheel.save"]()), /at least two/);          // so the look goes back as well
}

// ── The Live page when the last follower was removed from the viewers ────────
function lastFollower() {
  const line = /TN\.socket\.on\("last_x_update".*/.exec(read("static", "js", "dashboard", "live.js"))[0], shown = [];
  let hear = null;
  vm.runInNewContext("let followers = 3;" + line, { TN: { socket: { on(_name, fn) { hear = fn; } } }, paintFollower(lastx) { shown.push(lastx.follower && lastx.follower.nickname); } });
  hear({ slot: "follower", username: "mia", nickname: "Mia" }); hear({ slot: "gifter", username: "tom", nickname: "Tom" }); hear({ slot: "follower", username: "", nickname: "" });
  assert.deepStrictEqual(shown, ["Mia", null]);
}

// ── What can happen once for every gift ─────────────────────────────────────
function perGift() {
  const source = read("static", "js", "dashboard", "actions.js");
  const lines = ["PER_GIFT", "perGift"].map(function (name) { return new RegExp("\\n  const " + name + " = .*").exec(source)[0]; });
  const can = vm.runInNewContext(lines.join("") + "\n;perGift");
  assert.ok(can("keystroke") && can("control", "wins_more") && can("control", "wins_less"));
  assert.ok(!can("control", "poll_start") && !can("control", "timer_toggle") && !can("overlay"), "a switch that would do nothing");
}

(async function () {
  await goalsPage();
  dock();
  sounds();
  await refused();
  await wheel();
  perGift();
  lastFollower();
})().catch(function (error) { console.error(error); process.exit(1); });
