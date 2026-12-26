/* The menu. In a wide window it is the sidebar, which folds to a rail of icons. In a narrow one (below 768 px) it is out of
 * sight: a slim bar at the top says where one is and how TikTok is connected, and its button brings the whole menu over the page.
 * How it looks is decided by the width alone (input.css, under The menu); here is only what opens, closes and is remembered. */
"use strict";
(function () {
  const $ = TN.$, $$ = TN.$$;
  const menu = $("#menu"), shade = $("#menu-shade"), button = $("#menu-button"), foldButton = $("#menu-fold"), pill = $("#update-pill"), broad = window.matchMedia("(min-width: 768px)");
  let open = false, folded = false;

  // ── Over the page ───────────────────────────────────────────────────────
  const dialogOpen = function () { return Boolean($(".tn-modal:not(.hidden)")); };      // a dialog lies above the menu and has its own rules (core.js)
  const stops = function () { return $$("a[href],button", menu).filter(function (node) { return node.getClientRects().length > 0; }); };
  function enter() { ($(".tn-nav-btn.active", menu) || stops()[0]).focus(); }
  function slide(on) {
    open = on;
    [menu, shade].forEach(function (part) { part.classList.add("slides"); part.classList.toggle("open", on); });
    button.setAttribute("aria-expanded", String(on));
    [$("#topbar"), $("#main-content")].forEach(function (part) { part.inert = on; });      // a browser too old for this is helped by the two listeners below
    if (on) { menu.setAttribute("role", "dialog"); menu.setAttribute("aria-modal", "true"); enter(); }
    else { menu.removeAttribute("role"); menu.removeAttribute("aria-modal"); }
  }
  function close() { if (open) { slide(false); button.focus({ preventScroll: true }); } }
  TN.on("menu.toggle", function () { if (open) close(); else if (!broad.matches) slide(true); });
  TN.on("menu.close", close);
  broad.addEventListener("change", function () {
    if (broad.matches && open) slide(false);                 // wide again: the sidebar is there anyway, and the menu does not come back by itself
    [menu, shade].forEach(function (part) { part.classList.remove("slides"); });      // another width puts it in its place at once
  });
  document.addEventListener("focusin", function (event) { if (open && !dialogOpen() && !menu.contains(event.target)) enter(); });
  document.addEventListener("keydown", function (event) {
    if (!open || dialogOpen()) return;
    if (event.key === "Escape") { event.stopPropagation(); close(); return; }      // what lies under the menu stays as it is
    if (!/^Tab$/.test(event.key)) return;
    const all = stops(), at = all.indexOf(document.activeElement), end = event.shiftKey ? 0 : all.length - 1;
    if (at === -1 || at === end) { event.preventDefault(); all[event.shiftKey ? all.length - 1 : 0].focus(); }
  }, true);

  // ── The bar at the top ──────────────────────────────────────────────────
  document.addEventListener("tn:tab", function (event) {
    const section = $("#tab-" + event.detail.id);
    $("#topbar-icon").className = $("i", section).className;
    $("#topbar-name").textContent = $(".tn-nav-word", section).textContent.trim();
    close();
  });
  document.addEventListener("tn:status", function () {
    const text = $("#tiktok-text").textContent, error = $("#tiktok-error");
    const told = TN.t(text) + (error.classList.contains("hidden") ? "" : "\n" + TN.t(error.textContent));
    $("#topbar-dot").className = $("#tiktok-dot").className;
    $("#topbar-text").textContent = text;
    [$("#topbar-status"), $("#menu-status")].forEach(function (place) { place.title = told; });
  });

  // ── The rail ────────────────────────────────────────────────────────────
  /** What has lost its words says them when the mouse is over it. */
  function titles() {
    $$(".tn-nav-word", menu).forEach(function (word) {
      const owner = word.closest("a,button");
      if (folded) owner.title = word.textContent.trim(); else owner.removeAttribute("title");
    });
  }
  function fold(on) {
    folded = on;
    document.documentElement.classList.toggle("tn-rail", on);
    foldButton.title = on ? TN.t("Expand the menu") : TN.t("Collapse the menu");
    foldButton.setAttribute("aria-label", foldButton.title);
    foldButton.setAttribute("aria-expanded", String(!on));
    $("i", foldButton).className = "fa-solid " + (on ? "fa-angles-right" : "fa-angles-left");
    titles();
  }
  TN.on("menu.fold", function () {
    fold(!folded);
    try { localStorage.setItem("tiknova_menu", folded ? "rail" : "full"); } catch (error) { /* private mode */ }
    window.dispatchEvent(new Event("resize"));               // the page beside it has another width now
  });
  let last = null;
  try { last = localStorage.getItem("tiknova_menu"); } catch (error) { /* private mode */ }
  fold(last === "rail");

  // An update waits (settings.js shows its button): the closed menu says so, too.
  new MutationObserver(function () { $("#menu-mark").classList.toggle("hidden", pill.classList.contains("hidden")); titles(); })
    .observe(pill, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
})();
