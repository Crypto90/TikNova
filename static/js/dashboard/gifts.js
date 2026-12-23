/* Gift Catalogue tab: every gift the app has seen, and the suggestions for the gift name fields. */
"use strict";
(function () {
  const { $, html, setHTML, api, fmt } = TN;
  let gifts = [], known = null;

  /** The gift name fields everywhere suggest the built-in names plus every gift seen so far. */
  function suggest() {
    const list = $("#gift-names");
    known = known || new Set(Array.from(list.options).map(function (option) { return option.value.toLowerCase(); }));
    gifts.forEach(function (gift) {
      if (known.has(gift.name.toLowerCase())) return;
      known.add(gift.name.toLowerCase());
      const option = document.createElement("option");
      option.value = gift.name;
      list.appendChild(option);
    });
  }
  /** A gift nobody has seen is mostly a gift that is spelled differently: say so, or the rule never runs and nobody knows why. */
  function check(input) {
    const name = input.value.trim().toLowerCase(), box = input.parentElement, look = getComputedStyle(box).display;
    const last = look.includes("flex") ? box : look.includes("grid") ? box.lastElementChild : input;      // the hint stands under the whole row
    const old = [last, last.nextElementSibling].find(function (node) { return node && node.matches("[data-gift-hint]"); });
    if (!name || !known || known.has(name)) { if (old) old.remove(); return; }
    if (old) return;
    const hint = document.createElement("p");
    hint.className = "tn-hint !text-amber-300 mt-1";
    hint.dataset.giftHint = "1";
    hint.textContent = TN.t("TikNova has not seen this gift yet. Check the spelling.");
    if (look.includes("grid")) hint.style.gridColumn = "1 / -1";
    last.after(hint);
  }
  document.addEventListener("change", function (event) { if (event.target.matches('input[list="gift-names"]:not(#sim-gift)')) check(event.target); });
  function paint() {
    const term = $("#gifts-search").value.trim().toLowerCase(), sort = $("#gifts-sort").value;
    const list = gifts.filter(function (gift) { return !term || gift.name.toLowerCase().includes(term); });
    list.sort(function (a, b) { return sort === "name" ? a.name.localeCompare(b.name) : sort === "coins_desc" ? b.coins - a.coins : a.coins - b.coins; });
    setHTML("#gifts-grid", html`${list.map(function (gift) {
      return html`<div class="tn-card !p-3 flex flex-col items-center text-center gap-2">
        <div class="w-16 h-16 flex items-center justify-center">${gift.image_url ? html`<img src="${gift.image_url}" alt="" class="max-w-full max-h-full object-contain" loading="lazy">` : TN.raw(window.ART.svg("giftbox", 52))}</div>
        <div class="font-bold text-white text-sm truncate w-full" title="${gift.name}">${gift.name}</div>
        <div class="text-amber-300 text-xs font-bold tabular-nums">${TN.count(gift.coins, "{0} coin", "{0} coins")}</div>
        <button type="button" class="tn-btn-ghost tn-btn-sm w-full" data-action="actions.createFor" data-gift="${gift.name}"><i class="fa-solid fa-bolt text-yellow-400"></i> Make a rule</button></div>`; })}`);
    $("#gifts-empty").classList.toggle("hidden", list.length > 0);
    $("#gifts-empty-title").textContent = gifts.length ? "No gift matches your search" : "No gifts yet";
  }
  async function load() { gifts = (await api("/api/gifts", { quiet: true })).gifts; suggest(); }
  TN.tab("gifts", { async show() { await load(); paint(); } });
  TN.gifts = { check: check };
  TN.on("gifts.filter", TN.debounce(paint, 150));
  load().catch(function () {});
  const again = TN.debounce(function () { load().then(function () { if (!$("#section-gifts").classList.contains("hidden")) paint(); }).catch(function () {}); }, 3000);
  TN.socket.on("gift_stats", again);
  TN.socket.on("gift_catalog", again);                         // TikTok's own list was read
})();
