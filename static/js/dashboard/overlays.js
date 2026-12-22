/* Overlays tab: a gallery built from the server's overlay list (tiknova/pages.py). */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, overlayUrl } = TN;
  let overlays = [];
  let observer = null;

  function field(overlay, option) {
    const id = "ov-" + overlay.id + "-" + option.key;
    if (option.type === "checkbox") {
      return html`<label class="tn-switch"><input type="checkbox" id="${id}" name="${option.key}" data-change="overlays.changed" ${option.default ? raw("checked") : ""}><span></span> ${option.label}</label>`;
    }
    const input = option.type === "select"
      ? html`<select class="tn-input" id="${id}" name="${option.key}" data-change="overlays.changed">${option.choices.map(function (c) {
          return html`<option value="${c[0]}" ${c[0] === option.default ? raw("selected") : ""}>${c[1]}</option>`; })}</select>`
      : html`<input class="tn-input" id="${id}" name="${option.key}" data-input="overlays.changed" type="${option.type === "number" ? "number" : "text"}"
          value="${option.default}" ${option.type === "number" ? raw('min="' + option.min + '" max="' + option.max + '"') : ""}>`;
    return html`<div><label class="tn-label" for="${id}">${option.label}</label>${input}</div>`;
  }
  function card(overlay) {
    const switches = overlay.options.filter(function (o) { return o.type === "checkbox"; });
    const inputs = overlay.options.filter(function (o) { return o.type !== "checkbox"; });
    return html`<div class="tn-card flex flex-col gap-4" data-overlay="${overlay.id}">
      <div class="flex items-start justify-between gap-3">
        <div><h4 class="tn-card-title">${overlay.name} <span class="tn-badge hidden" data-live>in OBS</span></h4><p class="tn-hint">${overlay.description}</p></div>
        <span class="tn-badge shrink-0" title="Recommended size of the browser source">${overlay.width} × ${overlay.height}</span>
      </div>
      ${overlay.id === "alerts" ? html`<div class="hidden flex flex-wrap items-center gap-3 text-sm text-amber-300" id="overlays-no-alerts"><span class="flex-1 min-w-[220px]"><i class="fa-solid fa-triangle-exclamation"></i> There is no alert rule yet. The Test buttons work, but nothing will appear on your real stream.</span>
        <button type="button" class="tn-btn-primary tn-btn-sm" data-action="overlays.starter"><i class="fa-solid fa-wand-magic-sparkles"></i> Create a starter pack</button></div>` : ""}
      <div class="rounded-lg overflow-hidden border border-gray-800 bg-black" style="height: 230px" data-preview></div>
      ${inputs.length ? html`<div class="grid sm:grid-cols-2 gap-3">${inputs.map(function (o) { return field(overlay, o); })}</div>` : ""}
      ${switches.length ? html`<div class="flex flex-wrap gap-x-5 gap-y-2">${switches.map(function (o) { return field(overlay, o); })}</div>` : ""}
      <div class="tn-url mt-auto"><input readonly data-url aria-label="Link for OBS">
        <button type="button" class="tn-btn-primary" data-action="overlays.copy"><i class="fa-solid fa-copy"></i> Copy link</button></div>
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
    $("[data-url]", cardNode).value = overlayUrl(current.overlay.path, current.params);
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
      const live = (counts[id] || 0) > 0;
      if (live) total += 1;
      $("[data-live]", cardNode).classList.toggle("hidden", !live);
      if (live) $("[data-live]", cardNode).className = "tn-badge bg-emerald-500/20 text-emerald-300";
    });
    $("#overlays-live").textContent = total ? TN.count(total, "{0} overlay open in OBS", "{0} overlays open in OBS") : "No overlay is open in OBS yet";
  }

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

  TN.tab("overlays", {
    async init() {
      overlays = (await api("/api/overlays")).overlays;
      const groups = [];
      overlays.forEach(function (o) { if (!groups.includes(o.group)) groups.push(o.group); });
      setHTML("#overlay-gallery", html`${groups.map(function (group) {
        return html`<div><h4 class="text-sm font-bold uppercase tracking-widest text-gray-500 mb-3">${group}</h4>
          <div class="grid lg:grid-cols-2 gap-5">${overlays.filter(function (o) { return o.group === group; }).map(card)}</div></div>`; })}`);
      $$("[data-overlay]").forEach(function (cardNode) { refresh(cardNode, false); });
      TN.socket.on("clients_changed", paintLive);
    },
    async show() {
      // Previews load only while they are on screen, and are dropped when leaving the tab.
      observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { if (entry.isIntersecting) mount(entry.target); });
      }, { root: $("#main-content"), rootMargin: "200px" });
      $$("[data-overlay]").forEach(function (cardNode) { observer.observe(cardNode); });
      paintLive((await api("/api/status", { quiet: true })).clients || {});
      await Promise.all([loadExtras(), paintRules()]);
    },
    hide() {
      if (observer) observer.disconnect();
      $$("#overlay-gallery iframe").forEach(function (frame) { frame.remove(); });
    },
  });

  const reload = TN.debounce(function (cardNode) { refresh(cardNode, true); }, 400);
  TN.on("overlays.changed", function (element) { const cardNode = element.closest("[data-overlay]"); refresh(cardNode, false); reload(cardNode); });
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
  TN.on("overlays.test", async function (button) {
    const cardNode = button.closest("[data-overlay]");
    mount(cardNode);
    const test = settings(cardNode).overlay.tests[Number(button.dataset.index)];
    if (test.simulate) await post("/api/simulate", test.simulate); else await post(test.post, test.payload);
  });
})();
