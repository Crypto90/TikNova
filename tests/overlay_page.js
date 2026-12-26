// Runs an overlay page in Node, without a browser: just enough of a document, and a clock the test moves itself.
//
//   const page = open("alerts", "?screen=2");      page.send("show_alert", {...});  page.pass(500);
//   page.run("lanes.size")                         reads anything of the page's own script
//   page.hide(); page.show();                      its scene goes away and comes back
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const read = function (name) { return fs.readFileSync(path.join(ROOT, name), "utf8"); };

let drawn = 0;                    // things painted on a canvas

class Node_ {
  constructor(tag) {
    Object.assign(this, { tagName: String(tag || "").toUpperCase(), childNodes: [], parentNode: null, dataset: {}, listeners: {}, attributes: {}, own: "", names: new Set(), offsetWidth: 10, offsetHeight: 10, clientWidth: 1000, clientHeight: 500 });
    this.style = { setProperty(name, value) { this[name] = value; } };
    const names = this.names;
    this.classList = {
      add() { Array.from(arguments).forEach(function (name) { names.add(name); }); }, remove() { Array.from(arguments).forEach(function (name) { names.delete(name); }); },
      contains(name) { return names.has(name); }, toggle(name, on) { const wanted = on === undefined ? !names.has(name) : !!on; if (wanted) names.add(name); else names.delete(name); return wanted; },
    };
  }
  get className() { return Array.from(this.names).join(" "); }
  set className(value) { this.names.clear(); String(value).split(/\s+/).filter(Boolean).forEach(this.names.add, this.names); }
  get children() { return this.childNodes.filter(function (node) { return node.tagName; }); }
  get firstChild() { return this.childNodes[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  get isConnected() { let node = this; while (node.parentNode) node = node.parentNode; return node === this.root || node.tagName === "BODY"; }
  get textContent() { return this.own + this.childNodes.map(function (node) { return node.textContent; }).join(""); }
  set textContent(value) { this.replaceChildren(); this.own = String(value); }
  set innerHTML(value) { this.replaceChildren(); this.markup = value; if (/^<(\w+)/.test(value)) this.appendChild(new Node_(/^<(\w+)/.exec(value)[1])); }
  appendChild(node) { if (node.parentNode) node.remove(); node.parentNode = this; this.childNodes.push(node); return node; }
  append() { Array.from(arguments).forEach(function (node) { this.appendChild(typeof node === "string" ? text(node) : node); }, this); }
  prepend(node) { this.appendChild(node); this.childNodes.unshift(this.childNodes.pop()); }
  replaceChildren() { this.childNodes.forEach(function (node) { node.parentNode = null; }); this.childNodes = []; this.own = ""; this.append.apply(this, arguments); }
  replaceChild(fresh, old) { const at = this.childNodes.indexOf(old); this.childNodes[at] = fresh; fresh.parentNode = this; old.parentNode = null; }
  remove() { if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter(function (node) { return node !== this; }, this); this.parentNode = null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return name === "src" ? this.src || null : this.attributes[name] === undefined ? null : this.attributes[name]; }
  addEventListener(name, run) { (this.listeners[name] = this.listeners[name] || []).push(run); }
  fire(name, event) { (this.listeners[name] || []).slice().forEach(function (run) { run(event || { target: this }); }, this); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 10, height: 10 }; }
  animate() { return { cancel() {} }; } getAnimations() { return []; }
  play() { this.playing = true; return Promise.resolve(); } pause() { this.playing = false; }
  getContext() { return new Proxy({}, { get(_all, name) { return name === "canvas" ? null : function () { if (name === "save") drawn += 1; return { addColorStop() {} }; }; }, set() { return true; } }); }
  matches(selector) {
    const found = /^(\w+)?((?:\.[\w-]+)*)(?::not\(\.([\w-]+)\))?$/.exec(selector);
    if (!found) throw new Error("the stand-in does not know the selector " + selector);
    return (!found[1] || this.tagName === found[1].toUpperCase()) && found[2].split(".").filter(Boolean).every(function (name) { return this.names.has(name); }, this) && !(found[3] && this.names.has(found[3]));
  }
  querySelectorAll(selector) { const found = []; this.children.forEach(function (node) { if (node.matches(selector)) found.push(node); found.push.apply(found, node.querySelectorAll(selector)); }); return found; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
function text(value) { const node = new Node_(""); node.own = String(value); return node; }

/** The pieces of a template between {% block name %} and {% endblock %}. */
function block(source, name) { const found = new RegExp("\\{% block " + name + " %\\}([\\s\\S]*?)\\{% endblock %\\}").exec(source); return found ? found[1] : ""; }

exports.read = read;
/** ``answers`` maps an address to what the server says; ``more`` adds to the page's window. */
exports.open = function (name, query, answers, more) {
  const source = read("templates/overlays/" + name + ".html"), ids = {}, sockets = {}, sent = [], windowEvents = new Node_("window"), log = { reloads: 0, asked: [] };
  let now = 1000, jobs = [], serial = 0, hidden = false, frames = 0;
  const later = function (run, ms, every, args) { jobs.push({ id: ++serial, at: now + Math.max(0, ms || 0), run: run, every: every, args: args || [] }); return serial; };
  const document = new Node_("document"), body = new Node_("body");
  document.root = document;
  document.appendChild(body);
  Object.defineProperty(document, "hidden", { get() { return hidden; } });
  Object.assign(document, { body: body, documentElement: Object.assign(new Node_("html"), { dataset: Object.assign({ role: name, version: "1.0.0" }, (more || {}).page) }), createElement(tag) { return new Node_(tag); }, createTextNode: text, createRange() { return { selectNodeContents() {}, getBoundingClientRect() { return { width: 10 }; } }; },
    getElementById(id) { if (!ids[id]) { ids[id] = body.appendChild(new Node_("div")); ids[id].id = id; } return ids[id]; } });
  (block(source, "body").match(/ id="[\w-]+"/g) || []).forEach(function (found) { document.getElementById(found.slice(5, -1)); });
  const window = { document: document, innerWidth: 1280, innerHeight: 720, URL: URL, URLSearchParams: URLSearchParams, console: console, Promise: Promise,
    location: { search: query || "", href: "http://127.0.0.1:5000/overlay/" + name + (query || ""), reload() { log.reloads += 1; } },
    addEventListener(kind, run) { windowEvents.addEventListener(kind, run); }, removeEventListener() {},
    setTimeout(run, ms) { return later(run, ms, 0, Array.from(arguments).slice(2)); }, setInterval(run, ms) { return later(run, ms, Math.max(1, ms)); },
    clearTimeout(id) { jobs = jobs.filter(function (job) { return job.id !== id; }); }, requestAnimationFrame(run) { frames += 1; const id = later(function () { run(now); }, 16); jobs[jobs.length - 1].frame = true; return id; },
    performance: { now() { return now; } }, Image: class extends Node_ { constructor() { super("img"); this.complete = false; this.naturalWidth = 0; } }, CustomEvent: class {}, MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} }, IntersectionObserver: class { observe() {} },
    sessionStorage: { kept: {}, getItem(key) { return this.kept[key] || null; }, setItem(key, value) { this.kept[key] = String(value); } },
    getComputedStyle() { return { fontSize: "16px" }; },
    fetch(url) { log.asked.push(url); const answer = (answers || {})[String(url).replace("http://127.0.0.1:5000", "")]; return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ ok: true, json() { return Promise.resolve(answer || {}); }, text() { return Promise.resolve(String(answer)); } }); },
    io(options) { log.role = options.query.role; return { connected: true, on(kind, run) { (sockets[kind] = sockets[kind] || []).push(run); }, emit(kind, data) { sent.push([kind, data]); }, listeners(kind) { return sockets[kind] || []; } }; } };
  window.clearInterval = window.cancelAnimationFrame = window.clearTimeout;
  window.window = window.self = window;
  window.Date = class extends Date { static now() { return 1.7e12 + now; } };
  Object.assign(window, (more || {}).window);
  const context = vm.createContext(window);
  const scripts = ["static/js/overlay.js", "static/js/art.js", "static/js/fx.js"].concat((block(source, "libs").match(/\/static\/[\w./-]+\.js/g) || []).map(function (src) { return src.slice(1); }));
  scripts.forEach(function (file) { vm.runInContext(read(file), context, { filename: file }); });
  vm.runInContext('"use strict";' + block(source, "script").replace(/\{\{.*?\}\}/g, '""'), context, { filename: name + ".html" });
  const page = {
    window: window, body: body, log: log, sent: sent,
    get frames() { return frames; }, get drawn() { return drawn; },
    run(code) { return vm.runInContext(code, context); },
    send(kind, data) { (sockets[kind] || []).forEach(function (run) { run(data); }); },
    /** Moves the clock on and does what falls due. A real promise in between gets its turn with settle(). */
    pass(ms) {
      const end = now + ms;
      for (;;) {
        const next = jobs.filter(function (job) { return job.at <= end && !(hidden && job.frame); }).sort(function (a, b) { return a.at - b.at || a.id - b.id; })[0];
        if (!next) break;
        now = Math.max(now, next.at);
        if (next.every) next.at = now + next.every; else jobs = jobs.filter(function (job) { return job !== next; });
        next.run.apply(null, next.args);
      }
      now = end;
    },
    async settle(ms) { for (let i = 0; i < 12; i++) { await new Promise(setImmediate); if (ms && i < 6) page.pass(ms / 6); } },
    hide() { hidden = true; document.fire("visibilitychange"); }, show() { hidden = false; document.fire("visibilitychange"); },
    fireWindow(kind, event) { windowEvents.fire(kind, event); },
    texts(selector) { return body.querySelectorAll(selector).map(function (node) { return node.textContent; }); },
  };
  return page;
};
