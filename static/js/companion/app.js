/* The Companion: puts the areas in their places and watches over the connection. Loaded last.
   Upright on a phone one area at a time, with the bar at the bottom; wherever there is room two or three beside each other,
   and the streamer says which. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, $ = CP.$, kept = CP.kept;
  const desk = $("desk"), bar = $("bar"), store = $("store"), broad = window.matchMedia("(min-width: 700px), (orientation: landscape) and (min-width: 560px) and (max-height: 500px)");
  const known = CP.areas.map(function (area) { return area.key; });
  // What was kept may name an area that is not there any more, or one twice.
  kept.panes = [...new Set((Array.isArray(kept.panes) ? kept.panes : []).filter(function (key) { return known.includes(key); }).concat(["chat", "live", "activity"], known))].slice(0, 3);
  if (!known.includes(kept.tab)) kept.tab = "live";
  if (kept.many !== 3) kept.many = 2;

  CP.areas.forEach(function (area) { store.append(area.box); area.build(); });

  // ── The bar ──────────────────────────────────────────────────────────────
  // Five areas have room beside each other on a small phone. The others are behind "More", which shows the one of them that is open.
  const FIRST = 5, rest = CP.areas.slice(FIRST);
  function tab(areas, run) {
    const node = el("button", "tab");
    node.type = "button";
    node.addEventListener("click", run);
    bar.append(node);
    return { node: node, areas: areas };
  }
  const tabs = CP.areas.slice(0, FIRST).map(function (area) { return tab([area], function () { go(area.key); }); });
  tabs.push(tab(rest, function () { CP.sheet(say("More"), [picks(rest, kept.tab, go)]); }));
  tabs[FIRST].node.setAttribute("aria-haspopup", "dialog");
  function go(key) { kept.tab = key; CP.keep(); CP.unsheet(); place(); }
  /** Areas to choose one from, for the sheet. */
  function picks(areas, now, run) {
    return CP.box("picks", ...areas.map(function (area) {
      const node = el("button", "pickme" + (now === area.key ? " on" : ""));
      node.type = "button";
      node.append(TN.art(area.art, 34), el("span", "", area.title));
      node.addEventListener("click", function () { run(area.key); });
      return node;
    }));
  }
  CP.marks = function () {
    tabs.forEach(function (one) {
      const news = one.areas.reduce(function (sum, area) { return sum + area.news; }, 0);
      one.node.classList.toggle("new", news > 0);
      one.node.querySelector(".news").textContent = news > 99 ? "99+" : news || "";
    });
  };
  function paintTabs(number) {
    tabs.forEach(function (one) {
      const open = number === 1 && one.areas.find(function (area) { return area.open; }), shown = one.areas.length === 1 ? one.areas[0] : open;
      one.node.replaceChildren(shown ? TN.art(shown.art, 26) : CP.sign("dots", 26), el("span", "name", shown ? shown.title : say("More")), el("i", "news"));
      one.node.classList.toggle("on", Boolean(open));
      if (open) one.node.setAttribute("aria-current", "page"); else one.node.removeAttribute("aria-current");
    });
  }

  // ── The places ───────────────────────────────────────────────────────────
  const many = function () { return !broad.matches ? 1 : window.innerHeight < 500 && window.innerWidth < 800 ? 2 : kept.many; };
  const scrolled = function (area) { return Array.from(area.box.querySelectorAll(".scroll")).concat(area.box.matches(".scroll") ? [area.box] : []); };
  const panes = [0, 1, 2].map(function (place) {
    const pane = el("section", "pane"), pick = el("button", "pick"), hold = el("div", "hold");
    pick.type = "button";
    pick.addEventListener("click", function () { choose(place); });
    pane.append(pick, hold);
    return { node: pane, pick: pick, hold: hold, area: "" };
  });
  let drawn = "";
  function place() {
    const number = many(), want = number === 1 ? [kept.tab] : kept.panes.slice(0, number), plan = number + want.join();
    document.body.classList.toggle("broad", number > 1);
    $("split").hidden = !broad.matches || (window.innerHeight < 500 && window.innerWidth < 800);
    $("split").replaceChildren(CP.sign(kept.many === 3 ? "three" : "two", 22));
    if (plan === drawn) return;
    drawn = plan;
    desk.className = ["", "one", "two", "three"][number];
    const at = new Map();                                   // a list that is moved to another place would start at its top again
    CP.areas.forEach(function (area) { scrolled(area).forEach(function (list) { at.set(list, list.scrollTop); }); });
    CP.areas.forEach(function (area) { area.was = area.open; area.open = want.includes(area.key); if (!area.open) store.append(area.box); });
    desk.replaceChildren(...want.map(function (key, index) {
      const area = CP.of(key), pane = panes[index];
      pane.pick.hidden = number === 1;
      pane.pick.replaceChildren(TN.art(area.art, 20), el("span", "", area.title), CP.sign("down", 18));
      pane.pick.setAttribute("aria-label", say("{0}: show something else here", [area.title]));
      pane.hold.replaceChildren(area.box);
      return pane.node;
    }));
    at.forEach(function (top, list) { list.scrollTop = top; });
    CP.areas.forEach(function (area) {
      if (area.open) area.news = 0;
      if (area.open && !area.was) area.seen();
    });
    paintTabs(number);
    CP.marks();
  }
  /** Another area for this place. One that stands somewhere else already changes places with it. */
  function choose(place_) {
    CP.sheet(say("What should be shown here?"), [picks(CP.areas, kept.panes[place_], function (key) {
      const other = kept.panes.indexOf(key);
      if (other !== -1) kept.panes[other] = kept.panes[place_];
      kept.panes[place_] = key;
      CP.keep(); CP.unsheet(); place();
    })]);
  }
  $("split").addEventListener("click", function () { kept.many = kept.many === 3 ? 2 : 3; CP.keep(); place(); });
  window.addEventListener("resize", function () { if (!typing()) place(); });         // a keyboard that comes up makes the page lower, and is no reason to move anything
  document.addEventListener("focusout", function () { setTimeout(place, 300); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) return; CP.areas.forEach(function (area) { if (area.open) { area.news = 0; area.seen(); } }); CP.marks(); });
  function typing() { const at = document.activeElement; return Boolean(at && /^(INPUT|TEXTAREA)$/.test(at.tagName)); }
  /** Something is being typed: no new page now. In the translator a text stays when it is done with, so there only the cursor says so. */
  TN.busy = async function () { const at = document.activeElement; return Boolean(at && at.tagName === "TEXTAREA" && at.value.trim()) || Array.from(document.querySelectorAll("input[type=text], input[type=search]")).some(function (field) { return field.value.trim() !== ""; }); };

  // ── The connection ───────────────────────────────────────────────────────
  // The door says who may stay: a device that was removed is cut off and gets 401 from then on; a computer that is switched off,
  // or in another network, says nothing at all. Then this page waits and asks again until one of the two is over.
  const away = $("away");
  let since = 0, asking = false, timer = 0;
  async function look() {
    if (asking || TN.socket.connected) return;
    asking = true;
    const stop = new AbortController(), late = setTimeout(function () { stop.abort(); }, 6000);
    try {
      const answer = await fetch("/companion/me", { cache: "no-store", signal: stop.signal });
      if (answer.status === 401) { CP.door(); return; }
      if (answer.ok && !TN.socket.connected) TN.socket.connect();
    } catch (error) { /* nobody answers */ } finally { clearTimeout(late); asking = false; }
    if (!TN.socket.connected) { clearTimeout(timer); timer = setTimeout(look, 3000); }
  }
  function lost() {
    if (!since) since = Date.now();
    document.body.classList.add("lost");
    look();
  }
  CP.every(function () {
    const gone = since ? Date.now() - since : 0;
    away.hidden = gone < 2500;                              // a blink is not worth a word
    if (away.hidden) return;
    const text = gone < 25000 ? say("TikNova is not answering. This device tries again by itself.")
      : say("TikNova is still not answering. Is the computer on, with TikNova running, and is this device in the same Wi-Fi? If the computer got another address, show the code there again and scan it.");
    if (away.textContent !== text) away.textContent = text;
    $("air-word").textContent = say("No connection");         // the last word about the stream is old by now; live.js puts the new one there
  });
  TN.socket.on("connect", function () { since = 0; document.body.classList.remove("lost"); });
  TN.socket.on("disconnect", lost);
  TN.socket.on("connect_error", lost);
  setTimeout(function () { if (!TN.socket.connected) lost(); }, 1500);

  // ── This device ──────────────────────────────────────────────────────────
  $("gear").append(CP.sign("dots", 22));
  $("gear").addEventListener("click", function () {
    const inside = [CP.toggle(say("Keep the screen on"), kept.awake, function (on) { kept.awake = on; CP.keep(); CP.awake.change(); paint(); }), CP.box("hint")];
    const hint = inside[1];
    function paint() { hint.textContent = CP.awake.word(); }
    paint();
    CP.awake.told = paint;
    const page = document.documentElement, full = page.requestFullscreen || page.webkitRequestFullscreen;
    if (full && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) inside.push(CP.button(say("Full screen"), function () {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else full.call(page);
      CP.unsheet();
    }, "", "full"));
    inside.push(CP.careful(say("Disconnect this device"), async function () {
      const result = await CP.post("/companion/leave");
      if (result.success === false) return result;
      window.location.replace("/companion");
    }, "bad", "close"), el("p", "hint", say("To connect it again, scan a new code on the computer.")));
    CP.sheet(say("This device"), inside, function () { CP.awake.told = null; });
  });

  place();
})();
