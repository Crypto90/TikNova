/* The Companion: what all its areas share. Loaded after overlay.js, art.js and /i18n.js; every area is a file of its own that
   calls CP.area(…), and app.js puts them in their places at the end.

   A finger is not a mouse: nothing here appears only when something is pointed at, whatever is pressed is at least 44 pixels
   high, and what cannot be taken back asks a second time. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const CP = window.CP = { areas: [] };
  const $ = CP.$ = function (id) { return document.getElementById(id); };

  // ── What this device remembers ───────────────────────────────────────────
  const MEMORY = "tiknova_companion";
  const kept = CP.kept = { tab: "live", panes: ["chat", "live", "activity"], many: 2, awake: true };
  try { Object.assign(kept, JSON.parse(localStorage.getItem(MEMORY) || "{}")); } catch (error) { /* a private window */ }
  CP.keep = function () { try { localStorage.setItem(MEMORY, JSON.stringify(kept)); } catch (error) { /* a private window */ } };

  // ── Small signs on buttons, in the colour of their text (pictures come from art.js) ──
  const SIGNS = {
    play: '<path d="M8 5.200v13.600a1 1 0 001.500.900l11-6.800a1 1 0 000-1.800l-11-6.800A1 1 0 008 5.200z"/>', pause: '<rect x="6" y="4.500" width="4.500" height="15" rx="1.200"/><rect x="13.500" y="4.500" width="4.500" height="15" rx="1.200"/>',
    next: '<path d="M4.500 6v12a1 1 0 001.600.800L14 13v5a1 1 0 001 1h2.500a1 1 0 001-1V6a1 1 0 00-1-1H15a1 1 0 00-1 1v5L6.100 5.200A1 1 0 004.500 6z"/>', previous: '<path d="M19.500 6v12a1 1 0 01-1.600.800L10 13v5a1 1 0 01-1 1H6.500a1 1 0 01-1-1V6a1 1 0 011-1H9a1 1 0 011 1v5l7.900-5.800a1 1 0 011.600.800z"/>',
    close: '<path class="line" d="M6 6l12 12M18 6L6 18"/>', down: '<path class="line" d="M6 9.500l6 6 6-6"/>', up: '<path class="line" d="M6 14.500l6-6 6 6"/>', top: '<path class="line" d="M12 20V8M6.500 13L12 7.500 17.500 13M6 4h12"/>',
    plus: '<path class="line" d="M12 5v14M5 12h14"/>', minus: '<path class="line" d="M5 12h14"/>', check: '<path class="line" d="M5 12.500l4.500 4.500L19 7.500"/>', search: '<circle class="line" cx="10.500" cy="10.500" r="6"/><path class="line" d="M15 15l5 5"/>',
    send: '<path d="M3.500 4.600l17 6.500a1 1 0 010 1.800l-17 6.500 2.300-6.400L14 12l-8.200-1z"/>', low: '<path d="M4 9.500v5h3.500L13 19V5L7.500 9.500z"/><path class="line" d="M16.500 9.500a4 4 0 010 5"/>', loud: '<path d="M3 9.500v5h3.500L12 19V5L6.500 9.500z"/><path class="line" d="M15 9.500a4 4 0 010 5M17.800 7a7.500 7.500 0 010 10"/>',
    two: '<rect class="line" x="4" y="5" width="16" height="14" rx="2.500"/><path class="line" d="M12 5v14"/>', three: '<rect class="line" x="3" y="5" width="18" height="14" rx="2.500"/><path class="line" d="M9 5v14M15 5v14"/>',
    dots: '<circle cx="5.500" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="18.500" cy="12" r="1.900"/>', device: '<rect class="line" x="6.500" y="3" width="11" height="18" rx="2.500"/><path class="line" d="M11 17.700h2"/>',
    eye: '<path class="line" d="M2.500 12a11 11 0 0119 0 11 11 0 01-19 0z"/><circle cx="12" cy="12" r="2.600"/>',
    off: '<path class="line" d="M4 4l16 16M9.500 5.500A9.500 9.500 0 0121.500 12a13 13 0 01-2.600 3.400M6 7.500A13 13 0 002.500 12a9.700 9.700 0 0012.300 6"/>', full: '<path class="line" d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
    star: '<path class="line" d="M12 3.800l2.500 5.100 5.700.800-4.100 4 1 5.600-5.100-2.700-5.100 2.700 1-5.600-4.100-4 5.700-.800z"/>', swap: '<path class="line" d="M7.500 20V5M4 8.500L7.500 5 11 8.500M16.500 4v15M13 15.500l3.500 3.500 3.500-3.500"/>',
    translate: '<path class="line" d="M3 6.200h10.500M8.200 3.700v2.500M11.300 6.200c-.700 3.900-3.500 6.900-7.300 8.300M5.300 9c1.100 2.400 3 4.100 5.400 5.100M12.300 20.500l4.200-10 4.200 10M13.700 17.200h5.600"/>', person: '<circle class="line" cx="9.500" cy="8" r="3.700"/><path class="line" d="M3 20c.300-3.900 2.900-6.100 6.500-6.100 1.300 0 2.500.300 3.500.900M16 15.500l5 5M21 15.500l-5 5"/>',
    shuffle: '<path class="line" d="M3.500 7.500h2.700c2 0 3.300 1 4.400 2.800l2.300 3.400c1.200 1.800 2.400 2.800 4.400 2.800H20M3.500 16.500h2.700c1.400 0 2.400-.500 3.200-1.300M14.100 8.800c.900-.800 1.900-1.300 3.200-1.300H20M17.300 4.700l2.800 2.800-2.800 2.800M17.300 13.700l2.800 2.800-2.800 2.800"/>', ban: '<circle class="line" cx="12" cy="12" r="8"/><path class="line" d="M6.400 6.400l11.200 11.200"/>',
    repeat: '<path class="line" d="M4 11.500V10a3.500 3.500 0 013.500-3.500H19M16.300 3.800L19 6.500l-2.700 2.700M20 12.500V14a3.500 3.500 0 01-3.500 3.500H5M7.700 14.800L5 17.500l2.700 2.700"/>', once: '<path class="line" d="M4 11.500V10a3.500 3.500 0 013.500-3.500H19M16.300 3.800L19 6.500l-2.700 2.700M20 12.500V14a3.500 3.500 0 01-3.500 3.500H5M7.700 14.800L5 17.500l2.700 2.700M11 11l1.300-.900v4"/>',
    again: '<path class="line" d="M19.200 14.500a7.600 7.600 0 11-1.800-7.900L20.500 9.500M20.500 4.500v5h-5"/>',
  };
  CP.sign = function (name, size) {
    const node = el("span", "sign");
    node.setAttribute("aria-hidden", "true");
    node.innerHTML = '<svg viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) + '">' + SIGNS[name] + "</svg>";
    return node;
  };

  /** An element with things in it: CP.box("card", first, "text", …). Text is always text, never markup. */
  CP.box = function (className, ...inside) { const node = el("div", className); node.append(...inside.filter(function (one) { return one !== null && one !== undefined && one !== false; })); return node; };

  // ── Asking the computer ──────────────────────────────────────────────────
  /** This device was removed, or its key is gone: the page that asks for a code takes over. */
  CP.door = function () {
    try { sessionStorage.setItem("tiknova_removed", "1"); } catch (error) { /* a private window */ }
    window.location.replace("/companion");
  };
  async function ask(url, options) {
    let response;
    try { response = await fetch(url, options); } catch (error) { return { success: false, error: "TikNova is not answering." }; }
    if (response.status === 401) { CP.door(); return new Promise(function () {}); }
    return response.json().catch(function () { return { success: false, error: "Something went wrong. Details are in the app log." }; });
  }
  CP.get = function (url) { return ask(url, { cache: "no-store" }); };
  CP.post = function (url, fields) { return ask(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields || {}) }); };

  // ── A word at the foot of the page, for a few seconds ────────────────────
  let wordTimer = 0;
  CP.word = function (text, bad) {
    const node = $("word");
    node.textContent = text;
    node.className = "show" + (bad ? " bad" : "");
    clearTimeout(wordTimer);
    wordTimer = setTimeout(function () { node.className = ""; }, bad ? 6000 : 2500);
  };
  CP.problem = function (text) { CP.word(say(text || "That did not work."), true); };

  // ── Buttons ──────────────────────────────────────────────────────────────
  /** A button that does something on the computer and shows on itself whether it worked. */
  CP.button = function (label, run, className, sign) {
    const node = el("button", "key " + (className || ""));
    node.type = "button";
    if (sign) node.append(CP.sign(sign));
    node.append(el("span", "label", label));
    CP.press(node, run);
    return node;
  };
  /** run(node, again) does what the button is for. Until it is done, a press does nothing; again() says whether there was one. */
  CP.press = function (node, run) {
    let busy = false, more = false;
    node.addEventListener("click", async function () {
      if (busy) { more = true; return; }                    // a finger that taps twice means it once
      busy = true;
      more = false;
      try {
        const result = await run(node, function () { return more; });
        if (result && result.success === false) { CP.problem(result.error); flash("failed"); } else if (result) flash("done");
      } catch (error) { console.error("[TikNova]", error); CP.problem(); flash("failed"); } finally { busy = false; }
    });
    function flash(how) { node.classList.add(how); setTimeout(function () { node.classList.remove(how); }, 900); }
  };
  /** A button for what cannot be taken back: the first press asks, a second one within three seconds does it. */
  CP.careful = function (label, run, className, sign) {
    let asked = 0, timer = 0;
    const node = CP.button(label, async function () {
      const waited = Date.now() - asked;
      if (asked && waited < 350) return;                    // a double tap counts as one
      clearTimeout(timer);
      if (asked) { calm(); return run(node); }
      asked = Date.now();
      node.classList.add("sure");
      node.querySelector(".label").textContent = say("Are you sure?");
      timer = setTimeout(calm, 3000);
    }, className, sign);
    function calm() { asked = 0; node.classList.remove("sure"); node.querySelector(".label").textContent = label; }
    return node;
  };
  CP.icon = function (sign, label, run, className) {
    const node = el("button", ["round", className || ""].join(" ").trim());
    node.type = "button";
    node.setAttribute("aria-label", label);
    node.append(CP.sign(sign, 22));
    CP.press(node, run);
    return node;
  };
  /** One of several, all in sight: [[value, label], …]. */
  CP.choice = function (entries, value, change) {
    const box = el("div", "choice");
    const nodes = entries.map(function (entry) {
      const node = el("button", "", entry[1]);
      node.type = "button";
      node.addEventListener("click", function () { set(entry[0]); change(entry[0]); });
      box.append(node);
      return node;
    });
    function set(next) { entries.forEach(function (entry, index) { nodes[index].classList.toggle("on", entry[0] === next); nodes[index].setAttribute("aria-pressed", String(entry[0] === next)); }); }
    box.set = set;
    set(value);
    return box;
  };
  /** A switch with its words. change(on) returns the promise of the request; if it fails, the switch goes back. */
  CP.toggle = function (label, on, change, hint) {
    const node = el("button", "toggle"), words = CP.box("words", el("b", "", label), hint && el("span", "", hint));
    node.type = "button";
    node.setAttribute("role", "switch");
    node.append(words, el("i"));
    node.set = function (next) { node.on = next; node.setAttribute("aria-checked", String(next)); };
    node.set(on);
    CP.press(node, async function () {
      const next = !node.on;
      node.set(next);
      const result = await change(next);
      if (result && result.success === false) { node.set(!next); return result; }
    });
    return node;
  };
  /** One of many, in the list the device has for that. change(value) returns the promise of the request. node.fill([[value, words], …]) keeps what is chosen. */
  CP.select = function (label, change) {
    const node = el("select");
    node.setAttribute("aria-label", label);
    node.fill = function (entries) {
      const before = node.value;
      node.replaceChildren(...entries.map(function (entry) { const option = el("option", "", entry[1]); option.value = entry[0]; return option; }));
      node.value = before;
    };
    node.addEventListener("change", async function () {
      const result = change && await change(node.value);
      if (result && result.success === false) CP.problem(result.error);
    });
    return node;
  };
  /** A slider between two loudspeakers. send(value) returns the promise of the request; it runs while the finger moves, five times a second
      at most. node.set(value) is what the computer says: it does not pull the slider from under the finger. */
  CP.slider = function (label, send) {
    const slider = el("input"), node = CP.box("volume", CP.sign("low", 24), slider, CP.sign("loud", 24));
    let turning = 0, sent = 0, timer = 0, busy = false, next = null;
    slider.type = "range"; slider.min = 0; slider.max = 100;
    slider.setAttribute("aria-label", label);
    function show(value) { slider.value = value; slider.style.setProperty("--at", value + "%"); }
    async function run(value) {
      if (busy) { next = value; return; }             // a slow computer gets where the finger is now, not every place it has been
      busy = true; sent = Date.now();
      const result = await send(value);
      busy = false;
      if (result && result.success === false) CP.problem(result.error);
      if (next !== null) { value = next; next = null; run(value); }
    }
    slider.addEventListener("input", function () {
      const value = Number(slider.value);
      turning = Date.now() + 1500;
      show(value);
      clearTimeout(timer);
      if (Date.now() - sent > 200) run(value); else timer = setTimeout(run, 200, value);
    });
    node.set = function (value) { if (Date.now() > turning) show(value); };
    return node;
  };
  /** A field or a list with its name above it. */
  CP.named = function (name, control) { const node = el("label", "named"); node.append(el("span", "", name), control); return node; };
  /** A piece of an area with its headline. node.words is the headline, node.more stands at its end. */
  CP.part = function (title, art, ...inside) {
    const words = el("h3", "", title), more = el("span", "count"), node = CP.box("part", CP.box("head", TN.art(art, 22), words, more), ...inside);
    node.more = more;
    node.words = words;
    return node;
  };
  CP.nothing = function (text) { return el("p", "nothing", text); };
  CP.head = function (title, ...more) { return CP.box("head", el("h3", "", title), ...more); };

  // ── The sheet that comes up from below ───────────────────────────────────
  let closed = null;
  CP.sheet = function (title, inside, whenClosed) {
    $("sheet-title").textContent = title;
    $("sheet-body").replaceChildren(...inside);
    $("cover").hidden = false;
    closed = whenClosed || null;
  };
  CP.unsheet = function () { if ($("cover").hidden) return; $("cover").hidden = true; $("sheet-body").replaceChildren(); if (closed) closed(); closed = null; };
  $("sheet-close").append(CP.sign("close"));
  $("sheet-close").addEventListener("click", CP.unsheet);
  $("cover").addEventListener("click", function (event) { if (event.target === $("cover")) CP.unsheet(); });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") CP.unsheet(); });

  // ── Areas ────────────────────────────────────────────────────────────────
  /** One area: build(area) fills area.box. area.seen() is called when it comes into sight, area.mark() when something new arrived in it. */
  CP.area = function (key, title, art, build) {
    const area = { key: key, title: title, art: art, box: el("section", "area area-" + key), news: 0, open: false, seen: function () {} };
    area.box.setAttribute("aria-label", title);
    area.mark = function () { if (area.open && !document.hidden) return; area.news += 1; CP.marks(); };
    CP.areas.push(area);
    area.build = function () { build(area); };
    return area;
  };
  CP.of = function (key) { return CP.areas.find(function (area) { return area.key === key; }); };

  // ── Times ────────────────────────────────────────────────────────────────
  const two = function (n) { return String(n).padStart(2, "0"); };
  /** 3725 -> "1:02:05", 65 -> "1:05"; with `full` always hours, two digits each. */
  CP.length = function (seconds, full) {
    const s = Math.max(0, Math.floor(seconds || 0)), hours = Math.floor(s / 3600);
    return full ? two(hours) + ":" + two(Math.floor(s % 3600 / 60)) + ":" + two(s % 60) : (hours ? hours + ":" + two(Math.floor(s % 3600 / 60)) : String(Math.floor(s / 60))) + ":" + two(s % 60);
  };
  /** The clock of the computer: this device's own may be minutes off. */
  let ahead = 0;
  CP.setClock = function (server) { if (server) ahead = server - Date.now() / 1000; };
  CP.now = function () { return Date.now() / 1000 + ahead; };
  CP.clock = function (at) { return new Date(at).toLocaleTimeString(window.TN_LANG || "en", { hour: "2-digit", minute: "2-digit" }); };
  const ticks = [];
  CP.every = function (run) { ticks.push(run); };
  setInterval(function () { if (!document.hidden) ticks.forEach(function (run) { run(); }); }, 500);
})();
