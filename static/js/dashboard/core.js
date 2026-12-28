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
  const started = new Map();                       // tab -> its init, which runs once
  let filling = 0;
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
      return /\{\d+\}/.test(key) && !key.endsWith(" #few") && key.indexOf("<") === -1 && key.indexOf("}{") === -1 && key.replace(/\{\d+\}/g, "").replace(/[^\p{L}]/gu, "").length >= 6;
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
  function count(number, one, many) { return t(window.TN_PLURAL ? window.TN_PLURAL(number, one, many) : number === 1 ? one : many, [Number(number).toLocaleString(LANG)]); }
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
  /** The tooltip of a song repeats its title (data-own-title). A song called "Goals" keeps it in every language. */
  function ownName(element, attribute) { return attribute === "title" && element.hasAttribute("data-own-title"); }
  function localizeTree(root) {
    if (root.nodeType === 3) { localizeText(root); return; }
    if (root.nodeType !== 1) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach(localizeText);
    [root].concat(Array.from(root.querySelectorAll("[title], [placeholder], [aria-label]"))).forEach(function (element) {
      READ.forEach(function (name) {
        const value = element.getAttribute && !ownName(element, name) && element.getAttribute(name), found = value && known(value);
        if (found && found !== value) element.setAttribute(name, found);
      });
    });
  }
  if (translating) {
    new MutationObserver(function (changes) {
      changes.forEach(function (change) {
        if (change.type === "childList") { change.addedNodes.forEach(localizeTree); return; }
        const value = !ownName(change.target, change.attributeName) && change.target.getAttribute(change.attributeName), found = value && known(value);   // a script set a hint or a title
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
  /** The name of a game as a title: VacuumAdventure in its two colours (.va-name), every other name as it is. */
  function gameName(name) { return name === "VacuumAdventure" ? raw('<span class="va-name" data-notranslate>Vacuum<em>Adventure</em></span>') : name; }
  function setHTML(target, value) {
    const node = typeof target === "string" ? $(target) : target;
    if (!(value instanceof Raw)) throw new Error("setHTML needs TN.html`…`");
    // A list that is painted again keeps the keyboard where it was: on the same button of the same row, or of the row that took its place.
    const active = document.activeElement, row = active && node.contains(active) ? active.closest("[data-id]") : null;
    const at = row ? $$(STOPS, row).indexOf(active) : -1, place = row ? $$("[data-id]", node).indexOf(row) : -1;
    node.innerHTML = value.value;
    if (at < 0 || place < 0) return node;
    const rows = $$("[data-id]", node), again = rows.find(function (other) { return other.dataset.id === row.dataset.id; }) || rows[Math.min(place, rows.length - 1)];
    const stop = again && $$(STOPS, again)[at];
    if (stop) stop.focus({ preventScroll: true });
    return node;
  }

  let pressedAt = -1000;
  /** For a button in a row of a list. True: do nothing. It has nothing to do in this row, or this is the second click of a double-click,
      which would hit another row, because the list was painted again after the first. */
  function idle(button) {
    if (button.getAttribute("aria-disabled") === "true" || performance.now() - pressedAt < 400) return true;
    pressedAt = performance.now();
    return false;
  }

  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return Array.from((root || document).querySelectorAll(selector)); }

  // ── Server calls ────────────────────────────────────────────────────────
  async function api(url, options) {
    const opts = options || {};
    const init = { method: opts.method || (opts.body !== undefined ? "POST" : "GET"), headers: {}, cache: "no-store" };
    if (opts.body instanceof FormData || opts.body instanceof Blob) init.body = opts.body;      // a file or a recording goes as it is
    else if (opts.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    let data, response = null;
    try {
      response = await fetch(url, init);
      data = await response.json();
    } catch (error) {
      if (leaving) return new Promise(function () { /* the page is being loaded again: nothing went wrong */ });
      if (!opts.quiet) toast(response ? "Something went wrong. Details are in the app log." : "TikNova is not responding. Is the app still running?", "error");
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
    node.className = "tn-toast max-w-sm bg-gray-900 border rounded-xl shadow-2xl px-4 py-3 text-sm font-semibold flex items-start gap-3 " + style[1];
    node.innerHTML = html`<i class="fa-solid ${style[0]} mt-0.5"></i><span>${message}</span>`.value;
    $("#toasts").appendChild(node);
    while ($("#toasts").children.length > 5) $("#toasts").firstChild.remove();
    setTimeout(function () { node.style.transition = "opacity .3s"; node.style.opacity = 0; setTimeout(function () { node.remove(); }, 300); }, ms || (level === "error" ? 6000 : 3000));
  }

  // ── Sending what stands in a field ──────────────────────────────────────
  const sending = new Set();
  /** Send the text of a field with `run(text)`. The field is empty at once, so a second Enter says nothing twice and the next text can be
      typed. If it fails the text comes back; when the next one is being typed already, a notice keeps what was not said. */
  async function sendOnce(field, run) {
    const text = field.value.trim();
    field.value = "";
    sending.add(field);
    try { return await run(text); }
    catch (error) { if (!field.value) field.value = text; else toast(t("Not said: {0}", [text]), "error", 12000); throw error; }
    finally { sending.delete(field); }
  }

  let confirmResolve = null;
  function confirm(options) {
    const opts = options || {};
    $("#confirm-title").textContent = opts.title || "Are you sure?";
    $("#confirm-message").textContent = opts.message || "";
    const okButton = $("#confirm-ok");
    okButton.textContent = opts.confirmText || "Delete";
    okButton.className = opts.danger === false ? "tn-btn-primary" : "tn-btn-danger";
    $("#confirm-cancel").textContent = opts.cancelText || "Cancel";
    $("#confirm-modal").classList.remove("hidden");
    (opts.careful ? $("#confirm-cancel") : okButton).focus();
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
      const area = document.createElement("textarea"), before = document.activeElement;
      area.value = text; area.style.position = "fixed"; area.style.opacity = 0;
      (openDialogs().pop() || document.body).appendChild(area); area.select();      // a dialog does not let the focus out
      try { document.execCommand("copy"); } finally { area.remove(); if (before) before.focus({ preventScroll: true }); }
    }
    toast("Copied to the clipboard.", "success", 1500);
  }

  // ── Modals ──────────────────────────────────────────────────────────────
  const modal = {
    open(id) { const node = $("#" + id); node.classList.remove("hidden"); const first = $$("input:not([type=hidden]), select, textarea", node).find(usable); if (first) first.focus(); else goInto(node); },
    close(id) { $("#" + id).classList.add("hidden"); },
  };
  const question = function (dialog) { return dialog.id === "confirm-modal" || dialog.id === "prompt-modal"; };      // these two lie on top of any other
  /** The open dialogs, the one on top last. */
  const openDialogs = function () { return $$(".tn-modal:not(.hidden)").sort(function (a, b) { return question(a) - question(b); }); };
  // What stood in a dialog when it opened. Only a dialog marked data-asks is compared: in all of its fields, or in those the mark names.
  const atFirst = new Map();
  const content = function (dialog) { return JSON.stringify($$(dialog.dataset.asks || "input:not([type=hidden]), [data-gift-field], select, textarea", dialog).map(function (field) { return field.type === "checkbox" ? field.checked : field.value; })); };
  /** Close a dialog the way a slip of the hand does it: Escape, or a click beside it. What was typed is not thrown away unasked. */
  async function leave(dialog) {
    const typed = dialog.dataset.asks !== undefined && atFirst.get(dialog) !== content(dialog);
    if (typed && !(await confirm({ title: "Throw away what you typed?", message: "It is not saved anywhere.", confirmText: "Throw away", careful: true }))) return;
    dialog.classList.add("hidden");
  }
  const STOPS = "a[href], button, input:not([type=hidden]), select, textarea, [tabindex='0']";      // what the Tab key stops at
  const usable = function (node) { return node && node.isConnected && !node.disabled && node.getClientRects().length > 0; };
  const goInto = function (dialog) { const first = $$(STOPS, dialog).find(usable); if (first) first.focus(); };
  /** Dialogs are opened and closed in many places by one class, so one observer looks after the keyboard: the focus goes into a
      dialog that opens, stays there, and goes back to where it was when it closes. */
  function watchDialogs() {
    const last = new Map(), page = $("#main-content");           // where the focus was last, in each dialog and on the page
    let outside = null;
    const remember = function (node) { const dialog = node.closest(".tn-modal"); if (dialog) last.set(dialog, node); else if (node !== page) outside = node; };
    document.addEventListener("focusin", function (event) {
      const top = openDialogs().pop();
      if (top && !top.contains(event.target)) goInto(top); else remember(event.target);
    });
    // Not every window gives the focus to a button that is clicked (macOS does not), so what was pressed counts too.
    document.addEventListener("mousedown", function (event) {
      const stop = event.target.closest(STOPS);
      if (stop) remember(stop); else if (!openDialogs().length) outside = null;
    }, true);
    $$(".tn-modal").forEach(function (dialog) {
      let open = !dialog.classList.contains("hidden");
      new MutationObserver(function () {
        const now = !dialog.classList.contains("hidden"), active = document.activeElement;
        if (now === open) return;
        open = now;
        if (open) {
          atFirst.set(dialog, content(dialog));
          if (!dialog.contains(active)) goInto(dialog);
        } else if (!active || active === document.body || active === page || dialog.contains(active)) {      // else a script has already chosen another place
          const under = openDialogs().pop(), back = under ? last.get(under) : outside;
          if (usable(back)) back.focus({ preventScroll: true }); else if (under) goInto(under); else page.focus({ preventScroll: true });
        }
        document.dispatchEvent(new CustomEvent("tn:dialog", { detail: { id: dialog.id, open: open } }));
      }).observe(dialog, { attributes: true, attributeFilter: ["class"] });
    });
    document.addEventListener("keydown", function (event) {      // Tab goes round in the dialog
      const dialog = /^Tab$/.test(event.key) ? openDialogs().pop() : null;
      if (!dialog) return;
      const stops = $$(STOPS, dialog).filter(usable);
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement), end = event.shiftKey ? 0 : stops.length - 1;
      if (at === -1 || at === end) { event.preventDefault(); stops[event.shiftKey ? stops.length - 1 : 0].focus(); }
    });
  }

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
        held.set(field, holds(field));
        if (field.dataset.giftField !== undefined) TN.gifts.tile(field);      // its button shows the gift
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

  /** The level a viewer needs in the Fan Club is asked for only while the list next to it says "Fan Club members". */
  function fanField(id) {
    const field = $(id);
    field.classList.toggle("hidden", $("select", field.parentElement).value !== "fan_club");
  }

  // ── Formatting ──────────────────────────────────────────────────────────
  const fmt = {
    num(value) { return Number(value || 0).toLocaleString(LANG); },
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
  /** The link of an overlay as it goes into the streaming program. TikTok LIVE Studio takes no link to localhost; when the links are for it
      (Overlays tab), they carry a name that leads to this computer as well. Previews in the dashboard stay with overlayUrl. */
  function linkUrl(path, params) {
    const host = document.documentElement.dataset.links, link = overlayUrl(path, params);
    return host ? link.replace(/^http:\/\/(?:\[[^\]]*\]|[^:/]+)/, "http://" + host) : link;
  }
  /** The streaming program the links are for was chosen: here, or in another window. The links that are shown already follow. */
  function linksFor(studio) {
    const box = $("#links-for");
    document.documentElement.dataset.links = studio ? box.dataset.host : "";
    $$("button", box).forEach(function (button) {
      const chosen = (button.dataset.studio === "1") === studio;
      button.classList.toggle("active", chosen); button.setAttribute("aria-pressed", String(chosen));
    });
    $$(".tn-url input").forEach(function (field) {
      const path = /^http:\/\/[^/]+(\/overlay\/.+|\/widget(?:\?.*)?)$/.exec(field.value);
      if (path) field.value = linkUrl(path[1]);
    });
  }
  /** Fill a <select> with the user's rules ("Nothing" first) and select one of them. */
  async function fillRules(target, selectedId) {
    const select = typeof target === "string" ? $(target) : target;
    const rules = (await api("/api/actions", { quiet: true })).rules;
    setHTML(select, html`<option value="0">Nothing</option>${rules.map(function (rule) { return html`<option value="${rule.id}" data-notranslate>${rule.name}</option>`; })}`);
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
  const lists = [];
  /** A list that grows by itself at the bottom (chat, activity). Rows are collected for a moment and added together: measuring the list for
      every single one kept a busy stream's page at work all the time. `keep` rows stay, or `reading` while the streamer has scrolled up;
      a list that keeps some rows longer than others says with `extra(box)` which ones go. */
  function gather(selector, options) {
    const box = $(selector), waiting = [], keep = options.keep, reading = options.reading || keep;
    const oldest = function (stick) { return Array.from(box.children).slice(0, Math.max(0, box.children.length - (stick ? keep : reading))); };
    let timer = null, last = null;
    const list = {
      add(row) { waiting.push(row.value); if (waiting.length > keep) waiting.shift(); if (!timer) timer = setTimeout(list.flush, 120); },
      flush() {
        clearTimeout(timer); timer = null;
        if (!waiting.length) return;
        const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        box.insertAdjacentHTML("beforeend", waiting.join(""));
        waiting.length = 0;
        const over = options.extra ? options.extra(box) : oldest(stick);
        over.forEach(function (row) { row.remove(); });
        if (options.added) options.added(over.length > 0);
        if (stick) box.scrollTop = box.scrollHeight;
      },
      clear() { waiting.length = 0; box.textContent = ""; },
      /** Before the server is asked for the list: what arrives from now on may not be in its answer. */
      mark() { list.flush(); last = box.lastElementChild; },
      /** Show the server's answer. What arrived since mark() stays under it, unless the answer has it already (data-key tells). Those rows
          are left where they are: a row that is put in again would be read as words of the app and translated. */
      fill(rows) {
        list.flush();
        const old = Array.from(box.children), from = old.indexOf(last) + 1, late = {};      // key -> how many of these arrived: somebody may send the same gift twice
        old.slice(from).forEach(function (row) { late[row.dataset.key] = (late[row.dataset.key] || 0) + 1; });
        old.slice(0, from).forEach(function (row) { row.remove(); });
        const first = box.firstElementChild;
        box.insertAdjacentHTML("afterbegin", rows.value);
        Array.from(box.children).slice(0, first ? Array.from(box.children).indexOf(first) : undefined).reverse().forEach(function (row) { if (late[row.dataset.key] > 0) { late[row.dataset.key]--; row.remove(); } });
        box.scrollTop = box.scrollHeight;
      },
    };
    lists.push(list);
    return list;
  }
  /** Put every row that waits onto the page now, for whoever looks for one. */
  function flushRows() { lists.forEach(function (list) { list.flush(); }); }
  function debounce(fn, ms) {
    let timer = null;
    return function () { const args = arguments, self = this; clearTimeout(timer); timer = setTimeout(function () { fn.apply(self, args); }, ms); };
  }
  /** Avatar markup with a letter fallback. */
  function avatar(url, name, size) {
    const px = size || 36;
    const letter = window.ART.letter(name);
    const fallback = html`<span class="inline-flex items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-cyan-500 text-white font-bold shrink-0" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.45)}px">${letter}</span>`;
    if (!url) return fallback;
    return html`<img src="${url}" alt="" class="rounded-full object-cover shrink-0 bg-gray-800" style="width:${px}px;height:${px}px" data-fallback="${letter}" loading="lazy">`;
  }

  // ── Tabs ────────────────────────────────────────────────────────────────
  function tab(id, definition) { tabs[id] = definition || {}; }
  let noted = null;                                // the last note
  /** What is lost when another tab is shown: how far this one was scrolled, and what is typed into it and not saved. For show(id, note). */
  function asItStands() { noted = { id: current, at: $("#main-content").scrollTop, typed: Array.from(unsaved).map(function (field) { return { field: field, is: holds(field) }; }) }; return noted; }
  /** The note of the tab that waits under the control panel beside a game. */
  const waiting = function () { return document.body.classList.contains("cockpit") ? noted : null; };
  /** Of these fields nothing has to be kept any more: they are stored, or stand where they stood. A field that is left for the control panel is stored only after the note was written. */
  function settled(which) {
    unsaved.forEach(function (field) { if (which(field)) unsaved.delete(field); });
    if (noted) noted.typed = noted.typed.filter(function (one) { return !which(one.field); });
  }
  /** `back`: a note. She did not leave that tab herself (cockpit.js), so she is where she was in it, and what she has typed is there again. */
  function show(id, back) {
    if (!tabs[id] || !$("#section-" + id)) id = "live";
    if (current && current !== id && tabs[current].hide) tabs[current].hide();
    $$("[data-section]").forEach(function (section) { section.classList.toggle("hidden", section.dataset.section !== id); });
    $$("[data-tab]").forEach(function (button) {
      const active = button.dataset.tab === id;
      button.classList.toggle("active", active);
      if (active) { button.setAttribute("aria-current", "page"); button.scrollIntoView({ block: "nearest" }); } else button.removeAttribute("aria-current");
    });
    current = id;
    document.dispatchEvent(new CustomEvent("tn:tab", { detail: { id: id } }));
    if (!document.body.classList.contains("cockpit")) try { localStorage.setItem("tiknova_tab", id); } catch (error) { /* private mode */ }      // the control panel beside a game shows the Live tab only for as long as it is open
    unsaved.clear();
    const kept = back || waiting();
    if (outdated && !(kept && (kept.typed.length || openDialogs().length))) { loadAgain(); return; }
    behind = !socket.connected;                    // opened while the app is away: it is filled when the app is back
    const filled = fillTab(id), page = $("#main-content");
    guard(filled);
    page.scrollTop = back ? back.at : 0;
    if (!back) return;
    const backAgain = function () {
      if (current !== id) return;
      back.typed.forEach(function (one) {          // the server's answer has just been written over it
        if (!one.field.isConnected || one.field.type === "file" || holds(one.field) === one.is) return;
        if (one.field.type === "checkbox") one.field.checked = one.is; else one.field.value = one.is;
        one.field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      page.scrollTop = back.at;
    };
    filled.then(backAgain, backAgain);
  }
  /** Fill a tab from the server. Its init runs once, before the first show, and again if the app was away the first time. */
  async function fillTab(id) {
    const mine = ++filling;
    if (!started.has(id)) started.set(id, (async function () { if (tabs[id].init) await tabs[id].init(); })());
    try { await started.get(id); } catch (error) { started.delete(id); throw error; }
    if (mine === filling && tabs[id].show) await tabs[id].show();      // unless the streamer went on to another tab meanwhile
  }

  // ── Handlers ────────────────────────────────────────────────────────────
  const saving = new Set();                        // dialogs that are being saved: a second Enter does not make a second rule
  function on(name, fn) { handlers[name] = fn; }
  function guard(result) {
    if (result && typeof result.catch === "function") {
      result.catch(function (error) { if (!error || !error.handled) { console.error(error); toast("Something went wrong. Details are in the app log.", "error"); } });
    }
  }
  // Fields save themselves when they change. If the server refuses, the page must not go on showing what was not stored: a
  // switch, a choice or a number goes back to what it was. A typed text stays, so nobody has to type it again, but it is marked.
  const held = new WeakMap(), refused = new WeakSet(), TYPED = ["text", "password", "search", "url", "textarea"];
  const holds = function (field) { return field.type === "checkbox" ? field.checked : field.value; };
  function mark(field, wrong) { if (wrong) field.setAttribute("aria-invalid", "true"); else field.removeAttribute("aria-invalid"); }
  /** For a value the page itself cannot accept: throw TN.refuse("why") */
  function refuse(message) { toast(message, "error"); const error = new Error(message); error.handled = true; return error; }
  function orPutBack(field, result) {
    if (!result || typeof result.then !== "function" || !field || field.type === "file") return result;
    const gift = field.dataset.giftField !== undefined, sent = holds(field), before = field.type === "checkbox" ? !sent : gift ? field.dataset.giftWas : held.get(field);
    return result.then(function (value) {
      held.set(field, holds(field));                 // the tab may have put in what was really stored
      if (refused.delete(field)) mark(field, false);  // a mark the tab made itself stays
      return value;
    }, function (error) {
      if (TYPED.includes(field.type)) { refused.add(field); mark(field, true); }
      else if (before !== undefined && holds(field) === sent) { if (field.type === "checkbox") field.checked = before; else if (gift) TN.gifts.put(field, before); else field.value = before; }
      throw error;
    });
  }
  function dispatch(attribute, event) {
    const element = event.target.closest("[" + attribute + "]");
    if (!element) return;
    const name = element.getAttribute(attribute);
    const fn = handlers[name];
    if (attribute === "data-submit" || element.tagName === "A") event.preventDefault();
    if (!fn) { console.error("No handler for " + name); return; }
    const submit = attribute === "data-submit", change = attribute === "data-change";
    if (submit && saving.has(element)) return;
    let result;
    try { result = fn(element, event); } catch (error) { console.error(error); toast("Something went wrong. Details are in the app log.", "error"); return; }
    if (change) result = orPutBack(event.target, result);
    guard(result);
    if (!submit && !change) return;
    if (submit && element.closest(".tn-modal")) saving.add(element);
    Promise.resolve(result).then(function () { settled(function (field) { return element.contains(field); }); },
      function () { if (change && !TYPED.includes(event.target.type)) settled(function (field) { return field === event.target; }); })      // a switch or a list that was refused stands where it stood
      .then(function () { saving.delete(element); if (behind || outdated) catchUp(); });
  }

  // ── Sound in the dashboard ──────────────────────────────────────────────
  // The server sends sounds and speech here only when no alerts overlay is
  // open in OBS, so they are never heard twice.
  const player = window.makeSpeaker();
  function play(url, volume) { player.speech({ url: url, volume: volume }); }

  // ── TikTok status in the sidebar ────────────────────────────────────────
  const status = { state: "idle", error: "", username: "" };
  function paintStatus() {
    const looks = {
      connected: ["bg-emerald-500 animate-pulse", "text-emerald-400", t("Live: @{0}", [status.username])],
      paused: ["bg-amber-400", "text-amber-300", t("Paused: @{0}", [status.username])],
      connecting: ["bg-amber-400 animate-pulse", "text-amber-300", "Connecting…"],
      offline: ["bg-gray-500", "text-gray-400", status.username ? t("@{0} is offline", [status.username]) : "Offline"],
      error: ["bg-red-500", "text-red-400", "Connection problem"],
      idle: ["bg-gray-500", "text-gray-400", status.username ? "Not connected" : "No TikTok user set"],
    }[status.state] || ["bg-gray-500", "text-gray-400", status.state];
    $("#tiktok-dot").className = "w-2.5 h-2.5 rounded-full shrink-0 " + looks[0];
    $("#tiktok-text").className = "min-w-0 break-words leading-tight " + looks[1];
    $("#tiktok-text").textContent = looks[2];
    const errorBox = $("#tiktok-error");
    const told = status.state === "error" || status.state === "connecting" ? status.error : "";      // a drop in the middle of a live is no problem yet
    errorBox.textContent = told;
    errorBox.className = "text-[11px] mt-1 break-words " + (status.state === "error" ? "text-red-400" : "text-amber-300") + (told ? "" : " hidden");
    document.dispatchEvent(new CustomEvent("tn:status", { detail: status }));
  }
  async function loadStatus() {
    const data = await api("/api/status", { quiet: true });
    status.state = data.state; status.error = data.error; status.username = data.username; status.way = data.way;
    paintStatus();
    return data;
  }

  // ── When the app is gone for a while ────────────────────────────────────
  // A dashboard in a browser stays open when TikNova is closed or restarted, or while the computer sleeps. It says so, and fetches
  // what it missed. That fills the fields of the tab again, so it waits while a dialog is open or something typed is not saved.
  const unsaved = new Set();                       // fields of the open tab with something typed that only a button saves
  let behind = false, outdated = false, leaving = false;      // the tab shows old numbers; the whole page is of another version or language; it is being loaded again
  function loadAgain() {
    if (leaving) return;
    leaving = true;
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);      // the tab is remembered; the one in the address is where the page was opened. "?app=1" stays: preview.js knows by it that this is the app's window
    window.location.reload();
  }
  function catchUp() {
    if (!socket.connected || openDialogs().length || Array.from(unsaved).some(function (field) { return usable(field) && field.value !== ""; })) return;
    if (outdated) {
      const kept = waiting(), answering = kept && kept.typed.length || $$('[data-answer-bar] [data-bar="text"]').some(function (field) { return usable(field) && field.value !== ""; });
      if (answering) setTimeout(catchUp, 3000); else loadAgain();                     // nobody loses half an answer
      return;
    }
    if (behind) { behind = false; guard(fillTab(current)); }
  }
  /** For fields that are stored by themselves a moment later, or by a button of their own: whether something is typed that is not stored. */
  function typing(field, yes) {
    if (yes) { unsaved.add(field); return; }
    settled(function (one) { return one === field; });
    if (behind || outdated) catchUp();
  }
  /** The whole page has to be loaded again, as soon as nothing is lost by it. */
  function renew() { outdated = true; catchUp(); }
  function watchConnection() {
    let timer = null, met = false;
    document.addEventListener("input", function (event) {        // a search field and the made-up viewer of a test change nothing, and an answer bar is not filled by its tab
      if (event.target.closest("[data-section]") && !event.target.closest("[data-input], [data-answer-bar], #live-test-panel")) unsaved.add(event.target);
    });
    document.addEventListener("tn:dialog", function (event) { if (!event.detail.open) setTimeout(catchUp, 1000); });      // what the dialog was for is done first
    socket.on("disconnect", function () { behind = true; clearTimeout(timer); timer = setTimeout(function () { $("#gone").classList.remove("hidden"); }, 2000); });
    socket.on("connect", async function () {
      clearTimeout(timer);
      $("#gone").classList.add("hidden");
      if (!met) { met = true; behind = false; return; }      // the page was opened a moment ago
      document.dispatchEvent(new CustomEvent("tn:back"));
      try {
        const now = await api("/api/i18n", { quiet: true });
        outdated = outdated || now.version !== document.body.dataset.version || now.language !== LANG;
      } catch (error) { return; }
      catchUp();
    });
    socket.on("language_changed", function (data) { if (data.language !== LANG) renew(); });
  }

  function start() {
    watchDialogs();
    watchConnection();
    let pressed = null, released = null;             // a text selected with the mouse may end outside the dialog: that is no click beside it
    document.addEventListener("mousedown", function (event) { pressed = event.target; }, true);
    document.addEventListener("mouseup", function (event) { released = event.target; }, true);
    // The second click of a double-click counts for what the first one was aimed at. When that one has opened or closed a dialog, something else
    // lies under the mouse by now: a double-click on a gift would choose whatever gift comes up there, unseen.
    let under = null;
    document.addEventListener("click", function (event) {
      const top = openDialogs().pop();
      if (event.detail < 2) under = top; else if (top !== under) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    document.addEventListener("click", function (event) {
      const tabButton = event.target.closest("[data-tab]");
      if (tabButton) { show(tabButton.dataset.tab); return; }
      const closer = event.target.closest("[data-close]");
      if (closer) { modal.close(closer.dataset.close || closer.closest(".tn-modal").id); return; }
      const leaver = event.target.closest("[data-leave]");
      if (leaver) { guard(leave($("#" + leaver.dataset.leave))); return; }
      if (event.target.classList.contains("tn-modal")) { if (!question(event.target) && pressed === event.target && released === event.target) guard(leave(event.target)); return; }
      dispatch("data-action", event);
    });
    document.addEventListener("change", function (event) { dispatch("data-change", event); });
    document.addEventListener("input", function (event) { dispatch("data-input", event); });
    document.addEventListener("submit", function (event) { dispatch("data-submit", event); });
    const note = function (event) { if (/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) held.set(event.target, holds(event.target)); };
    document.addEventListener("focusin", note);
    document.addEventListener("pointerdown", function (event) { if (event.target !== document.activeElement) note(event); });      // Safari gives no focus to a list that is clicked
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (!$("#confirm-modal").classList.contains("hidden")) { closeConfirm(false); return; }
      if (!$("#prompt-modal").classList.contains("hidden")) { closePrompt(null); return; }
      const open = openDialogs().pop();
      if (open) guard(leave(open));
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

    socket.on("overlay_links", function (data) { linksFor(data.studio); });
    socket.on("toast", function (data) { toast(data.message, data.level); });
    socket.on("tiktok_status", function () { loadStatus().catch(function () {}); });
    socket.on("play_sound", player.sound);
    socket.on("play_tts", player.speech);
    socket.on("audio_control", function (data) { player.control(data.do); });
    socket.on("chat_removed", player.forget);
    const lastWindows = function (told) { $$("[data-last-window]").forEach(function (button) { button.classList.toggle("hidden", !told.remembered.includes(button.dataset.lastWindow)); }); document.dispatchEvent(new CustomEvent("tn:windows")); };
    socket.on("play_windows", lastWindows);                      // a game was closed: from now on its window can be opened as it was
    api("/api/play").then(lastWindows).catch(function () {});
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
    $: $, $$: $$, esc: esc, html: html, raw: raw, gameName: gameName, setHTML: setHTML, api: api, post: post, put: put, del: del,
    toast: toast, confirm: confirm, prompt: prompt, copy: copy, modal: modal, form: form, levels: levels, fmt: fmt, overlayUrl: overlayUrl, linkUrl: linkUrl, linksFor: linksFor, idle: idle,
    debounce: debounce, avatar: avatar, tab: tab, show: show, note: asItStands, on: on, start: start, socket: socket, play: play,
    mark: mark, refuse: refuse, fillRules: fillRules, fanField: fanField, showList: showList, gather: gather, flushRows: flushRows, t: t, count: count, lang: LANG,
    sendOnce: sendOnce, sending: sending, status: status, loadStatus: loadStatus, renew: renew, typing: typing, handlers: handlers, tabs: tabs,
  };
})();
window.TN = TN;  // reachable from other scripts and from the browser console
