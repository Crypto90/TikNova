/* TikNova dashboard core.
 *
 * Every tab script registers itself with TN.tab() and its button handlers
 * with TN.on(). Markup refers to handlers by name:
 *     <button data-action="goals.create">      click
 *     <select data-change="timer.save">        change
 *     <input data-input="chat.search">         input (debounced by the handler)
 *     <form data-submit="settings.save">       submit
 * TN.start() checks that every name used in the page has a handler, so a
 * button that does nothing cannot ship unnoticed.
 */
"use strict";
const TN = (function () {
  const handlers = {};
  const tabs = {};
  const started = new Set();
  let current = null;
  const socket = io({ query: { role: "dashboard" } });

  // ── Safe HTML ───────────────────────────────────────────────────────────
  // TN.html`<b>${name}</b>` escapes every value. Only TN.html results and
  // TN.raw() pass through unescaped, so viewer text can never become markup.
  function Raw(value) { this.value = value; }
  Raw.prototype.toString = function () { return this.value; };

  // ── Other languages ─────────────────────────────────────────────────────
  // The app is written in English. In another language the page arrives translated from the server
  // (tiknova/i18n.py), and what the scripts add is translated here with the same catalogue. Only the app's
  // own words are looked up: every value a template fills in (a name, a chat message, a number) carries two
  // invisible marks, so it is never mistaken for a text of the app. English needs none of this.
  const LANG = window.TN_LANG || "en", WORDS = window.TN_I18N || {}, translating = LANG !== "en";
  const V0 = "\u2063", V1 = "\u2064", VALUE = new RegExp(V0 + "([\\s\\S]*?)" + V1, "g"), MARKS = new RegExp("[" + V0 + V1 + "]", "g");
  const LABELS = ".tn-badge, button, option, th, label, legend, summary, h1, h2, h3, h4, .tn-label, .tn-hint, .tn-stat-label";
  const READ = ["title", "placeholder", "aria-label"];
  // Sentences a script glues together ("Said in " + language + ":") are in the catalogue as patterns
  // ("Said in {0}:"). The longest fixed part is tried first, so the most specific pattern wins.
  let patterns = null;
  function compilePatterns() {
    patterns = Object.keys(WORDS).filter(function (key) {                 // only sentences with enough fixed words to be told apart
      return /\{\d+\}/.test(key) && key.indexOf("<") === -1 && key.indexOf("}{") === -1 && key.replace(/\{\d+\}/g, "").replace(/[^\p{L}]/gu, "").length >= 6;
    }).map(function (key) {
      const source = key.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{(\d+)\\?\}/g, "([\\s\\S]+?)");
      return { test: new RegExp("^" + source + "$"), order: (key.match(/\{(\d+)\}/g) || []).map(function (hole) { return Number(hole.slice(1, -1)); }),
               to: WORDS[key], weight: key.replace(/\{\d+\}/g, "").length };
    }).sort(function (a, b) { return b.weight - a.weight; });
  }
  function byPattern(text) {
    if (!patterns) compilePatterns();
    for (let i = 0; i < patterns.length; i++) {
      const found = patterns[i].test.exec(text);
      if (!found) continue;
      const values = {};
      patterns[i].order.forEach(function (hole, index) { values[hole] = found[index + 1]; });
      return patterns[i].to.replace(/\{(\d+)\}/g, function (_all, hole) { return values[hole] === undefined ? "" : values[hole]; });
    }
    return null;
  }
  /** One whole text, in the chosen language if the catalogue knows it or one of its patterns fits. */
  function known(text) {
    const key = String(text).replace(/\s+/g, " ").trim();
    return key ? WORDS[key] || (translating ? byPattern(key) : null) : null;
  }
  /** A text of the app in the chosen language. Values fill its numbered gaps: t("Version {0} is available", ["2.1"]) */
  function t(text, values) {
    if (!text) return text;
    if (!values) return known(text) || text;
    return (WORDS[text] || text).replace(/\{(\w+)\}/g, function (all, name) { return values[name] === undefined || values[name] === null ? all : values[name]; });
  }
  /** One or many: count(2, "{0} sound added.", "{0} sounds added.") */
  function count(number, one, many) { return t(number === 1 ? one : many, [Number(number).toLocaleString()]); }
  function insideTag(before, piece) {
    const open = piece.lastIndexOf("<"), close = piece.lastIndexOf(">");
    return open === -1 && close === -1 ? before : open > close;
  }
  function localizeText(node) {
    const raw = node.nodeValue, parent = node.parentElement;
    if (!raw || !parent) return;
    const marked = raw.indexOf(V0) !== -1;
    if (parent.closest("[data-notranslate], script, style, textarea, pre, code")) { if (marked) node.nodeValue = raw.replace(MARKS, ""); return; }
    const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    if (!marked) {
      const found = known(raw);
      if (found) node.nodeValue = lead + found + trail;
      return;
    }
    const values = [];
    const key = raw.replace(VALUE, function (_all, value) { values.push(value); return "{" + (values.length - 1) + "}"; }).replace(/\s+/g, " ").trim();
    let found = null;
    if (/\p{L}/u.test(key.replace(/\{\d+\}/g, ""))) found = WORDS[key];                       // words of the app around the values
    else if (values.length === 1 && key === "{0}" && parent.closest(LABELS)) found = WORDS[values[0].trim()] ? "{0}" : null;
    if (found === "{0}") node.nodeValue = lead + WORDS[values[0].trim()] + trail;            // a label chosen by a script, e.g. "running"
    else if (found) node.nodeValue = lead + found.replace(/\{(\d+)\}/g, function (_all, index) { return values[Number(index)]; }) + trail;
    else node.nodeValue = raw.replace(MARKS, "");
  }
  function localizeTree(root) {
    if (root.nodeType === 3) { localizeText(root); return; }
    if (root.nodeType !== 1) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach(localizeText);
    [root].concat(Array.from(root.querySelectorAll("[title], [placeholder], [aria-label]"))).forEach(function (element) {
      READ.forEach(function (name) {
        const value = element.getAttribute && element.getAttribute(name), found = value && known(value);
        if (found && found !== value) element.setAttribute(name, found);
      });
    });
  }
  if (translating) {
    new MutationObserver(function (changes) {
      changes.forEach(function (change) {
        if (change.type === "childList") { change.addedNodes.forEach(localizeTree); return; }
        const value = change.target.getAttribute(change.attributeName), found = value && known(value);   // a script set a hint or a title
        if (found && found !== value) change.target.setAttribute(change.attributeName, found);
      });
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: READ });
  }
  function esc(value) {
    return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function part(value) {
    if (value instanceof Raw) return value.value;
    if (Array.isArray(value)) return value.map(part).join("");
    if (value === null || value === undefined || value === false) return "";
    return esc(value);
  }
  function marked(value) {
    if (value instanceof Raw) return value.value;
    if (Array.isArray(value)) return value.map(marked).join("");
    if (value === null || value === undefined || value === false) return "";
    const text = esc(value);
    return text === "" ? "" : V0 + text + V1;
  }
  function html(strings) {
    let out = strings[0], inTag = translating && insideTag(false, strings[0]);
    for (let i = 1; i < arguments.length; i++) {
      out += (translating && !inTag ? marked(arguments[i]) : part(arguments[i])) + strings[i];   // values inside a tag are attributes: no marks there
      if (translating) inTag = insideTag(inTag, strings[i]);
    }
    return new Raw(out);
  }
  function raw(value) { return new Raw(String(value)); }
  function setHTML(target, value) {
    const node = typeof target === "string" ? $(target) : target;
    if (!(value instanceof Raw)) throw new Error("setHTML needs TN.html`…`");
    node.innerHTML = value.value;
    return node;
  }

  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return Array.from((root || document).querySelectorAll(selector)); }

  // ── Server calls ────────────────────────────────────────────────────────
  async function api(url, options) {
    const opts = options || {};
    const init = { method: opts.method || (opts.body !== undefined ? "POST" : "GET"), headers: {}, cache: "no-store" };
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    let data;
    try {
      data = await (await fetch(url, init)).json();
    } catch (error) {
      if (!opts.quiet) toast("TikNova is not responding. Is the app still running?", "error");
      error.handled = true;
      throw error;
    }
    if (data && data.success === false && !opts.allowFail) {
      if (!opts.quiet) toast(data.error || "That did not work.", "error");
      const error = new Error(data.error || "Request failed");
      error.handled = true;
      error.data = data;
      throw error;
    }
    return data;
  }
  const post = function (url, body) { return api(url, { method: "POST", body: body === undefined ? {} : body }); };
  const put = function (url, body) { return api(url, { method: "PUT", body: body }); };
  const del = function (url) { return api(url, { method: "DELETE" }); };

  // ── Feedback ────────────────────────────────────────────────────────────
  const TOAST = {
    info: ["fa-circle-info", "border-sky-500/40 text-sky-200"],
    success: ["fa-circle-check", "border-emerald-500/40 text-emerald-200"],
    error: ["fa-triangle-exclamation", "border-red-500/50 text-red-200"],
  };
  function toast(message, level, ms) {
    message = t(message);
    const style = TOAST[level] || TOAST.info;
    const node = document.createElement("div");
    node.className = "tn-toast pointer-events-auto max-w-sm bg-gray-900 border rounded-xl shadow-2xl px-4 py-3 text-sm font-semibold flex items-start gap-3 " + style[1];
    node.innerHTML = html`<i class="fa-solid ${style[0]} mt-0.5"></i><span>${message}</span>`.value;
    $("#toasts").appendChild(node);
    while ($("#toasts").children.length > 5) $("#toasts").firstChild.remove();
    setTimeout(function () { node.style.transition = "opacity .3s"; node.style.opacity = 0; setTimeout(function () { node.remove(); }, 300); }, ms || (level === "error" ? 6000 : 3000));
  }

  let confirmResolve = null;
  function confirm(options) {
    const opts = options || {};
    $("#confirm-title").textContent = opts.title || "Are you sure?";
    $("#confirm-message").textContent = opts.message || "";
    const okButton = $("#confirm-ok");
    okButton.textContent = opts.confirmText || "Delete";
    okButton.className = opts.danger === false ? "tn-btn-primary" : "tn-btn-danger";
    $("#confirm-modal").classList.remove("hidden");
    okButton.focus();
    return new Promise(function (resolve) { confirmResolve = resolve; });
  }
  function closeConfirm(result) {
    $("#confirm-modal").classList.add("hidden");
    if (confirmResolve) { confirmResolve(result); confirmResolve = null; }
  }

  let promptResolve = null;
  /** Ask for one line of text. Resolves to the text, or null when cancelled. */
  function prompt(options) {
    const opts = options || {};
    $("#prompt-title").textContent = opts.title || "Enter a value";
    $("#prompt-label").textContent = opts.label || "";
    $("#prompt-message").textContent = opts.message || "";
    $("#prompt-message").classList.toggle("hidden", !opts.message);
    $("#prompt-ok").textContent = opts.confirmText || "Save";
    const input = $("#prompt-input");
    input.type = opts.type || "text";
    input.value = opts.value === undefined ? "" : opts.value;
    $("#prompt-modal").classList.remove("hidden");
    input.focus(); input.select();
    return new Promise(function (resolve) { promptResolve = resolve; });
  }
  function closePrompt(value) {
    $("#prompt-modal").classList.add("hidden");
    if (promptResolve) { promptResolve(value); promptResolve = null; }
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      const area = document.createElement("textarea");
      area.value = text; area.style.position = "fixed"; area.style.opacity = 0;
      document.body.appendChild(area); area.select();
      try { document.execCommand("copy"); } finally { area.remove(); }
    }
    toast("Copied to the clipboard.", "success", 1500);
  }

  // ── Modals ──────────────────────────────────────────────────────────────
  const modal = {
    open(id) { const node = $("#" + id); node.classList.remove("hidden"); const first = $("input:not([type=hidden]), select, textarea", node); if (first) first.focus(); },
    close(id) { $("#" + id).classList.add("hidden"); },
  };

  // ── Forms ───────────────────────────────────────────────────────────────
  // Fields are matched by their name attribute inside a container.
  const form = {
    read(container) {
      const data = {};
      $$("[name]", typeof container === "string" ? $(container) : container).forEach(function (field) {
        if (field.type === "checkbox") data[field.name] = field.checked;
        else if (field.type === "number" || field.type === "range") data[field.name] = field.value === "" ? null : Number(field.value);
        else data[field.name] = field.value;
      });
      return data;
    },
    fill(container, data) {
      $$("[name]", typeof container === "string" ? $(container) : container).forEach(function (field) {
        if (!(field.name in data)) return;
        const value = data[field.name];
        if (field.type === "checkbox") field.checked = !!value;
        else field.value = value === null || value === undefined ? "" : value;
      });
    },
  };

  /** The sound rows of a game (templates/dashboard/_sound.html): the number beside each slider, and a faded slider where the switch is off. */
  function levels(container) {
    $$("[data-level]", container).forEach(function (row) {
      const slider = $("input[type=range]", row);
      $("[data-level-value]", row).textContent = slider.value;
      slider.classList.toggle("opacity-40", !$("input[type=checkbox]", row).checked);
    });
  }

  // ── Formatting ──────────────────────────────────────────────────────────
  const fmt = {
    num(value) { return Number(value || 0).toLocaleString("en-US"); },
    duration(seconds) {
      const s = Math.max(0, Math.round(seconds || 0));
      const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = String(s % 60).padStart(2, "0");
      return h ? h + ":" + String(m).padStart(2, "0") + ":" + sec : m + ":" + sec;
    },
    clock(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; },
    date(iso) { return iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : ""; },
  };
  function overlayUrl(path, params) {
    const query = new URLSearchParams();
    Object.keys(params || {}).forEach(function (key) {
      const value = params[key];
      if (value === "" || value === null || value === undefined) return;
      query.set(key, value === true ? "1" : value === false ? "0" : value);
    });
    const text = query.toString();
    return window.location.origin + path + (text ? "?" + text : "");
  }
  /** Fill a <select> with the user's rules ("Nothing" first) and select one of them. */
  async function fillRules(target, selectedId) {
    const select = typeof target === "string" ? $(target) : target;
    const rules = (await api("/api/actions", { quiet: true })).rules;
    setHTML(select, html`<option value="0">Nothing</option>${rules.map(function (rule) { return html`<option value="${rule.id}">${rule.name}</option>`; })}`);
    select.value = String(selectedId || 0);
    if (select.value !== String(selectedId || 0)) select.value = "0";   // the rule was deleted
  }
  /** Show a list in the shared dialog: a title, a line of explanation and rows built by the caller. */
  function showList(title, hint, rows, emptyText) {
    $("#list-modal-title").textContent = title;
    $("#list-modal-hint").textContent = hint || "";
    setHTML("#list-modal-rows", rows.length ? html`${rows}` : html`<p class="tn-empty !py-8">${emptyText || "Nothing here yet."}</p>`);
    modal.open("list-modal");
  }
  function debounce(fn, ms) {
    let timer = null;
    return function () { const args = arguments, self = this; clearTimeout(timer); timer = setTimeout(function () { fn.apply(self, args); }, ms); };
  }
  /** Avatar markup with a letter fallback. */
  function avatar(url, name, size) {
    const px = size || 36;
    const letter = (String(name || "?").trim()[0] || "?").toUpperCase();
    const fallback = html`<span class="inline-flex items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 text-white font-bold shrink-0" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.45)}px">${letter}</span>`;
    if (!url) return fallback;
    return html`<img src="${url}" alt="" class="rounded-full object-cover shrink-0 bg-gray-800" style="width:${px}px;height:${px}px" data-fallback="${letter}" loading="lazy">`;
  }

  // ── Tabs ────────────────────────────────────────────────────────────────
  function tab(id, definition) { tabs[id] = definition || {}; }
  function show(id) {
    if (!tabs[id] || !$("#section-" + id)) id = "live";
    if (current && current !== id && tabs[current].hide) tabs[current].hide();
    $$("[data-section]").forEach(function (section) { section.classList.toggle("hidden", section.dataset.section !== id); });
    $$("[data-tab]").forEach(function (button) { button.classList.toggle("active", button.dataset.tab === id); });
    current = id;
    try { localStorage.setItem("tiknova_tab", id); } catch (error) { /* private mode */ }
    if (!started.has(id)) { started.add(id); if (tabs[id].init) guard(tabs[id].init()); }
    if (tabs[id].show) guard(tabs[id].show());
    $("#main-content").scrollTop = 0;
  }

  // ── Handlers ────────────────────────────────────────────────────────────
  function on(name, fn) { handlers[name] = fn; }
  function guard(result) {
    if (result && typeof result.catch === "function") {
      result.catch(function (error) { if (!error || !error.handled) { console.error(error); toast("Something went wrong. Details are in the app log.", "error"); } });
    }
  }
  function dispatch(attribute, event) {
    const element = event.target.closest("[" + attribute + "]");
    if (!element) return;
    const name = element.getAttribute(attribute);
    const fn = handlers[name];
    if (attribute === "data-submit" || element.tagName === "A") event.preventDefault();
    if (!fn) { console.error("No handler for " + name); return; }
    try { guard(fn(element, event)); } catch (error) { console.error(error); toast("Something went wrong. Details are in the app log.", "error"); }
  }

  // ── Sound in the dashboard ──────────────────────────────────────────────
  // The server sends sounds and speech here only when no alerts overlay is
  // open in OBS, so they are never heard twice.
  const audioQueue = []; let audioBusy = false;
  function playNext() {
    if (audioBusy || !audioQueue.length) return;
    audioBusy = true;
    const item = audioQueue.shift();
    const audio = new Audio(item.url);
    audio.volume = Math.min(1, Math.max(0, item.volume === undefined ? 1 : item.volume));
    const done = function () { audioBusy = false; playNext(); };
    audio.addEventListener("ended", done); audio.addEventListener("error", done);
    audio.play().catch(done);
  }
  function play(url, volume) { if (audioQueue.length < 40) { audioQueue.push({ url: url, volume: volume }); playNext(); } }

  // ── TikTok status in the sidebar ────────────────────────────────────────
  const status = { state: "idle", error: "", username: "" };
  function paintStatus() {
    const looks = {
      connected: ["bg-emerald-500 animate-pulse", "text-emerald-400", t("Live: @{0}", [status.username])],
      connecting: ["bg-amber-400 animate-pulse", "text-amber-300", "Connecting…"],
      offline: ["bg-gray-500", "text-gray-400", status.username ? t("@{0} is offline", [status.username]) : "Offline"],
      error: ["bg-red-500", "text-red-400", "Connection problem"],
      idle: ["bg-gray-500", "text-gray-400", status.username ? "Not connected" : "No TikTok user set"],
    }[status.state] || ["bg-gray-500", "text-gray-400", status.state];
    $("#tiktok-dot").className = "w-2.5 h-2.5 rounded-full shrink-0 " + looks[0];
    $("#tiktok-text").className = "truncate " + looks[1];
    $("#tiktok-text").textContent = looks[2];
    const errorBox = $("#tiktok-error");
    errorBox.textContent = status.state === "error" ? status.error : "";
    errorBox.classList.toggle("hidden", status.state !== "error" || !status.error);
    document.dispatchEvent(new CustomEvent("tn:status", { detail: status }));
  }
  async function loadStatus() {
    const data = await api("/api/status", { quiet: true });
    status.state = data.state; status.error = data.error; status.username = data.username;
    paintStatus();
    return data;
  }

  function start() {
    document.addEventListener("click", function (event) {
      const tabButton = event.target.closest("[data-tab]");
      if (tabButton) { show(tabButton.dataset.tab); return; }
      const closer = event.target.closest("[data-close]");
      if (closer) { modal.close(closer.dataset.close || closer.closest(".tn-modal").id); return; }
      if (event.target.classList.contains("tn-modal") && event.target.id !== "confirm-modal" && event.target.id !== "prompt-modal") { event.target.classList.add("hidden"); return; }
      dispatch("data-action", event);
    });
    document.addEventListener("change", function (event) { dispatch("data-change", event); });
    document.addEventListener("input", function (event) { dispatch("data-input", event); });
    document.addEventListener("submit", function (event) { dispatch("data-submit", event); });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (!$("#confirm-modal").classList.contains("hidden")) { closeConfirm(false); return; }
      if (!$("#prompt-modal").classList.contains("hidden")) { closePrompt(null); return; }
      const open = $$(".tn-modal:not(.hidden)").pop();
      if (open) open.classList.add("hidden");
    });
    // Broken avatar pictures fall back to a letter.
    document.addEventListener("error", function (event) {
      const img = event.target;
      if (img.tagName === "IMG" && img.dataset.fallback) {
        const span = document.createElement("span");
        span.className = "inline-flex items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 text-white font-bold shrink-0";
        span.style.cssText = "width:" + img.style.width + ";height:" + img.style.height + ";font-size:" + Math.round(parseInt(img.style.width, 10) * 0.45) + "px";
        span.textContent = img.dataset.fallback;
        img.replaceWith(span);
      }
    }, true);
    $("#prompt-form").addEventListener("submit", function (event) { event.preventDefault(); closePrompt($("#prompt-input").value); });
    $("#prompt-cancel").addEventListener("click", function () { closePrompt(null); });
    $("#confirm-ok").addEventListener("click", function () { closeConfirm(true); });
    $("#confirm-cancel").addEventListener("click", function () { closeConfirm(false); });

    on("app.open", function (element) { return post("/api/open_url", { url: element.dataset.url }); });
    on("app.copy", function (element) { const source = $(element.dataset.source); return copy(source.value || source.textContent); });
    on("app.tab", function (element) { show(element.dataset.goto); });

    socket.on("toast", function (data) { toast(data.message, data.level); });
    socket.on("tiktok_status", function () { loadStatus().catch(function () {}); });
    socket.on("play_sound", function (data) { play(data.url, data.volume); });
    socket.on("play_tts", function (data) { play(data.url, data.volume); });
    socket.on("connect", function () { loadStatus().catch(function () {}); });  // again after every reconnect
    loadStatus().catch(function () {});

    // Every handler named in the page must exist.
    ["data-action", "data-change", "data-input", "data-submit"].forEach(function (attribute) {
      $$("[" + attribute + "]").forEach(function (element) {
        const name = element.getAttribute(attribute);
        if (!handlers[name]) console.error("Missing handler: " + name);
      });
    });
    $$("[data-tab]").forEach(function (button) { if (!tabs[button.dataset.tab]) console.error("Missing tab script: " + button.dataset.tab); });

    let first = window.location.hash.replace("#", "");
    if (!tabs[first]) { try { first = localStorage.getItem("tiknova_tab"); } catch (error) { first = null; } }
    show(tabs[first] ? first : "live");
  }

  return {
    $: $, $$: $$, esc: esc, html: html, raw: raw, setHTML: setHTML, api: api, post: post, put: put, del: del,
    toast: toast, confirm: confirm, prompt: prompt, copy: copy, modal: modal, form: form, levels: levels, fmt: fmt, overlayUrl: overlayUrl,
    debounce: debounce, avatar: avatar, tab: tab, show: show, on: on, start: start, socket: socket, play: play,
    fillRules: fillRules, showList: showList, t: t, count: count, lang: LANG,
    status: status, loadStatus: loadStatus, handlers: handlers, tabs: tabs,
  };
})();
window.TN = TN;  // reachable from other scripts and from the browser console
