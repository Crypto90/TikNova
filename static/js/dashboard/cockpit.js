/* The control panel beside a 3D game, and the card with its switches (tiknova/cockpit.py).

   F8 in the window of a game lays this window over the game, and the automatic mode drives on. Then this page is the panel: on the left the place for
   the picture of the game, which a window of ours draws exactly over it (windows/PreviewWindow.cs), and beside it the Live page in another shape. Nothing
   is made twice: it is the same page, and it goes back to what it was. The page only says where that place is, and that somebody wants to go on playing.

   What lies over a game must never be on stream. Windows hides this window from every recording, but not the small windows the browser engine opens by
   itself: the list of a <select>, the text of a title, what it says of a field that is not filled in as it should be, what was typed into a field before,
   whatever is dragged with the mouse, and its question whether the microphone may be used. As long as the panel is open there are none of them. The lists
   and the texts are drawn in the page, what stands in a title waits in data-title, and dictation.js does not ask. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, post } = TN;
  const SHELL = new URLSearchParams(window.location.search).get("app") === "1";      // only TikNova's own window can be the panel, never a browser tab
  const LOOK = 150, AGAIN = 3000, INSET = 6;       // milliseconds between two looks at the place, and until it is said again (the sign of life); how far from the edge of the place is looked
  const HINT = 500;                                // and until the text of a title is drawn
  const page = $("#main-content"), game = $("#ck-game");
  let state = null, news = 0, open = false;        // what the server said last, how often it told of something, and whether this page is the panel now
  let tab = "live", before = null;                 // the tab that is open, and a note of the one from before the panel (TN.note)

  function take(told, since) { if (told && since === news) { state = told; paint(); } }      // unless it told of something newer meanwhile
  async function ask(address, data, options) {
    const since = news, answer = await api("/api/cockpit" + address, Object.assign(data ? { method: "POST", body: data } : {}, options));
    take(answer.cockpit, since);
  }

  // ── The card with the switches ───────────────────────────────────────────
  /** Why it does not work here, or what is different. "" when there is nothing to say. */
  function why() {
    if (state.can === "old") return TN.t("Your Windows cannot hide a window from your stream yet. Windows 10 can do it from version 2004 on.");
    if (state.can === "missing") return TN.t("The programs for the windows of the games are missing. Install TikNova again.");
    if (state.can !== "yes") return /Windows/.test(navigator.userAgent) ? TN.t("This works only in TikNova's own window. Here TikNova runs in a browser.") : TN.t("This works only on Windows. Here nothing can lie over the game without your viewers seeing it too.");
    if (state.refused) return TN.t("Windows did not hide the bar from your stream, so TikNova took it away again. Start TikNova again to try once more.");
    return state.key ? "" : TN.t("F8 belongs to one of your own hotkeys. The control panel opens with the button at the right edge of the game.");
  }
  function paintCards() {
    $$("[data-cockpit]").forEach(function (card) {
      const note = $("[data-cockpit-why]", card), words = why();
      if (note.textContent !== words) note.textContent = words;
      note.classList.toggle("hidden", !words);
      $("[data-cockpit-works]", card).classList.toggle("hidden", state.can !== "yes");
      $$("[data-set]", card).forEach(function (field) {
        const name = field.dataset.set, off = name !== "on" && !state.on || ["chat", "gift_from"].includes(name) && !state.bar;      // it belongs to something that is switched off
        if (field.type === "checkbox") field.checked = state[name]; else if (field !== document.activeElement) field.value = state[name];
        field.disabled = off;
        field.closest("label").classList.toggle("opacity-50", off);
      });
    });
  }
  TN.on("cockpit.set", async function (field) {
    const name = field.dataset.set, value = field.type === "checkbox" ? field.checked : field.value.trim() === "" ? 1000 : Math.min(1000000, Math.max(1, Math.round(Number(field.value)) || 1));
    await ask("", { [name]: value });
    if (field.type !== "checkbox") field.value = state[name];
  });

  // ── The panel ────────────────────────────────────────────────────────────
  const tools = $("#ck-tools"), own = [$("#pv-show"), $("#pv-to")], after = own[1].nextElementSibling;      // two buttons of the Live page, whose head is not there in the panel
  let stats = {}, second = null, held = false;     // held: keys she was steering with may still be down
  function enter() {
    open = held = true;
    TN.handlers["menu.close"]();                   // open over the page of a narrow window it keeps the mouse and the keyboard from everything in it
    if (document.activeElement) document.activeElement.blur();      // a field that is stored when she leaves it is stored now
    before = TN.note();
    document.body.classList.add("cockpit");
    if (tab !== "live") TN.show("live");
    [game, $("#ck-head")].forEach(function (node) { node.classList.remove("hidden"); });
    tools.prepend(...own);
    hideAll(document.body);
    watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["title"] });
    page.focus({ preventScroll: true });
    page.scrollTop = 0;
    api("/api/stats", { quiet: true }).then(function (answer) { stats = answer.stats || stats; badge(); }).catch(function () {});
    second = setInterval(badge, 1000);
    sent.at = -AGAIN;
    look();
    timer = setInterval(look, LOOK);
  }
  function leave() {
    open = false;
    clearInterval(timer);
    clearInterval(second);
    rollUp();
    sounds(false);
    hint(null);
    watcher.disconnect();
    showAll();
    after.before(...own);
    [game, $("#ck-head")].forEach(function (node) { node.classList.add("hidden"); });
    document.body.classList.remove("cockpit", "shown");
    if (tab !== before.id) TN.show(before.id, before); else page.scrollTop = before.at;
    requestAnimationFrame(function () { requestAnimationFrame(function () {      // drawn: only now Windows may show this window to others again
      if (!open) api("/api/cockpit/place", { method: "POST", body: { at: Date.now(), place: null }, quiet: true }).catch(function () { /* then it is not waited for */ });
    }); });
  }
  let closing = false;
  async function close(then) {
    if (closing) return;
    closing = true;
    try { await ask("/close", { then: then }, { quiet: true }); }
    catch (error) {
      if (error.data) take(error.data.cockpit, news); else TN.toast("TikNova is not responding. Is the app still running?", "error");      // it was closed already: then the answer says so
    } finally { closing = false; }
  }
  TN.on("cockpit.close", function () { return close(""); });
  document.addEventListener("keydown", function (event) {      // the keys from the game must not write into a field or press a button: a dialog that is still open takes the keyboard to its first one
    if (!open || !held) return;
    if (!event.repeat) { held = false; return; }      // the first one that is meant for the panel
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener("keydown", function (event) {      // also in a field and over a dialog, which stays open. Held down it does nothing, or the panel would open and close in turns
    if (!open || !state.key || event.key !== state.key || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    if (!event.repeat) close("");
  }, true);

  /** How long the LIVE runs, as the bar over the game says it. */
  function badge() {
    const node = $("#ck-live"), now = TN.status.state, live = now === "connected" && stats.began;
    node.className = "tn-badge " + (live ? "bg-emerald-500/20 text-emerald-300" : now === "paused" ? "bg-amber-500/20 text-amber-300" : "");
    const words = live ? TN.t("LIVE {0}", [TN.fmt.duration(Math.floor(Date.now() / 1000 - stats.began))]) : now === "paused" ? TN.t("Paused") : TN.t("Not live");
    if (node.textContent !== words) node.textContent = words;
  }
  TN.socket.on("stats", function (now) { stats = now; });

  let drawn = "";
  /** What stands in the place of the game: its name until the picture lies over it, or why there is none. */
  function paintGame() {
    const next = !["missing", "failed"].includes(state.picture) ? html`<div class="ck-quiet"><i class="fa-solid fa-gamepad"></i><b data-notranslate>${TN.gameName(state.name)}</b></div>`
      : html`<div class="ck-says"><p>${state.drives === "off" ? TN.t("The game is switched off.") : TN.t("The picture of the game cannot be shown here. The game goes on, and the automatic mode is driving.")}</p>
        <button type="button" class="tn-btn-ghost" data-action="cockpit.close"><i class="fa-solid fa-play text-emerald-400"></i> Continue playing</button></div>`;
    if (drawn !== next.value) { drawn = next.value; setHTML(game, next); }
  }
  function paint() {
    paintCards();
    const wanted = SHELL && Boolean(state.panel);
    if (wanted) paintGame();
    if (wanted !== open) { if (wanted) enter(); else leave(); }
    if (!open) return;
    document.body.classList.toggle("shown", state.panel === "open");      // the window is there: now what is in it comes in
    $("#ck-close .tn-key").classList.toggle("hidden", !state.key);
    $("#ck-back").classList.toggle("hidden", tab === "live");
    $("#ck-levels").classList.toggle("hidden", !state.game || state.game === "lamp");      // a night of Lamplighter has no levels to choose from
    badge();
  }

  // ── Where the picture of the game belongs ────────────────────────────────
  const sent = { place: "", at: 0, rest: 0 };      // what the server was told last, and when
  let timer = null;
  /** The place in shares of the page, or null while something of the page lies over it: a dialog, or a notice. */
  function place() {
    const box = game.getBoundingClientRect(), across = [box.left + INSET, (box.left + box.right) / 2, box.right - INSET], down = [box.top + INSET, (box.top + box.bottom) / 2, box.bottom - INSET];
    if (!box.width || !box.height || window.visualViewport && window.visualViewport.scale !== 1) return null;
    if (across.some(function (x) { return down.some(function (y) { const at = document.elementFromPoint(x, y); return !at || !game.contains(at); }); })) return null;
    if ($$(".tn-toast").concat($("#gone")).some(function (node) { const one = node.getBoundingClientRect(); return one.width && one.left < box.right && one.right > box.left && one.top < box.bottom && one.bottom > box.top; })) return null;      // these let the mouse through, so the points above do not meet them
    return [box.left / window.innerWidth, box.top / window.innerHeight, box.width / window.innerWidth, box.height / window.innerHeight].map(function (share) { return Math.round(Math.min(1, Math.max(0, share)) * 1e6) / 1e6; });
  }
  function look() {
    if (!open || document.hidden) return;          // a window that is minimised draws nothing and says nothing: it is not in front then, either
    const where = place(), text = JSON.stringify(where), now = performance.now();
    if (now < sent.rest || text === sent.place && now - sent.at < AGAIN) return;
    sent.place = text; sent.at = now;
    api("/api/cockpit/place", { method: "POST", body: { at: Date.now(), place: where }, quiet: true }).catch(function () { sent.place = ""; sent.rest = performance.now() + 1000; });
  }

  // ── Nothing the browser engine opens a window for ────────────────────────
  const watcher = new MutationObserver(function (changes) {      // what is drawn or named while the panel is open
    if (!open) return;
    changes.forEach(function (change) { if (change.type === "childList") change.addedNodes.forEach(hideAll); else hideTitle(change.target); });
    if (list && !list.select.isConnected) rollUp();
    if (over && !over.isConnected) hint(null);
  });
  /** A field keeps an empty title: without any the engine says over it what is wrong with what stands in it. */
  function hideTitle(node) {
    const words = node.getAttribute("title"), field = node.matches("input,select,textarea");
    if (words === (field ? "" : null)) return;
    if (field) node.setAttribute("title", ""); else node.removeAttribute("title");
    if (!words) { node.removeAttribute("data-title"); return; }
    node.setAttribute("data-title", words);
    if (node.hasAttribute("aria-label") || !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(node.tagName)) return;
    if (String(node.innerText === undefined ? node.textContent : node.innerText).trim()) return;
    node.setAttribute("aria-label", words);        // a sign without words had its name from there
    node.setAttribute("data-named", "");
  }
  function hideOffers(node) {
    if (node.getAttribute("autocomplete") === "off") return;
    node.setAttribute("data-offers", node.getAttribute("autocomplete") || "");
    node.setAttribute("autocomplete", "off");
  }
  function hideAll(node) {
    if (node.nodeType !== 1) return;
    hideTitle(node);
    $$("[title],input,select,textarea", node).forEach(hideTitle);
    if (node.matches("input,textarea")) hideOffers(node);
    $$("input,textarea", node).forEach(hideOffers);
  }
  function showAll() {
    $$("[data-offers]").forEach(function (node) {
      if (node.dataset.offers) node.setAttribute("autocomplete", node.dataset.offers); else node.removeAttribute("autocomplete");
      node.removeAttribute("data-offers");
    });
    $$("[data-title]").forEach(function (node) {
      node.setAttribute("title", node.getAttribute("data-title"));
      node.removeAttribute("data-title");
      if (node.hasAttribute("data-named")) { node.removeAttribute("data-named"); node.removeAttribute("aria-label"); }
    });
    $$("input,select,textarea").forEach(function (node) { if (node.getAttribute("title") === "") node.removeAttribute("title"); });
  }

  let tip = null, waiting = null, over = null;     // the text that is drawn, the moment before it is, and what the mouse is on
  /** What stands in a title, beside its button after a moment, as the engine does it. The mouse goes through it, and so does the look at the place of the game. */
  function hint(node) {
    clearTimeout(waiting);
    if (tip) tip.remove();
    tip = null; over = node;
    if (!node) return;
    waiting = setTimeout(function () {
      const words = node.getAttribute("data-title"), at = node.getBoundingClientRect();
      if (!open || !words || !at.width) return;
      tip = document.createElement("div");
      tip.className = "ck-tip"; tip.textContent = words;
      tip.setAttribute("aria-hidden", "true"); tip.setAttribute("data-notranslate", "");      // the button has the name itself, and it is translated already
      document.body.append(tip);
      const own = tip.getBoundingClientRect(), left = page.getBoundingClientRect().left + 8, above = at.top - own.height - 6;      // above it, because below the buttons of the preview its picture would cover it
      tip.style.left = Math.max(left, Math.min(at.left + (at.width - own.width) / 2, window.innerWidth - own.width - 8)) + "px";
      tip.style.top = (above >= Math.max(4, $("#ck-head").getBoundingClientRect().top) ? above : at.bottom + 6) + "px";
    }, HINT);
  }
  document.addEventListener("mouseover", function (event) {
    if (!open) return;
    const node = event.target.closest ? event.target.closest("[data-title]") : null;
    if (node !== over) hint(node);
  });
  document.documentElement.addEventListener("mouseleave", function () { hint(null); });
  ["mousedown", "keydown", "wheel"].forEach(function (what) { document.addEventListener(what, function () { if (tip || waiting) hint(null); }, { capture: true, passive: true }); });
  document.addEventListener("dragstart", function (event) { if (open) event.preventDefault(); }, true);      // a picture or marked words: Windows draws them beside the mouse

  let list = null;                                 // the open list: { select, box, rows: [{ option, node }], at }
  /** The list of a <select>, drawn in the page. The keyboard stays where it is, so a dialog keeps it, and nothing is chosen before Enter or a click. */
  function unroll(select) {
    rollUp();
    select.focus({ preventScroll: true });
    const box = document.createElement("div"), rows = [];
    box.id = "ck-list"; box.className = "ck-list tn-scroll";
    box.setAttribute("role", "listbox"); box.setAttribute("data-notranslate", "");      // what stands in it was translated in the list itself, and a scene of OBS keeps its name
    const add = function (option) {
      const node = document.createElement("div");
      node.id = "ck-option-" + rows.length; node.className = "ck-option"; node.textContent = option.textContent;
      node.setAttribute("role", "option"); node.setAttribute("aria-selected", String(option.value === select.value));
      box.append(node);
      if (option.disabled) { node.classList.add("off"); node.setAttribute("aria-disabled", "true"); return; }
      const at = rows.push({ option: option, node: node }) - 1;
      node.addEventListener("mousemove", function () { point(at, true); });
      node.addEventListener("click", function () { choose(at); });
    };
    Array.from(select.children).forEach(function (one) {
      if (one.tagName !== "OPTGROUP") { add(one); return; }
      const head = document.createElement("div");
      head.className = "ck-group"; head.textContent = one.getAttribute("label");
      box.append(head);
      Array.from(one.children).forEach(add);
    });
    box.addEventListener("mousedown", function (event) { event.preventDefault(); });      // the list in the page keeps the keyboard
    document.body.append(box);
    list = { select: select, box: box, rows: rows, at: -1 };
    select.setAttribute("aria-expanded", "true"); select.setAttribute("aria-controls", box.id);
    const at = select.getBoundingClientRect(), below = window.innerHeight - at.bottom - 12, above = at.top - 12, up = below < 200 && above > below, width = Math.max(180, at.width);
    Object.assign(box.style, { width: width + "px", left: Math.max(8, Math.min(at.left, window.innerWidth - width - 8)) + "px", maxHeight: Math.min(340, up ? above : below) + "px" }, up ? { bottom: window.innerHeight - at.top + 4 + "px" } : { top: at.bottom + 4 + "px" });
    point(Math.max(0, rows.findIndex(function (row) { return row.option.value === select.value; })));
  }
  function rollUp() {
    if (!list) return;
    const select = list.select;
    list.box.remove();
    list = null;
    ["aria-expanded", "aria-controls", "aria-activedescendant"].forEach(function (name) { select.removeAttribute(name); });
  }
  function point(at, seen) {                       // seen: the mouse is on it, so nothing has to move
    if (!list || !list.rows.length || at === list.at) return;
    list.at = Math.min(list.rows.length - 1, Math.max(0, at));
    list.rows.forEach(function (row, index) { row.node.classList.toggle("at", index === list.at); });
    const node = list.rows[list.at].node;
    list.select.setAttribute("aria-activedescendant", node.id);
    if (!seen) node.scrollIntoView({ block: "nearest" });
  }
  function choose(at) {
    const select = list.select, row = list.rows[at], other = row && row.option.value !== select.value;
    rollUp();
    if (!other) return;
    select.value = row.option.value;
    ["input", "change"].forEach(function (what) { select.dispatchEvent(new Event(what, { bubbles: true })); });
  }
  document.addEventListener("mousedown", function (event) {
    if (!open) return;
    const select = event.target.closest("select"), was = list && list.select;
    if (list && !list.box.contains(event.target)) rollUp();
    if (!select) return;
    event.preventDefault();
    if (!event.button && !select.disabled && select !== was) unroll(select);
  }, true);
  document.addEventListener("keydown", function (event) {
    if (!open || !list && !event.target.matches("select")) return;
    const key = event.key, sum = event.altKey && ["ArrowDown", "ArrowUp"].includes(key), opens = sum || ["Enter", " ", "F4"].includes(key);
    if (!list) {                                   // the arrows and the letters change it without a list, as everywhere
      if (opens && !event.target.disabled && !event.ctrlKey && !event.metaKey) { event.preventDefault(); if (!event.repeat) unroll(event.target); }
      return;
    }
    if (event.ctrlKey || event.metaKey || key.length > 1 && !/^(Tab|Enter|Escape|F4|Home|End|(Arrow|Page)(Up|Down))$/.test(key)) return;      // F8 and F9 mean what they always mean
    if (/^Tab$/.test(key)) { rollUp(); return; }
    event.preventDefault();
    event.stopImmediatePropagation();              // Escape closes the list and not the dialog under it
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8, Home: -1e4, End: 1e4 }[key];
    if (key === "Escape" || sum || key === "F4") rollUp();
    else if (key === "Enter" || key === " ") { if (!event.repeat) choose(list.at); }
    else if (step) point(list.at + step);
    else if (key.length === 1) {
      const count = list.rows.length, first = key.toLocaleLowerCase();
      for (let more = 1; more <= count; more++) if (list.rows[(list.at + more) % count].option.textContent.trim().toLocaleLowerCase().startsWith(first)) { point((list.at + more) % count); break; }
    }
  }, true);
  document.addEventListener("scroll", function (event) { if (list && event.target.contains(list.select)) rollUp(); }, true);      // only what takes the field along: the chat scrolls itself with every message
  window.addEventListener("resize", function () { rollUp(); hint(null); sounds(false); look(); });

  // ── The card "Game and stream" ───────────────────────────────────────────
  const MINUTES = 5;
  $("#ck-longer").textContent = TN.t("Timer +{0} min", [MINUTES]);
  const noises = $("#ck-sounds");
  /** The list lies over the Activity list, and ends above the player: that one stays in reach. */
  function sounds(on) {
    noises.classList.toggle("hidden", !on);
    $("#ck-sound").setAttribute("aria-expanded", String(on));
    if (!on) return;
    const player = $("#music").getBoundingClientRect(), end = player.height ? player.top : page.getBoundingClientRect().bottom;
    noises.style.setProperty("--room", Math.max(120, Math.round(end - $("#ck-quick").getBoundingClientRect().bottom - 14)) + "px");
  }
  document.addEventListener("mousedown", function (event) { if (open && !event.target.closest("#ck-sounds, #ck-sound")) sounds(false); });
  document.addEventListener("keydown", function (event) {      // from wherever the keyboard is by now; a dialog and an open list have their own Escape
    if (!open || event.key !== "Escape" || noises.classList.contains("hidden") || $(".tn-modal:not(.hidden)")) return;
    event.stopPropagation();
    if (noises.contains(document.activeElement)) $("#ck-sound").focus({ preventScroll: true });
    sounds(false);
  }, true);
  TN.on("cockpit.levels", function () { return close("levels"); });
  TN.on("cockpit.spin", function () { return post("/api/wheel/spin"); });
  TN.on("cockpit.longer", async function () { if (!(await post("/api/timer/add", { seconds: MINUTES * 60 })).timer.added) TN.toast("The timer is at its limit, so nothing was added.", "info"); });
  TN.on("cockpit.sounds", async function (button) {
    if (button.getAttribute("aria-expanded") === "true") { sounds(false); return; }
    const all = (await api("/api/sounds")).sounds;
    setHTML("#ck-sounds", all.length ? html`${all.map(function (one) { return html`<button type="button" data-action="cockpit.sound" data-file="${one.filename}" data-notranslate>${one.filename.replace(/\.\w+$/, "")}</button>`; })}` : html`<p>No sounds yet</p>`);
    sounds(true);
  });
  TN.on("cockpit.sound", function (button) { return post("/api/sounds/play", { filename: button.dataset.file }); });

  // ── When to look ─────────────────────────────────────────────────────────
  const load = function () { ask("", null, { quiet: true }).catch(function () { /* an app that is only starting says so itself */ }); };
  TN.socket.on("cockpit", function (told) { news++; state = told; paint(); });
  document.addEventListener("tn:tab", function (event) { tab = event.detail.id; if (open) paint(); });
  document.addEventListener("tn:back", load);      // the app was away, or is another one now
  document.addEventListener("tn:dialog", look);    // at once: the picture must not lie over a question
  document.addEventListener("visibilitychange", look);
  load();
})();
