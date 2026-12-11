/* Gift Catalogue tab: every gift the app has seen, and the suggestions for the gift name fields. */
"use strict";
(function () {
  const { $, html, setHTML, api, fmt } = TN;
  let gifts = [];

  /** The gift name fields everywhere suggest the built-in names plus every gift seen so far. */
  function suggest() {
    const list = $("#gift-names");
    const known = new Set(Array.from(list.options).map(function (option) { return option.value.toLowerCase(); }));
    gifts.forEach(function (gift) {
      if (known.has(gift.name.toLowerCase())) return;
      const option = document.createElement("option");
      option.value = gift.name;
      list.appendChild(option);
    });
  }
  function paint() {
    const term = $("#gifts-search").value.trim().toLowerCase(), sort = $("#gifts-sort").value;
    const list = gifts.filter(function (gift) { return !term || gift.name.toLowerCase().includes(term); });
    list.sort(function (a, b) { return sort === "name" ? a.name.localeCompare(b.name) : sort === "coins_desc" ? b.coins - a.coins : a.coins - b.coins; });
    setHTML("#gifts-grid", html`${list.map(function (gift) {
      return html`<div class="tn-card !p-3 flex flex-col items-center text-center gap-2">
        <div class="w-16 h-16 flex items-center justify-center">${gift.image_url ? html`<img src="${gift.image_url}" alt="" class="max-w-full max-h-full object-contain" loading="lazy">` : TN.raw(window.ART.svg("giftbox", 52))}</div>
        <div class="font-bold text-white text-sm truncate w-full" title="${gift.name}">${gift.name}</div>
        <div class="text-amber-300 text-xs font-bold tabular-nums">${fmt.num(gift.coins)} ${gift.coins === 1 ? "coin" : "coins"}</div>
        <button type="button" class="tn-btn-ghost tn-btn-sm w-full" data-action="actions.createFor" data-gift="${gift.name}"><i class="fa-solid fa-bolt text-yellow-400"></i> Make a rule</button></div>`; })}`);
    $("#gifts-empty").classList.toggle("hidden", list.length > 0);
    $("#gifts-empty-title").textContent = gifts.length ? "No gift matches your search" : "No gifts yet";
  }
  async function load() { gifts = (await api("/api/gifts", { quiet: true })).gifts; suggest(); }
  TN.tab("gifts", { async show() { await load(); paint(); } });
  TN.on("gifts.filter", TN.debounce(paint, 150));
  load().catch(function () {});
  TN.socket.on("gift_stats", TN.debounce(function () { load().then(function () { if (!$("#section-gifts").classList.contains("hidden")) paint(); }).catch(function () {}); }, 3000));
})();
