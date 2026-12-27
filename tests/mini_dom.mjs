// Just enough of a browser to run the dashboard's own page and scripts in Node, without any package and without waiting:
// the clock only moves when a check says so. Nothing is drawn; a thing is "visible" when neither it nor what it stands in
// has the class "hidden". Used by dashboard_check.mjs.
import fs from "node:fs";
import vm from "node:vm";

// the badges of TikTok are drawn by the app's own script
const drawings = (() => { const window = {}; vm.runInNewContext(fs.readFileSync(new URL("../static/js/art.js", import.meta.url), "utf8"), { window, document: { addEventListener() {} } }); return window.ART; })();
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" ")), RAW = new Set(["script", "style", "textarea", "title"]);
const MARKS = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", middot: "·" };
const plain = (text) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, ten, hex, name) => ten ? String.fromCodePoint(ten) : hex ? String.fromCodePoint(parseInt(hex, 16)) : MARKS[name] || all);
const camel = (name) => name.replace(/-(\w)/g, (_all, letter) => letter.toUpperCase());

class Node {
  constructor(page) { this.page = page; this.parentNode = null; this.nodes = []; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get childNodes() { return this.nodes; } get lastChild() { return this.nodes.at(-1) || null; }
  get isConnected() { let node = this; while (node.parentNode) node = node.parentNode; return node === this.page.document; }
  contains(node) { while (node) { if (node === this) return true; node = node.parentNode; } return false; }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.nodes.map((node) => node.textContent).join(""); }
  set textContent(text) { this.clear(); if (text !== "") this.put([new Text(this.page, String(text))]); }
  clear() { this.nodes.forEach((node) => { node.parentNode = null; }); this.nodes = []; }
  put(nodes, at = this.nodes.length) {
    nodes.forEach((node) => { if (node.parentNode) node.remove(); });
    this.nodes.splice(at, 0, ...nodes);
    nodes.forEach((node) => { node.parentNode = this; });
    this.page.changed({ type: "childList", target: this, addedNodes: nodes });
  }
  remove() { if (this.parentNode) this.parentNode.nodes.splice(this.parentNode.nodes.indexOf(this), 1); this.parentNode = null; }
  after(...nodes) { this.parentNode.put(nodes, this.parentNode.nodes.indexOf(this) + 1); }
  before(...nodes) { nodes.forEach((node) => node.remove && node.remove()); this.parentNode.put(nodes, this.parentNode.nodes.indexOf(this)); }
  insertBefore(node, before) { if (before) before.before(node); else this.append(node); return node; }
  replaceWith(...nodes) { const home = this.parentNode, at = home.nodes.indexOf(this); this.remove(); home.put(nodes, at); }
  addEventListener(type, run, capture) { (this.listeners ||= []).push({ type, run, capture: Boolean(capture && (capture === true || capture.capture)), once: Boolean(capture && capture.once) }); }
  removeEventListener(type, run) { this.listeners = (this.listeners || []).filter((entry) => entry.type !== type || entry.run !== run); }
  dispatchEvent(event) {
    const path = [];
    for (let node = this; node; node = node.parentNode) path.push(node);
    event.target = this;
    const call = (node, capture) => (node.listeners || []).filter((entry) => entry.type === event.type && entry.capture === capture).forEach((entry) => { if (entry.once) node.listeners = node.listeners.filter((other) => other !== entry); entry.run.call(node, event); });
    [...path].reverse().forEach((node) => { if (!event.stopped) call(node, true); });
    (event.bubbles ? path : [this]).forEach((node) => { if (!event.stopped) call(node, false); });
    return !event.defaultPrevented;
  }
}
class Text extends Node { constructor(page, text) { super(page); this.nodeType = 3; this.nodeValue = text; } cloneNode() { return new Text(this.page, this.nodeValue); } }
class Event { constructor(type, more) { Object.assign(this, { type, bubbles: true, isTrusted: true }, more); } preventDefault() { this.defaultPrevented = true; } stopPropagation() { this.stopped = true; } stopImmediatePropagation() { this.stopped = true; } }
class CustomEvent extends Event { constructor(type, more) { super(type, { bubbles: false, ...more }); } }

class Element extends Node {
  constructor(page, tag, attributes = {}) {
    super(page);
    Object.assign(this, { nodeType: 1, tagName: tag.toUpperCase(), attributes, style: { setProperty(name, value) { this[name] = value; } }, scrollTop: 0, clientHeight: 100, clientWidth: 100 });
    this.classList = { list: () => this.className.split(/\s+/).filter(Boolean), contains: (name) => this.classList.list().includes(name),
      add: (...names) => { this.className = [...new Set([...this.classList.list(), ...names])].join(" "); }, remove: (...names) => { this.className = this.classList.list().filter((name) => !names.includes(name)).join(" "); },
      toggle: (name, on = !this.classList.contains(name)) => { this.classList[on ? "add" : "remove"](name); return on; } };
    this.dataset = new Proxy({}, { get: (_all, name) => this.attributes["data-" + String(name).replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase())],
      set: (_all, name, value) => { this.setAttribute("data-" + name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase()), String(value)); return true; } });
  }
  get id() { return this.attributes.id || ""; } set id(value) { this.attributes.id = value; }
  get className() { return this.attributes.class || ""; } set className(value) { this.setAttribute("class", value); }
  get type() { return this.attributes.type || (this.tagName === "INPUT" ? "text" : this.tagName === "BUTTON" ? "submit" : ""); } set type(value) { this.attributes.type = value; }
  get src() { return this.attributes.src || ""; } set src(value) { this.setAttribute("src", value); }
  get name() { return this.attributes.name || ""; } get title() { return this.attributes.title || ""; } set title(value) { this.setAttribute("title", value); }
  get disabled() { return "disabled" in this.attributes; } set disabled(on) { if (on) this.attributes.disabled = ""; else delete this.attributes.disabled; }
  get hidden() { return "hidden" in this.attributes; } set hidden(on) { if (on) this.attributes.hidden = ""; else delete this.attributes.hidden; }
  get checked() { return this.ticked ?? "checked" in this.attributes; } set checked(on) { this.ticked = Boolean(on); }
  get value() {
    if (this.tagName === "SELECT") { const all = this.querySelectorAll("option"), one = all.find((option) => option.value === this.chosen) || all.find((option) => "selected" in option.attributes) || all[0]; return one ? one.value : ""; }
    if (this.tagName === "OPTION") return this.attributes.value ?? this.textContent;
    return this.typed ?? (this.tagName === "TEXTAREA" ? this.textContent : this.attributes.value ?? (this.type === "checkbox" ? "on" : ""));
  }
  set value(value) { if (this.tagName === "SELECT") this.chosen = String(value); else if (this.tagName === "OPTION") this.attributes.value = String(value); else this.typed = String(value); }
  get children() { return this.nodes.filter((node) => node.nodeType === 1); } get firstElementChild() { return this.children[0] || null; } get lastElementChild() { return this.children.at(-1) || null; }
  get nextElementSibling() { const all = this.parentNode.children; return all[all.indexOf(this) + 1] || null; }
  get previousElementSibling() { const all = this.parentNode.children; return all[all.indexOf(this) - 1] || null; }
  get childElementCount() { return this.children.length; } get firstChild() { return this.nodes[0] || null; }
  get scrollHeight() { return Math.max(this.clientHeight, this.children.length * 20); }      // every row is 20 high
  getAttribute(name) { return this.attributes[name] ?? null; } hasAttribute(name) { return name in this.attributes; } removeAttribute(name) { delete this.attributes[name]; }
  setAttribute(name, value) { this.attributes[name] = String(value); this.page.changed({ type: "attributes", target: this, attributeName: name, addedNodes: [] }); }
  get innerHTML() {                                                // enough for one page to hand something to another
    const safe = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    return this.nodes.map((node) => node.nodeType === 3 ? safe(node.nodeValue) : `<${node.tagName.toLowerCase()}${Object.entries(node.attributes).map(([name, value]) => ` ${name}="${safe(value)}"`).join("")}>${node.innerHTML}</${node.tagName.toLowerCase()}>`).join("");
  }
  set innerHTML(html) { this.clear(); this.put(parse(this.page, html)); }
  insertAdjacentHTML(where, html) { this.put(parse(this.page, html), where === "afterbegin" ? 0 : undefined); }
  appendChild(node) { this.put([node]); return node; } append(...nodes) { this.put(nodes.map((node) => typeof node === "string" ? new Text(this.page, node) : node)); } prepend(...nodes) { this.put(nodes, 0); }
  replaceChildren(...nodes) { this.clear(); this.append(...nodes); }
  cloneNode(deep) { const twin = new Element(this.page, this.tagName, { ...this.attributes }); if (deep) twin.put(this.nodes.map((node) => node.cloneNode(true))); return twin; }
  matches(selector) { return selects(selector)(this); }
  closest(selector) { for (let node = this; node && node.nodeType === 1; node = node.parentNode) if (node.matches(selector)) return node; return null; }
  querySelectorAll(selector) { const found = []; const walk = (node) => node.nodes.forEach((child) => { if (child.nodeType === 1) { if (child.matches(selector)) found.push(child); walk(child); } }); walk(this); return found; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getClientRects() { return this.isConnected && !this.closest(".hidden, [hidden]") ? [{}] : []; } getBoundingClientRect() { const [left, top, width, height] = this.box || [0, 0, 0, 0]; return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }; }      // where it lies: a check says so
  get offsetHeight() { return this.high ?? (this.box ? this.box[3] : 0); } set offsetHeight(value) { this.high = value; }
  get offsetTop() { return this.above ?? (this.box ? this.box[1] : 0); } set offsetTop(value) { this.above = value; }
  scrollIntoView() { this.page.shown.push(this); }
  attachShadow() { return this.shadowRoot = new Element(this.page, "shadow-root"); }
  focus(how) {
    if (this.disabled || !this.getClientRects().length || !this.matches("a[href], button, input:not([type=hidden]), select, textarea, [tabindex]")) return;
    if (!how || !how.preventScroll) this.page.shown.push(this);
    if (this.page.document.activeElement === this) return;      // it has the focus already: no browser says so a second time
    this.page.document.activeElement = this;
    this.dispatchEvent(new Event("focus", { bubbles: false })); this.dispatchEvent(new Event("focusin"));
  }
  get selectionStart() { return null; } get selectionEnd() { return null; } click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }      // the cursor stands at the end
  setRangeText(text, from, to) { this.value = this.value.slice(0, from) + text + this.value.slice(to); } setSelectionRange() {}
  get defaultValue() { return this.tagName === "TEXTAREA" ? this.textContent : this.attributes.value || ""; }
  blur() { if (this.page.document.activeElement === this) this.page.document.activeElement = this.page.document.body; } select() { this.page.selected = this; } play() { return Promise.resolve(); } pause() {} load() {}
}

/** A selector as a question to an element. Each is read once. */
const read = new Map();
function selects(selector) {
  if (!read.has(selector)) { const all = selector.split(/,(?![^(]*\))/).map((one) => chain(one.trim())); read.set(selector, (element) => all.some((one) => one(element))); }
  return read.get(selector);
}
/** One selector without commas: compounds with blanks between them. */
function chain(selector) {
  const parts = selector.match(/(?:\[[^\]]*\]|\([^)]*\)|[^\s[(])+/g).filter((part) => part !== ">").map(compound), last = parts.pop();
  return (element) => {
    if (!last(element)) return false;
    let left = parts.length;
    for (let node = element.parentElement; left && node; node = node.parentElement) if (parts[left - 1](node)) left--;
    return !left;
  };
}
function compound(part) {
  const tests = part.match(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|:not\([^)]*\)|:[\w-]+|^[\w*]+/g).map((bit) => {
    if (bit[0] === "#") return (node) => node.id === bit.slice(1);
    if (bit[0] === ".") return (node) => node.className.includes(bit.slice(1)) && node.classList.contains(bit.slice(1));
    if (bit[0] === "[") { const [, name, , value] = bit.match(/^\[([\w-]+)(=["']?([^"'\]]*)["']?)?\]$/); return (node) => name in node.attributes && (value === undefined || node.attributes[name] === value); }
    if (bit.startsWith(":not(")) { const other = compound(bit.slice(5, -1)); return (node) => !other(node); }
    if (bit === ":checked") return (node) => node.checked;
    if (bit === ":last-child") return (node) => node.parentNode.lastElementChild === node;
    return (node) => bit === "*" || node.tagName === bit.toUpperCase();
  });
  return (node) => tests.every((test) => test(node));
}

function parse(page, html) {
  const top = { nodes: [] }, stack = [top], put = (node) => { stack.at(-1).nodes.push(node); if (stack.length > 1) node.parentNode = stack.at(-1); };
  const token = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([\w-]+)\s*>|<([a-z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|[^<]+|</gi;
  for (let match; (match = token.exec(html));) {
    const [all, close, open, inside, self] = match;
    if (close) { while (stack.length > 1 && stack.at(-1).tagName !== close.toUpperCase()) stack.pop(); if (stack.length > 1) stack.pop(); }
    else if (open) {
      const attributes = {};
      for (const [, name, two, single, bare] of (inside || "").matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attributes[name.toLowerCase()] = plain(two ?? single ?? bare ?? "");
      const node = new Element(page, open, attributes);
      put(node);
      if (VOID.has(open.toLowerCase()) || self) continue;
      stack.push(node);
      if (RAW.has(open.toLowerCase())) { const end = html.toLowerCase().indexOf("</" + open.toLowerCase(), token.lastIndex); const text = html.slice(token.lastIndex, end); if (text) put(new Text(page, open.toLowerCase() === "textarea" ? plain(text) : text)); token.lastIndex = end; }
    } else if (!all.startsWith("<!")) put(new Text(page, plain(all)));
  }
  top.nodes.forEach((node) => { node.parentNode = null; });
  return top.nodes;
}

/** The answer of a server that broke down: a page of text instead of JSON. */
export const BROKEN = Symbol("broken");
/** The answer of a server that sends a picture, with what stands in the head of the answer. */
export class Picture { constructor(headers = {}) { this.headers = { "Content-Type": "image/jpeg", ...headers }; } }
/** The page with its scripts (files, or code as { code }). `answer(url, body, method)` plays the server: it returns what the server says, a promise of it, or throws when the app is gone. */
export function open(html, scripts, answer, more = {}) {
  const page = { shown: [], calls: [], reloads: 0, errors: [], watchers: [], time: 0, timers: [], address: "", urls: new Set(), store: new Map(Object.entries(more.store || {})), socket: { on: {}, connected: false } };
  page.changed = (record) => page.watchers.forEach((watcher) => {
    const { target, options } = watcher;
    if (!options[record.type] || !(target === record.target || (options.subtree && target.contains(record.target))) || (record.attributeName && options.attributeFilter && !options.attributeFilter.includes(record.attributeName))) return;
    if (!watcher.waiting.push(record) || watcher.waiting.length > 1) return;
    queueMicrotask(() => watcher.run(watcher.waiting.splice(0)));
  });
  const document = page.document = new Element(page, "#document");
  document.nodeType = 9;
  document.nodes = parse(page, html);
  document.nodes.forEach((node) => { node.parentNode = document; });
  document.documentElement = document.querySelector("html"); document.body = document.activeElement = document.querySelector("body");
  document.createElement = (tag) => new Element(page, tag); document.createTextNode = (text) => new Text(page, text); document.getElementById = (id) => document.querySelector("#" + id); document.hidden = false; document.elementFromPoint = (x, y) => page.at ? page.at(x, y) : null;      // a check says what lies on top
  document.createTreeWalker = (root) => { const all = []; const walk = (node) => node.nodes.forEach((child) => { if (child.nodeType === 3) all.push(child); walk(child); }); walk(root); let at = -1; return { nextNode() { this.currentNode = all[++at]; return Boolean(this.currentNode); } }; };
  page.broad = more.broad ?? true; page.media = []; page.sized = [];      // is the window as wide as a (min-width: …) asks for? resize() below changes it
  const media = (query) => { const list = new Node(page); Object.defineProperty(list, "matches", { get: () => query.includes("min-width") && page.broad }); page.media.push(list); return list; };
  const later = (run, ms, every) => { const timer = { run, at: page.time + (ms || 0), every: every ? Math.max(1, ms) : 0 }; page.timers.push(timer); return timer; }, stop = (timer) => { page.timers = page.timers.filter((other) => other !== timer); };
  let links = 0;
  class Links extends URL { static createObjectURL() { const link = "blob:" + ++links; page.urls.add(link); return link; } static revokeObjectURL(link) { page.urls.delete(link); } }      // page.urls: the pictures nobody has given back yet
  const socket = { get connected() { return page.socket.connected; }, on: (name, run) => { (page.socket.on[name] ||= []).push(run); }, emit() {} };
  const window = Object.assign(new Node(page), { document, location: { hash: more.hash || "", search: more.search || "", pathname: "/", origin: "http://127.0.0.1", reload() { page.reloads++; } }, history: { replaceState(_state, _title, address) { page.address = address; window.location.hash = ""; } },
    innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
    localStorage: { getItem: (key) => page.store.get(key) ?? null, setItem: (key, value) => page.store.set(key, String(value)), removeItem: (key) => { page.store.delete(key); } }, navigator: {}, console: { ...console, error: (...what) => page.errors.push(what.map(String).join(" ")) },
    setTimeout: (run, ms) => later(run, ms), setInterval: (run, ms) => later(run, ms, true), clearTimeout: stop, clearInterval: stop, requestAnimationFrame: (run) => later(run, 16), URLSearchParams, URL: Links, performance: { now: () => page.time }, queueMicrotask, NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: () => ({ display: "block", getPropertyValue: () => "" }), FormData: class {}, Blob, Event, CustomEvent, matchMedia: media,
    MutationObserver: class { constructor(run) { this.run = run; } observe(target, options) { page.watchers.push({ target, options, run: this.run, waiting: [] }); } disconnect() { page.watchers = page.watchers.filter((watcher) => watcher.run !== this.run); } }, ResizeObserver: class { constructor(run) { page.sized.push(run); } observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
    io: () => socket, ART: { letter: (name) => [...String(name || "?")][0].toUpperCase(), svg: () => "<svg></svg>", el: () => new Element(page, "span"), badges: drawings.badges, wears: drawings.wears }, TN_LANG: more.language || "en", TN_I18N: more.words || {}, Audio: class { addEventListener() {} play() { return Promise.resolve(); } pause() {} },
    fetch: async (url, init = {}) => { const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined; page.calls.push({ url, method: init.method || "GET", body }); const data = await answer(url, body, init.method || "GET"); if (data instanceof Picture) return { ok: true, headers: { get: (name) => data.headers[name] ?? null }, blob: async () => data };
      return { ok: data !== BROKEN, headers: { get: () => null }, json: async () => { if (data === BROKEN) throw new SyntaxError("no JSON"); return { success: true, ...data }; } }; } });
  Object.assign(window, more.window).window = window;
  document.parentNode = null;
  vm.createContext(window);
  scripts.forEach((script) => vm.runInContext(script.code ?? fs.readFileSync(script, "utf8"), window, { filename: script.code ? "page" : script }));

  const $ = (selector) => document.querySelector(selector);
  return Object.assign(page, { $, window, settle: async () => { for (let i = 0; i < 30; i++) await new Promise((done) => setImmediate(done)); },
    /** Let time pass: whatever is due runs in its order. */
    async pass(ms) {
      const end = page.time + ms;
      await page.settle();
      for (;;) {
        const next = page.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        page.time = Math.max(page.time, next.at);
        if (next.every) next.at += next.every; else stop(next);
        next.run();
        await page.settle();
      }
      page.time = end;
    },
    /** The window is pulled wider or narrower. */
    resize(broad) { page.broad = broad; page.media.forEach((list) => list.dispatchEvent(new Event("change", { bubbles: false }))); window.dispatchEvent(new Event("resize")); page.sized.forEach((run) => run([])); },
    news(name, data) { (page.socket.on[name] || []).forEach((run) => run(data)); },
    /** A press and a release of the mouse. A click goes to what holds both places; on a Mac a button does not take the focus. */
    mouse(from, to = from, mac = false, detail = 1) {      // detail: 2 is the second click of a double-click
      from.dispatchEvent(new Event("mousedown"));
      const stop = from.closest("a[href], button, input, select, textarea, [tabindex]"), takes = stop && !(mac && stop.matches("button, input[type=checkbox]")) ? stop : stop && mac ? stop.parentElement.closest("[tabindex]") : stop;
      if (takes) takes.focus({ preventScroll: true }); else document.activeElement.blur();
      to.dispatchEvent(new Event("mouseup"));
      let both = from; while (!both.contains(to)) both = both.parentNode;
      both.dispatchEvent(new Event("click", { detail }));
      const button = both.closest ? both.closest("button") : null, form = button && button.type === "submit" ? button.closest("form") : null;
      if (form) form.dispatchEvent(new Event("submit"));
    },
    type(text) { const field = document.activeElement; field.value = field.value + text; field.dispatchEvent(new Event("input")); },
    write(text) { const field = document.activeElement; field.value = text; field.dispatchEvent(new Event("input")); },
    key(key, more = {}) {
      const at = document.activeElement, goes = at.dispatchEvent(new Event("keydown", { key, ...more }));
      if (!goes) return;
      const form = at.closest("form");
      if (key === "Enter" && at.tagName === "BUTTON") page.mouse(at); else if (key === "Enter" && at.tagName === "INPUT" && form) form.dispatchEvent(new Event("submit"));
      if (key === "Tab") { const all = document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea").filter((node) => !node.disabled && node.getClientRects().length && (!more.mac || node.matches("input, textarea"))); const next = all[(all.indexOf(at) + (more.shiftKey ? all.length - 1 : 1)) % all.length]; if (next) next.focus(); }
    } });
}
