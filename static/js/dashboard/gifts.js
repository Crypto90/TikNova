/* Gift Catalogue tab: every gift the app has seen. And the picker, in which a gift is chosen by its picture wherever the app wants to know one,
   so nobody has to type a name: TN.gifts.pick({ … }), or a field that opens it by itself (data-gift-field, below). What a gift costs and how it
   looks is asked here, too. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, fmt } = TN;
  let gifts = [];
  let table = [], by = null, seen = new Set();                  // a few well-known gifts with their prices, for the time before TikTok's list was read; all of them by name; those of this stream
  const told = [];                                              // who wants to know when a picture or a price has changed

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
  async function load() {
    const answer = await api("/api/gifts", { quiet: true }), before = JSON.stringify([gifts, table]);
    gifts = answer.gifts || []; table = answer.known || []; by = null;
    if (JSON.stringify([gifts, table]) !== before) told.forEach(function (run) { run(); });
  }

  // ── What is known of a gift ──
  const key = function (name) { return GIFT_SETS.key(name); };
  /** Every gift by its name. The catalogue counts, the table only where it knows more. */
  function all() {
    if (by) return by;
    by = new Map(table.map(function (gift) { return [key(gift.name), gift]; }));
    gifts.forEach(function (gift) { const old = by.get(key(gift.name)); by.set(key(gift.name), gift.coins || !old ? gift : Object.assign({}, gift, { coins: old.coins })); });
    return by;
  }
  /** The gift with this name, or with the one it has now: { name, coins, image_url }. One nobody knows has the name that was asked for and no price. */
  const find = function (name) { return all().get(key(name)) || { name: String(name || "").trim(), coins: 0, image_url: "" }; };
  /** What it costs, or null when nobody knows: that is not the same as nothing. */
  const price = function (name) { return find(name).coins || null; };
  const picture = function (gift) { return gift.image_url ? html`<img src="${gift.image_url}" alt="" loading="lazy" data-gift-face>` : TN.raw(ART.svg("giftbox", 40)); };
  const sign = function (every) { return "fa-solid " + (every ? "fa-gifts" : "fa-ban"); };
  /** What stands on a button that opens the picker (class "gp-gift"): the picture of the gift that is set, its name and its price, or `none` when
      there is none. With `every`, none is not "off": any gift will do. */
  function face(name, none, every) {
    const gift = find(name);
    if (!name) return html`<i class="${sign(every)}"></i><span><b>${none}</b></span><i class="fa-solid fa-chevron-down"></i>`;
    return html`${picture(gift)}<span><b data-notranslate>${gift.name}</b><em>${gift.coins ? TN.count(gift.coins, "{0} coin", "{0} coins") : TN.t("Price unknown")}</em></span><i class="fa-solid fa-chevron-down"></i>`;
  }
  // A picture that does not load (no connection, or TikTok took it away) becomes our own gift box
  document.addEventListener("error", function (event) {
    if (!event.target.dataset || event.target.dataset.giftFace === undefined) return;
    const box = document.createElement("div");
    box.innerHTML = ART.svg("giftbox", 40);
    event.target.replaceWith(box.firstElementChild);
  }, true);
  let askedAt = null;
  /** The streamer looks at gifts: TikTok's list is read if it is old, also without a LIVE (the server decides that), and the gifts of this stream come first in the picker from now on. */
  function look() {
    if (askedAt !== null && performance.now() - askedAt < 60000) return;
    askedAt = performance.now();
    api("/api/gifts/refresh", { method: "POST", body: {}, quiet: true }).catch(function () { /* the prices the app brings along are good enough */ });
    api("/api/stats/gifts", { quiet: true }).then(function (stream) { seen = new Set((stream.by_gift || []).map(function (row) { return key(row.gift); })); }).catch(function () { /* then they stand among the others */ });
  }

  // ── The picker (#gift-modal) ──
  const PAGE = 60;                                              // so many tiles at once: TikTok's list has about a thousand
  let open = null;                                              // what it was opened for, while it is open
  /** About what a gift should cost here, 0 if that does not matter. */
  const near = function (ask) { return ask.near === undefined ? 0 : price(ask.value) || ask.near || 1; };
  /** Lets the streamer choose a gift. Resolves to its name, to "" for no gift, and to null when the window was closed without a choice.
      { value: the gift that is set, title, hint, art: a drawing of ours, used: [{ gift, name, art }] what other gifts already do (they change places
        with the one that is set; without a drawing the tile gets two arrows), near: about what
        it should cost when none is set (whoever leaves it out sees the gifts people know first), none: what the button for no gift says; without it
        there is no such button, every: that button means any gift } */
  function pick(ask) {
    look();
    if (open) open.done(null);
    return new Promise(function (resolve) {
      open = Object.assign({ used: [] }, ask, { band: 0, find: "", many: PAGE, near: near(ask), done: function (name) { open = null; TN.modal.close("gift-modal"); resolve(name); } });
      $("#gift-title").textContent = ask.title;
      $("#gift-hint").textContent = ask.hint || "";
      setHTML("#gift-art", TN.raw(ask.art ? ART.svg(ask.art, 34) : ""));
      $("#gift-swaps").classList.toggle("hidden", !open.used.length);
      [$("#gift-none"), $("#gift-none").parentElement].forEach(function (part) { part.classList.toggle("hidden", !ask.none); });
      $("#gift-none-name").textContent = ask.none || "";
      $("#gift-none i").className = sign(ask.every);
      chips(); grid();
      $("#gift-find").value = "";
      $("#gift-modal").classList.remove("hidden");
      ($("#gift-grid .on") || $("#gift-grid .gp-tile") || $("#gift-find")).focus();      // not into the search: nobody has to type
    });
  }
  function chips() {
    setHTML("#gift-bands", html`${GIFT_SETS.BANDS.map(function (band, n) {
      const words = band.fit ? TN.t(open.near ? "Fitting" : "Well known") : band.to === Infinity ? TN.t("from {0}", [fmt.num(band.from)]) : TN.t("{0} to {1}", [fmt.num(band.from), fmt.num(band.to)]);
      return html`<button type="button" class="tn-chip" data-action="gifts.band" data-band="${n}" aria-pressed="${String(n === open.band && !open.find)}">${band.fit ? "" : TN.raw('<i class="fa-solid fa-coins text-amber-300"></i> ')}<span data-notranslate>${words}</span></button>`; })}`);
  }
  function grid() {
    const here = new Map(all()), chosen = key(open.value), word = open.find.trim().replace(/\s+/g, " ");
    open.used.map(function (one) { return one.gift; }).concat(open.value).forEach(function (name) { if (name && !here.has(key(name))) here.set(key(name), find(name)); });      // what is set can be seen, also when TikTok's list lacks it
    const list = GIFT_SETS.pick(Array.from(here.values()), { band: open.band, find: open.find, near: open.near, value: open.value, known: seen });
    setHTML("#gift-grid", html`${list.slice(0, open.many).map(function (gift) {
      const on = key(gift.name) === chosen, other = on ? null : open.used.find(function (one) { return key(one.gift) === key(gift.name); });
      return html`<button type="button" class="gp-tile ${on ? "on" : ""}" data-action="gifts.take" data-gift="${gift.name}" data-own-title aria-pressed="${String(on)}" title="${other ? TN.t("{0} changes places with {1}", [gift.name, other.name]) : gift.name}">${other ? html`<span class="gp-used">${TN.raw(other.art ? ART.svg(other.art, 16) : '<i class="fa-solid fa-right-left"></i>')}</span>` : ""}${picture(gift)}<b data-notranslate>${gift.name}</b><em data-notranslate>${gift.coins ? fmt.num(gift.coins) : "–"}</em></button>`; })}${
      list.length > open.many ? html`<button type="button" class="tn-btn-ghost gp-wide" data-action="gifts.more"><i class="fa-solid fa-angles-down"></i> <span data-notranslate>${TN.t("Show {0} more", [fmt.num(list.length - open.many)])}</span></button>` : ""}${
      word && !here.has(key(word)) ? html`<button type="button" class="tn-btn-ghost gp-wide" data-action="gifts.take" data-gift="${word}"><i class="fa-solid fa-gift"></i> <span data-notranslate>${TN.t("Use “{0}”", [word])}</span></button>` : ""}${
      !list.length && !word ? html`<p class="tn-empty gp-wide">TikNova knows no gift at this price.</p>` : ""}`);
  }
  /** TikTok's list came while the picker is open: the new gifts are there at once, and the streamer is still where they were. */
  function renew() {
    const box = $("#gift-grid"), at = box.scrollTop, active = document.activeElement, was = box.contains(active) ? active.dataset : null;
    open.near = near(Object.assign({}, open, { near: open.near || undefined }));
    grid();
    box.scrollTop = at;
    const again = was && ($$("button", box).find(function (button) { return button.dataset.gift === was.gift && button.dataset.action === was.action; }) || $("button", box));
    if (again) again.focus({ preventScroll: true });
  }
  TN.on("gifts.take", function (button, event) { if (event.detail < 2) open.done(button.dataset.gift); });      // after the button for more, a second click lands on a gift nobody aimed at
  TN.on("gifts.none", function () { open.done(""); });
  TN.on("gifts.band", function (chip) {
    Object.assign(open, { band: Number(chip.dataset.band), find: "", many: PAGE });
    $("#gift-find").value = "";
    chips(); grid();
    $("#gift-grid").scrollTop = 0;
    $('#gift-bands [aria-pressed="true"]').focus({ preventScroll: true });
  });
  TN.on("gifts.more", function () { const first = open.many; open.many += PAGE; grid(); $$("#gift-grid .gp-tile")[first].focus(); });
  TN.on("gifts.find", function (field) { open.find = field.value; open.many = PAGE; chips(); grid(); });
  TN.on("gifts.typed", function () {                            // Enter in the search takes the one that is left, or the one that is written out. A name nobody knows may be a slip of the hand: it needs its button
    const left = open.find.trim() ? $$("#gift-grid .gp-tile") : [], one = left.length === 1 ? left[0] : left.find(function (tile) { return key(tile.dataset.gift) === key(open.find); });
    if (one) open.done(one.dataset.gift);
  });
  // The arrow keys go from gift to gift, up and down by a row, and to what stands under them; with Tab alone it would be sixty steps to the end.
  $("#gift-grid").addEventListener("keydown", function (event) {
    const stops = $$("button", this), tiles = $$(".gp-tile", this), at = stops.indexOf(document.activeElement); if (at < 0 || !tiles.length) return;
    const row = tiles.filter(function (tile) { return tile.offsetTop === tiles[0].offsetTop; }).length, to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - row, ArrowDown: Math.min(at + row, stops.length - 1), Home: 0, End: tiles.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    if (stops[to]) stops[to].focus();
  });
  document.addEventListener("tn:dialog", function (event) { if (event.detail.id === "gift-modal" && !event.detail.open && open) open.done(null); });      // Escape, the cross or a click beside it

  // ── A gift as a setting: in a rule, the timer, the Gift Battle, the test events and the Gift Counter ──
  /* <input type="hidden" data-gift-field …> with a button (class "gp-gift", data-action "gifts.choose") right behind it. The field holds the name,
     so a form is read, filled and saved like any other, and it "changes" when a gift was chosen. Its aria-label says what the gift is for, its
     placeholder what no gift means there; without a placeholder a gift has to be chosen. Of the fields with the same data-gift-group each needs a
     gift of its own: whoever chooses that of another one changes places with it. */
  const said = function (field, name) { const text = field.getAttribute(name); return text ? TN.t(text) : ""; };
  /** The button shows what the field holds. TN.form.fill calls it; whoever writes into the field without that calls it, too. */
  function tile(field) {
    const gift = find(field.value), none = said(field, "placeholder"), button = field.nextElementSibling;
    setHTML(button, face(field.value, none || TN.t("No gift"), Boolean(none)));
    button.setAttribute("aria-label", said(field, "aria-label") + ": " + (field.value ? gift.name + (gift.coins ? ", " + TN.count(gift.coins, "{0} coin", "{0} coins") : "") : none || TN.t("No gift")));
  }
  const tiles = function () { $$("input[data-gift-field]").forEach(tile); };
  const rivals = function (field) { return field.dataset.giftGroup && field.value ? $$('[data-gift-group="' + field.dataset.giftGroup + '"]').filter(function (other) { return other !== field; }) : []; };
  /** Another gift for a field. Put back the same way (core.js, when the server refuses), both fields have what they had. */
  function put(field, name) {
    const rival = rivals(field).find(function (other) { return key(other.value) === key(name); });
    if (rival) { rival.value = field.value; tile(rival); }
    field.value = name;
    tile(field);
  }
  TN.on("gifts.choose", async function (button) {
    const field = button.previousElementSibling, none = said(field, "placeholder"), was = field.value;
    const name = await pick({ value: was, title: said(field, "aria-label"), none: none, every: true, used: rivals(field).map(function (other) { return { gift: other.value, name: find(was).name }; }) });
    if (name === null || name === was) return;
    put(field, name);
    field.dataset.giftWas = was;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  told.push(tiles, function () { if (open) renew(); });

  TN.tab("gifts", { async show() { await load(); paint(); } });
  TN.gifts = { pick: pick, tile: tile, put: put, face: face, find: find, price: price, picture: picture, look: look, onChange: function (run) { told.push(run); } };
  TN.on("gifts.filter", TN.debounce(paint, 150));
  tiles();
  load().catch(function () {});
  const again = TN.debounce(function () { load().then(function () { if (!$("#section-gifts").classList.contains("hidden")) paint(); }).catch(function () {}); }, 3000);
  TN.socket.on("gift_stats", again);
  TN.socket.on("gift_catalog", again);                         // TikTok's own list was read
})();
