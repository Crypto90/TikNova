/* Overlays tab: a gallery built from the server's overlay list (tiknova/pages.py). */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, overlayUrl, linkUrl } = TN;
  let overlays = [];
  let observer = null;

  function field(overlay, option) {
    const id = "ov-" + overlay.id + "-" + option.key, value = option.key in overlay.chosen ? overlay.chosen[option.key] : option.default;
    if (option.type === "checkbox") {
      return html`<label class="tn-switch"><input type="checkbox" id="${id}" name="${option.key}" data-change="overlays.changed" ${value ? raw("checked") : ""}><span></span> ${option.label}</label>`;
    }
    if (option.type === "gift") {                                // no gift: it counts all of them
      return html`<div><span class="tn-label">${option.label}</span><input type="hidden" id="${id}" name="${option.key}" value="${value}" data-gift-field data-change="overlays.changed" aria-label="${option.label}" placeholder="All gifts"><button type="button" class="gp-gift" data-action="gifts.choose"></button></div>`;
    }
    const input = option.type === "select"
      ? html`<select class="tn-input" id="${id}" name="${option.key}" data-change="overlays.changed">${option.choices.map(function (c) {
          return html`<option value="${c[0]}" ${c[0] === value ? raw("selected") : ""}>${c[1]}</option>`; })}</select>`
      : html`<input class="tn-input" id="${id}" name="${option.key}" data-input="overlays.changed" type="${option.type === "number" ? "number" : "text"}"
          value="${value}" ${option.type === "number" ? raw('min="' + option.min + '" max="' + option.max + '"') : ""}>`;
    return html`<div><label class="tn-label" for="${id}">${option.label}</label>${input}</div>`;
  }
  function card(overlay) {
    const switches = overlay.options.filter(function (o) { return o.type === "checkbox"; });
    const inputs = overlay.options.filter(function (o) { return o.type !== "checkbox"; });
    return html`<div class="tn-card flex flex-col gap-4" data-overlay="${overlay.id}">
      <div class="flex items-start justify-between gap-3">
        <div><h4 class="tn-card-title">${TN.gameName(overlay.name)} <span class="tn-badge hidden" data-live>in OBS</span></h4><p class="tn-hint">${overlay.description}</p></div>
        <span class="tn-badge shrink-0" title="Recommended size of the browser source">${overlay.width} × ${overlay.height}</span>
      </div>
      ${overlay.id === "alerts" ? html`<div class="hidden flex flex-wrap items-center gap-3 text-sm text-amber-300" id="overlays-no-alerts"><span class="flex-1 min-w-[220px]"><i class="fa-solid fa-triangle-exclamation"></i> There is no alert rule yet. The Test buttons work, but nothing will appear on your real stream.</span>
        <button type="button" class="tn-btn-primary tn-btn-sm" data-action="overlays.starter"><i class="fa-solid fa-wand-magic-sparkles"></i> Create a starter pack</button></div>` : ""}
      <div class="rounded-lg overflow-hidden border border-gray-800 bg-black" style="height: 230px" data-preview></div>
      ${inputs.length ? html`<div class="grid sm:grid-cols-2 gap-3">${inputs.map(function (o) { return field(overlay, o); })}</div>` : ""}
      ${switches.length ? html`<div class="flex flex-wrap gap-x-5 gap-y-2">${switches.map(function (o) { return field(overlay, o); })}</div>` : ""}
      <div class="mt-auto"><div class="tn-url"><input data-url data-change="overlays.paste" aria-label="Link for OBS" title="Paste the link of a source you already have in OBS, and the options above are set to it" autocomplete="off" spellcheck="false">
        <button type="button" class="tn-btn-primary" data-action="overlays.copy"><i class="fa-solid fa-copy"></i> Copy link</button></div>
        <div class="flex items-center justify-between gap-3 mt-1.5 hidden" data-changed><p class="tn-hint !text-xs">After a change here, put the new link into your source in OBS.</p>
          <button type="button" class="text-xs font-bold text-gray-400 hover:text-white shrink-0" data-action="overlays.defaults"><i class="fa-solid fa-rotate-left"></i> Back to the defaults</button></div></div>
      ${overlay.tests.length ? html`<div class="flex flex-wrap items-center gap-2"><span class="tn-label mb-0 mr-1">Test</span>${overlay.tests.map(function (t, index) {
        return html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="overlays.test" data-index="${index}">${t.label}</button>`; })}</div>` : ""}
    </div>`;
  }
  function settings(cardNode) {
    const overlay = overlays.find(function (o) { return o.id === cardNode.dataset.overlay; });
    const values = TN.form.read(cardNode);
    const params = {};
    overlay.options.forEach(function (option) {
      const value = values[option.key];
      // Leave out whatever equals the default, so links stay short.
      if (value !== option.default && !(option.type === "number" && value === null)) params[option.key] = value;
    });
    return { overlay: overlay, params: params };
  }
  function refresh(cardNode, reloadPreview) {
    const current = settings(cardNode);
    $("[data-url]", cardNode).value = linkUrl(current.overlay.path, current.params);
    $("[data-changed]", cardNode).classList.toggle("hidden", !Object.keys(current.params).length);
    const frame = $("iframe", cardNode);
    if (frame && reloadPreview) frame.src = overlayUrl(current.overlay.path, Object.assign({ preview: 1 }, current.params));
  }
  function mount(cardNode) {
    const box = $("[data-preview]", cardNode);
    if ($("iframe", box)) return;
    const current = settings(cardNode);
    const frame = document.createElement("iframe");
    frame.title = TN.t("{0} preview", [current.overlay.name]);
    frame.className = "w-full h-full border-0";
    frame.src = overlayUrl(current.overlay.path, Object.assign({ preview: 1 }, current.params));
    box.appendChild(frame);
  }
  function paintLive(counts) {
    let total = 0;
    $$("[data-overlay]").forEach(function (cardNode) {
      const id = cardNode.dataset.overlay;
      const badge = $("[data-live]", cardNode);
      // The Alerts overlay for screen 2 to 8 has a name of its own ("alerts-2"). The same screen twice is worth a word.
      const pages = Object.keys(counts).filter(function (role) { return role === id || role.indexOf(id + "-") === 0; }).map(function (role) { return counts[role]; });
      const live = pages.length > 0, most = Math.max.apply(null, pages.concat(0));
      if (live) total += 1;
      badge.classList.toggle("hidden", !live);
      if (!live) return;
      badge.className = "tn-badge bg-emerald-500/20 text-emerald-300";                 // more than once is nothing wrong: one in each scene
      badge.textContent = most > 1 ? TN.t("{0} times in OBS", [most]) : TN.t("in OBS");
      badge.title = most > 1 && id === "alerts" ? TN.t("The same overlay is open more than once. Its sounds and speech play in one of them only.") : "";
    });
    $("#overlays-live").textContent = total ? TN.count(total, "{0} overlay open in OBS", "{0} overlays open in OBS") : "No overlay is open in OBS yet";
  }

  // ── Links for OBS or for TikTok LIVE Studio ────────────────────────────
  let asked = 0;                                                 // looking up a name can take a while: an answer that was overtaken by a click no longer counts
  async function lookUp(request) {
    const mine = ++asked, told = await request;
    if (mine !== asked) return;
    TN.linksFor(told.studio);
    $("#links-ready").classList.toggle("hidden", !told.studio || !told.ready);
    $("#links-missing").classList.toggle("hidden", !told.studio || told.ready);
  }
  TN.on("overlays.links", async function (button) {
    const before = Boolean(document.documentElement.dataset.links), studio = button.dataset.studio === "1";
    TN.linksFor(studio);
    if (!studio) $$("#links-ready, #links-missing").forEach(function (line) { line.classList.add("hidden"); });
    try { await lookUp(post("/api/overlays/links", { studio: studio })); } catch (error) { TN.linksFor(before); throw error; }
  });

  // ── Social media list ──────────────────────────────────────────────────
  const PLACES = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", twitch: "Twitch", discord: "Discord", x: "X", facebook: "Facebook",
    snapchat: "Snapchat", kick: "Kick", telegram: "Telegram", whatsapp: "WhatsApp", website: "Website" };
  function socialRow(item) {
    return html`<div class="grid grid-cols-[150px_1fr_32px] gap-2 items-center" data-social>
      <select class="tn-input" name="platform" data-change="overlays.saveSocials" aria-label="Platform">${Object.keys(PLACES).map(function (key) {
        return html`<option value="${key}" ${key === item.platform ? raw("selected") : ""}>${PLACES[key]}</option>`; })}</select>
      <input class="tn-input" name="handle" value="${item.handle}" maxlength="60" placeholder="@yourname or a short link" data-change="overlays.saveSocials" aria-label="Name or link">
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="overlays.dropSocial" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>`;
  }
  function saveSocials() {
    const items = $$("#socials-list [data-social]").map(function (row) { return TN.form.read(row); }).filter(function (item) { return item.handle.trim(); });
    return post("/api/widgets/socials", { items: items, seconds: Number($("#socials-seconds").value) || 6 });
  }
  /** The Test buttons go past the rules, so without a rule every test looks right and the real stream stays empty. */
  async function paintRules() {
    const rules = (await api("/api/actions")).rules;
    $("#overlays-no-alerts").classList.toggle("hidden", rules.some(function (rule) { return rule.enabled && (rule.action_type === "overlay" || rule.action_type === "group"); }));
  }
  async function loadExtras() {
    const [socials, docks] = await Promise.all([api("/api/widgets/socials"), api("/api/docks")]);
    setHTML("#socials-list", socials.socials.items.length ? html`${socials.socials.items.map(socialRow)}` : html`<p class="tn-hint" data-none>No channels yet.</p>`);
    $("#socials-seconds").value = socials.socials.seconds;
    setHTML("#docks-list", html`${docks.docks.map(function (dock) {
      return html`<div><div class="flex items-baseline gap-2 mb-1"><span class="font-bold text-white text-sm">${dock.name}</span><span class="tn-hint !text-xs">${dock.description}</span></div>
        <div class="tn-url"><input readonly value="${overlayUrl(dock.path)}" aria-label="${TN.t("Link of the {0} dock", [dock.name])}">
          <button type="button" class="tn-btn-primary" data-action="overlays.copyDock"><i class="fa-solid fa-copy"></i></button></div></div>`; })}`);
  }

  /** The stored options again: a loaded profile, or the app in another window, may have changed them since the last visit. */
  async function look() {
    overlays = (await api("/api/overlays")).overlays;
    overlays.forEach(function (overlay) {
      const cardNode = $('[data-overlay="' + overlay.id + '"]'), values = {};
      overlay.options.forEach(function (option) { values[option.key] = option.key in overlay.chosen ? overlay.chosen[option.key] : option.default; });
      TN.form.fill(cardNode, values);
      refresh(cardNode, false);
    });
  }
  let only = "";                                                 // the group that is shown, all if empty
  /** Only the cards of the chosen group that have every word that was typed. */
  function search() {
    const words = $("#overlays-search").value.toLowerCase().split(/\s+/).filter(Boolean);
    let found = 0;
    $$("#overlay-gallery [data-group]").forEach(function (part) {
      let here = 0;
      $$("[data-overlay]", part).forEach(function (cardNode) {
        const overlay = overlays.find(function (o) { return o.id === cardNode.dataset.overlay; }), text = [overlay.name, overlay.description, overlay.group].join(" ").toLowerCase();
        const fits = (!only || part.dataset.group === only) && words.every(function (word) { return text.includes(word); });
        cardNode.classList.toggle("hidden", !fits);
        here += fits ? 1 : 0;
      });
      part.classList.toggle("hidden", !here);
      found += here;
    });
    $("#overlays-none").classList.toggle("hidden", found > 0);
    $$("#overlays-groups button").forEach(function (button) { const on = button.dataset.only === only; button.classList.toggle("active", on); button.setAttribute("aria-pressed", String(on)); });
  }
  TN.on("overlays.search", search);
  /** From another tab straight to the card of one overlay. */
  TN.on("overlays.open", function (button) { wanted = button.dataset.id; TN.show("overlays"); });
  let wanted = "";
  function jump() {
    const cardNode = wanted && $('#overlay-gallery [data-overlay="' + wanted + '"]');
    wanted = "";
    if (!cardNode) return;
    only = "";
    $("#overlays-search").value = "";
    search();
    cardNode.scrollIntoView({ block: "start" });
  }
  TN.on("overlays.group", function (button) { only = button.dataset.only; search(); });
  let gallery = null, seen = false;                             // the cards; the first visit of the tab has to wait for them
  TN.tab("overlays", {
    async build() {
      overlays = (await api("/api/overlays")).overlays;
      const groups = [];
      overlays.forEach(function (o) { if (!groups.includes(o.group)) groups.push(o.group); });
      setHTML("#overlay-gallery", html`${groups.map(function (group) {
        return html`<div data-group="${group}"><h4 class="text-sm font-bold uppercase tracking-widest text-gray-400 mb-3">${group}</h4>
          <div class="grid lg:grid-cols-2 gap-5">${overlays.filter(function (o) { return o.group === group; }).map(card)}</div></div>`; })}`);
      setHTML("#overlays-groups", html`<button type="button" class="mu-tab" data-action="overlays.group" data-only="">All</button>${groups.map(function (group) {
        return html`<button type="button" class="mu-tab" data-action="overlays.group" data-only="${group}">${group}</button>`; })}`);
      search();
      $$("#overlay-gallery [data-gift-field]").forEach(TN.gifts.tile);
      $$("[data-overlay]").forEach(function (cardNode) { refresh(cardNode, false); });
      // At once, not only when the field is left. The pasted text is in the field a moment after the event.
      $("#overlay-gallery").addEventListener("paste", function (event) { if (event.target.matches("[data-url]")) setTimeout(paste, 0, event.target); });
      TN.socket.on("clients_changed", paintLive);
    },
    async show() {
      gallery = gallery || this.build();
      try { await gallery; } catch (error) { gallery = null; throw error; }      // the next visit tries again
      if (seen) await look();
      seen = true;
      if ($("#section-overlays").classList.contains("hidden")) return;      // another tab was opened meanwhile
      if (observer) observer.disconnect();
      // Previews load only while they are on screen, and are dropped when leaving the tab.
      observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { if (entry.isIntersecting) mount(entry.target); });
      }, { root: $("#main-content"), rootMargin: "200px" });
      $$("[data-overlay]").forEach(function (cardNode) { observer.observe(cardNode); });
      paintLive((await api("/api/status", { quiet: true })).clients || {});
      await Promise.all([loadExtras().finally(jump), paintRules(), lookUp(api("/api/overlays/links"))]);
    },
    hide() {
      if (observer) observer.disconnect();
      $$("#overlay-gallery iframe").forEach(function (frame) { frame.remove(); });
    },
  });

  const waiting = new Map();                                    // card -> timer: two cards may be changed right after each other
  function changed(cardNode) {
    refresh(cardNode, false);
    clearTimeout(waiting.get(cardNode));
    waiting.set(cardNode, setTimeout(function () {
      refresh(cardNode, true);
      const current = settings(cardNode);
      post("/api/overlays/" + current.overlay.id + "/options", { options: current.params })
        .then(function () { $$("[data-input]", cardNode).forEach(function (field) { TN.typing(field, false); }); }).catch(function () {});
    }, 400));
  }
  TN.on("overlays.changed", function (element) { if (element.dataset.input) TN.typing(element, true); changed(element.closest("[data-overlay]")); });
  TN.on("overlays.defaults", function (button) {
    const cardNode = button.closest("[data-overlay]"), values = {};
    settings(cardNode).overlay.options.forEach(function (option) { values[option.key] = option.default; });
    TN.form.fill(cardNode, values);
    changed(cardNode);
  });
  /** What an overlay makes of a value in its link (TN.param, TN.num and TN.flag in overlay.js). */
  function fromLink(option, value) {
    if (option.type === "checkbox") return value === null ? option.default : ["1", "true", "on"].includes(value);
    if (option.type === "number") {
      const number = parseInt(value, 10);
      return Number.isNaN(number) ? option.default : Math.min(option.max, Math.max(option.min, number));
    }
    return value && (option.type !== "select" || option.choices.some(function (choice) { return choice[0] === value; })) ? value : option.default;
  }
  /** A link pasted into the field sets the options it carries, so nobody has to remember what runs in OBS. */
  function paste(input) {
    const cardNode = input.closest("[data-overlay]"), overlay = settings(cardNode).overlay, values = {};
    let link = null;
    try { link = new URL(input.value.trim()); } catch (error) { /* not a link: the field shows its own again */ }
    if (link && link.pathname !== overlay.path) TN.toast(TN.t("This is not a link of the overlay {0}.", [overlay.name]), "error");
    else if (link) {
      overlay.options.forEach(function (option) {
        values[option.key] = fromLink(option, link.searchParams.get(option.key));
      });
      TN.form.fill(cardNode, values);
      changed(cardNode);
      return;
    }
    refresh(cardNode, false);
  }
  TN.on("overlays.paste", paste);
  TN.on("overlays.copy", function (button) { return TN.copy($("[data-url]", button.closest("[data-overlay]")).value); });
  TN.on("overlays.copyDock", function (button) { return TN.copy($("input", button.closest(".tn-url")).value); });
  TN.on("overlays.starter", async function () { await TN.starterRules(); await paintRules(); });
  TN.on("overlays.saveSocials", saveSocials);
  TN.on("overlays.addSocial", function () {
    const none = $("#socials-list [data-none]");
    if (none) none.remove();
    if ($$("#socials-list [data-social]").length >= 20) { TN.toast("There can be up to 20 channels.", "error"); return; }
    $("#socials-list").insertAdjacentHTML("beforeend", socialRow({ platform: "instagram", handle: "" }).value);
    $("#socials-list [data-social]:last-child input").focus();
  });
  TN.on("overlays.dropSocial", function (button) { button.closest("[data-social]").remove(); return saveSocials(); });
  // Tests that throw away something of the running stream ask first, as the Games and the Arcade tab do, here only while there
  // is something to lose.
  const RESET = { title: "Reset this game?", message: "Its score goes back to zero.", confirmText: "Reset" };
  const LOSES = {
    "/api/games/wingoal/reset": { ask: RESET, async anything() { return (await api("/api/games/wingoal")).state.wins > 0; } },
    "/api/games/penalty/reset": { ask: RESET, async anything() { return (await api("/api/games/penalty")).state.ranking.length > 0; } },
    "/api/overlays/coinjar/empty": { ask: { title: "Empty the jar?", message: "The jar on your stream counts from zero again. The numbers of the stream stay as they are.", confirmText: "Empty" },
      async anything() { return (await api("/api/overlays/coinjar")).coins > 0; } },
  };
  TN.on("overlays.test", async function (button) {
    const cardNode = button.closest("[data-overlay]");
    mount(cardNode);
    const test = settings(cardNode).overlay.tests[Number(button.dataset.index)], loss = LOSES[test.post];
    const question = loss ? await loss.anything() && loss.ask : test.post && await TN.arcadeQuestion(test.post);
    if (question && !(await TN.confirm(question))) return;
    if (test.simulate) await post("/api/simulate", test.simulate); else await post(test.post, test.payload);
  });
})();
