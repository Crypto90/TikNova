/* VacuumAdventure on a phone, a tablet or a TV: what stands where the program on a computer stands (tiknova/alone.py), for a device without Python.

   The page is the same as everywhere. What it asks of /api/… is answered here, in the page: what is kept, the levels that are sold (levels.js), the
   language, the controller. Only what no page can do is left to the small shell around it (mobile/), and that knows nothing of the game:

     to the shell    { what: "keep", name, text }              write this down, it is there again at the next start
                     { what: "http", id, method, url, fields } ask the shop
                     { what: "pull", id, url, fields, most }   fetch a file and put it aside; "names", "unpack" { level, text }, "drop": what becomes of it
                     { what: "update", id, url, size, sha256 }   a newer version of the game: fetch it, and let the system ask the player (versions.js)
                     { what: "visit", id, url }                show this in the browser: { fine }, false where there is none
                     { what: "quit" } · { what: "aside" }      the player has had enough; or only looks at something else
                     { what: "begun" }                         a game is there: SHELL_START.fell, that the last one ended by itself, has been read
                     { what: "feel", feel }                    how the controller shakes: [slow motor, quick motor, left trigger, right trigger]
     from the shell  SHELL_START { kept: { name: text }, packs: { level: text }, tag, kind, system, memory }, before anything else (/shell.js).
                     tag: the language of the device, such as "de-DE"; kind: "phone", "tablet" or "tv"; system: "android" or "ios"; memory in megabytes
                     SHELL.answer(id, said)                    what became of a question; { error } if nothing did
                     SHELL.hear("pads", { pads, used }) · SHELL.hear("now", { axes, down })
                     SHELL.hear("back")                        the button or the gesture that leads back; SHELL.hear("edges", [left, top, right, bottom]),
                                                               how much of the screen is covered there, in points
                     SHELL.hear("rest", true / false)          another app is in front, or this one is again
   Everything goes through one string in each direction, so that every system can carry it.
   scripts/phone.py puts the files together. A page stands there once for every language (/de/home.html); /index.html chooses it (first.js). */
(function () {
  "use strict";
  const INFO = window.PHONE_INFO, START = window.SHELL_START || { kept: {}, packs: {} }, page = document.documentElement, LANGUAGE = window.TN_LANG;
  const carry = window.SHELL_SEND || (window.ANDROID ? function (text) { window.ANDROID.say(text); } : function (text) { window.webkit.messageHandlers.shell.postMessage(text); });
  const GAME = ["home", "home_game", "shine", "shine_game", "last_look", "gift_presets", "twitch"], FEELS = ["off", "soft", "medium", "strong"], LONGEST = 2000000;      // as in tiknova/alone.py and tiknova/pads.py
  const parsed = function (text) { try { return JSON.parse(text); } catch (error) { return null; } };
  page.dataset.phone = START.kind || "phone"; page.dataset.system = START.system || "";

  // ── The way to the shell ──
  let number = Math.floor(Math.random() * 1e9);                    // what the page before this one has asked is answered into the void
  const waiting = {}, heard = {};
  const send = function (what, data) { carry(JSON.stringify(Object.assign({ what: what }, data))); };
  const ask = function (what, data) { return new Promise(function (fine, wrong) { number += 1; waiting[number] = [fine, wrong]; send(what, Object.assign({ id: number }, data)); }); };
  const tell = function (name, data) { Promise.resolve().then(function () { (heard[name] || []).forEach(function (run) { run(data); }); }); };

  // ── What is kept ──
  const kept = Object.assign({}, START.kept);
  const read = function (name) { return Object.hasOwn(kept, name) ? kept[name] : null; };
  const keep = function (name, text) { if (kept[name] === text) return; kept[name] = text; send("keep", { name: name, text: text }); };
  const settings = function (name, usual) { return Object.assign({}, usual, parsed(read(name) || "")); };
  const world = page.dataset.role; keep("start", JSON.stringify({ world: world }));      // the game that was played last is the one that opens next
  // The picture begins with the setting that needs less, and goes back to it after the system has ended the game for want of memory.
  if (!read(world) || START.fell) { const now = parsed(read(world) || "") || {}; now.quality = "low"; keep(world, JSON.stringify(now)); }
  send("begun");
  /** What the rules write down. */
  const write = function (what) {
    if (!what || typeof what !== "object" || Object.keys(what).some(function (name) { return !GAME.includes(name); })) return false;
    const texts = Object.keys(what).map(function (name) { return [name, JSON.stringify(what[name])]; });
    if (texts.some(function (one) { return one[1].length > LONGEST; })) return false;
    texts.forEach(function (one) { keep(one[0], one[1]); }); return true;
  };

  // ── The levels that are sold ──
  const levels = world !== "home" ? null : LEVELS.open(INFO, {
    clock: function () { return Date.now() / 1000; }, language: function () { return LANGUAGE; }, read: read, keep: keep, packs: START.packs, tell: function () { tell("home_levels_updated", {}); },
    post: function (url, fields) { return ask("http", { method: "POST", url: url, fields: fields }); }, ask: function (url, fields) { return ask("http", { method: "GET", url: url, fields: fields }); },
    pull: function (url, fields, most) { return ask("pull", { url: url, fields: fields, most: most }); }, names: function () { return ask("names").then(function (said) { return said.names; }); },
    file: function (level, name) { return fetch("/levels/home/" + level + "/" + name).then(function (answer) { return answer.ok ? answer.text() : ""; }); },
    unpack: function (level, text) { return ask("unpack", { level: level, text: text }).then(function (said) { return said.before; }); }, drop: function () { return ask("drop"); },
  });
  if (levels) { const look = function () { levels.then(function (it) { return it.keepUp(); }).catch(function () { /* the next time */ }); }; setTimeout(look, 20000); setInterval(look, 1800000); }

  // ── Newer versions of the game (tiknova/updater.py) ──
  const versions = VERSIONS.open(INFO, {
    clock: function () { return Date.now() / 1000; }, read: read, keep: keep, tell: function (state) { tell("update_status", state); }, installs: START.system === "android",
    ask: function (url) { return ask("http", { method: "GET", url: url, fields: {} }); }, install: function (it) { return ask("update", it); },
  });
  setTimeout(function () { versions.look(); }, 6000); setInterval(function () { versions.look(); }, 1800000);

  // ── The controller (tiknova/pads.py) ──
  const pads = { pads: [], used: null };
  const wishes = function () { const it = settings("controller", { on: true, feel: "soft", triggers: true, flip: false }); return { on: !!it.on, feel: FEELS.includes(it.feel) ? it.feel : "soft", triggers: !!it.triggers, flip: !!it.flip }; };
  const known = function (one) { const kind = PAD.kindOf(one.about + " " + one.name); return { id: one.id, name: one.name, kind: kind, labels: PAD.LETTERS[kind] || ["A", "B", "X", "Y"], link: one.link || "", battery: one.battery === undefined ? null : one.battery, shakes: !!one.shakes, trigger_shakes: false, heavy: false, shines: false }; };
  const controllers = function () { return { config: wishes(), library: "shell", why: "", pads: window.PAD ? pads.pads.map(known) : [], used: pads.used, refused: 0 }; };      // the shell may say it before static/js/pad.js is there: the page asks again when it is
  const wish = function (data) {
    const next = wishes(); ["on", "triggers", "flip"].forEach(function (name) { if (name in data) next[name] = !!data[name]; });
    if ("feel" in data) { if (!FEELS.includes(data.feel)) return { success: false, error: "There is no such strength." }; next.feel = data.feel; }
    keep("controller", JSON.stringify(next)); tell("pad_state", controllers()); return Object.assign({ success: true }, controllers());
  };
  let greeted = false, felt = -1;
  const said = {
    pad_here: function () { if (!greeted) { greeted = true; tell("pad_state", controllers()); } },
    pad_feel: function (data) { if (data.n > felt) { felt = data.n; send("feel", { feel: data.feel }); } },
  };

  window.SHELL = {
    answer: function (id, what) { const one = waiting[id]; delete waiting[id]; if (one) if (what && what.error) one[1](new Error(what.error)); else one[0](what); },
    hear: function (name, data) {
      if (name === "now") { tell("pad_now", data); return; }
      if (name === "rest") { rest(data); return; }
      if (name === "version_part") { versions.part(data); return; }
      if (name === "version_ended") { versions.ended(data); return; }
      if (name === "back") { if (window.ALONE && ALONE.back) ALONE.back(); return; }
      if (name === "edges") { ["left", "top", "right", "bottom"].forEach(function (side, n) { page.style.setProperty("--edge-" + side, (data[n] || 0) + "px"); }); return; }
      if (name !== "pads") { tell(name, data); return; }
      pads.used = data.used; pads.pads = data.pads;
      tell("pad_state", controllers());
    },
    send: send, levels: levels,
  };

  // ── What the page asks ──
  const speaks = function () { return { success: true, language: LANGUAGE, chosen: settings("ui", { language: "" }).language, audience: LANGUAGE, chosen_audience: "", languages: INFO.languages, version: INFO.version }; };
  const TWITCH = "https://www.twitch.tv/activate?device-code=";      // where the player allows the game to read their chat (twitch.js); as in tiknova/alone.py
  const answers = {
    "alone/seat": async function () { const all = {}; GAME.forEach(function (name) { const value = parsed(read(name) || ""); if (value) all[name] = value; }); return { success: true, granted: true, kept: all, levels: levels ? (await levels).known() : null, window: false, version: INFO.version, phone: page.dataset.phone }; },
    "alone/here": function () { return { success: true, granted: true }; },
    "alone/keep": function (data) { return { success: write(data.kept) }; },
    "alone/leave": function (data) { write(data.kept || {}); return { success: true }; },
    "alone/levels": async function () { return { success: true, levels: levels ? (await levels).known() : null }; },
    "alone/quit": function () { send("quit"); return { success: true }; },
    "alone/visit": async function (data) { const what = String(data.what || ""), code = String(data.code || ""), url = what === "update" ? versions.now().page : what === "twitch" ? /^[A-Za-z0-9]{4,20}$/.test(code) ? TWITCH + code : "" : Object.hasOwn(INFO.family, what) ? INFO.family[what] : levels ? (await levels).offer(what) : ""; if (!url) return null; return { success: (await ask("visit", { url: url })).fine, address: url }; },
    "i18n": function (data, asked) { if (asked && "language" in data) { const code = String(data.language || ""); if (!code || INFO.languages.some(function (one) { return one.code === code; })) keep("ui", JSON.stringify({ language: code })); } return speaks(); },
    "update": function () { return versions.now(); },
    "update/check": async function () { return Object.assign(await versions.check(), { update: versions.now() }); },
    "update/install": function () { versions.install(); return { success: true, update: versions.now() }; },      // the answer does not wait for the download
    "update/config": function (data) { return Object.assign(versions.config(data.auto_check), { update: versions.now() }); },
    "controller": function () { return Object.assign({ success: true }, controllers()); },
    "controller/config": function (data) { return wish(data); },
    "play/fullscreen": function () { return { success: true }; },      // it fills the screen already
  };
  const answer = async function (path, data, asked) {
    const level = /^\/levels\/home\/([a-z0-9]+)\/scripts$/.exec(path), trade = /^\/api\/home\/levels\/([a-z]+)$/.exec(path), name = path.slice(5);
    if (level) { const it = levels && await (await levels).scripts(level[1]); return it ? Object.assign({ success: true }, it) : null; }
    if (trade) return levels ? (await levels).act(trade[1], data) : null;
    return Object.hasOwn(answers, name) ? answers[name](data, asked) : null;
  };
  const outside = window.fetch;
  window.fetch = function (address, options) {
    const path = typeof address === "string" ? address.split("?")[0] : "";
    if (!path.startsWith("/api/") && !/^\/levels\/home\/[a-z0-9]+\/scripts$/.test(path)) return outside.apply(window, arguments);
    const asked = !!options && options.method === "POST";
    return answer(path, asked && parsed(options.body) || {}, asked).then(function (it) { return new Response(JSON.stringify(it || { success: false }), { status: it ? 200 : 404, headers: { "Content-Type": "application/json" } }); });
  };
  /** The page is being closed: there is no time for a question, and none is needed. */
  window.PHONE = {
    leave: function (what) { return write(what); },
    /** To another page of the game, or to this one again: always past the first page, which knows the language. */
    go: function (address) { if (address) keep("start", JSON.stringify({ world: address.split("/").pop() })); location.replace("/index.html"); },
  };

  // ── Another app is in front ──
  // Nothing is heard then, and everything is written down: the system may end this one without a word.
  const sounds = [], Context = window.AudioContext || window.webkitAudioContext;
  if (Context) window.AudioContext = window.webkitAudioContext = class extends Context { constructor() { super(...arguments); sounds.push(this); } };
  const rest = function (on) {
    if (on && window.ALONE && ALONE.rest) ALONE.rest();
    if (!on && versions.now().stage === "installing") setTimeout(function () { versions.ended("declined"); }, 20000);      // the game is still here: nobody has said yes
    sounds.forEach(function (one) { (on ? one.suspend() : one.resume()).catch(function () { /* it was closed */ }); });
  };

  // ── Where the page listens for what the program says ──
  window.io = function () {
    const socket = { connected: true, on: function (name, run) { (heard[name] = heard[name] || []).push(run); return socket; }, emit: function (name, data) { if (Object.hasOwn(said, name)) said[name](data); return socket; } };
    socket.volatile = socket; return socket;
  };
})();
