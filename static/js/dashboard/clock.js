/* World Clock tab, and the clocks on the Live page. What it works out is in worldclock.js. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, post } = TN;
  const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", HOUR = 3600000;
  let config = { places: [], on_live: false }, hours = [], languages = [], most = 12, loaded = false;
  const { cityOf, nameOf, time, dayName, span, hourName, primeTime, there, dayWord } = WorldClock.words(TN.lang, HOME), step = WorldClock.step;
  const known = function () { return config.places.filter(function (place) { return WorldClock.at(Date.now(), place.zone); }); };
  const LEVELS = [TN.t("hardly anybody"), TN.t("few"), TN.t("some"), TN.t("many"), TN.t("most")];

  // ── The clocks ───────────────────────────────────────────────────────────
  function paintPlaces() {
    const now = Date.now(), places = known();
    setHTML("#clock-places", places.length ? html`${places.map(function (place) {
      const prime = primeTime(place, now), day = dayWord(now, place.zone);
      return html`<div class="wc-place" data-id="${place.country} ${place.zone}" data-zone="${place.zone}" data-country="${place.country}">
        <span class="wc-code" data-notranslate>${place.country}</span>
        <div class="wc-name flex-1 font-bold text-white leading-tight break-words" data-notranslate title="${nameOf(place)}" data-own-title>${nameOf(place)}</div>
        <span class="wc-time shrink-0" data-notranslate>${time(now, place.zone)}</span>
        <button type="button" class="tn-icon-btn ${place.main ? "!text-amber-300" : ""}" data-action="clock.main" aria-pressed="${place.main}" title="Counts double: my most important audience"><i class="${place.main ? "fa-solid" : "fa-regular"} fa-star"></i></button>
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="clock.remove" title="Remove"><i class="fa-solid fa-xmark"></i></button>
        <div class="wc-under">${day ? html`<b class="text-gray-300">${TN.t(day)}</b> · ` : ""}${TN.t(WorldClock.doing(now, place))}${prime ? html` · ${TN.t("their evening is {0} for you", [span(prime.from, prime.to, HOME)])}` : ""}</div></div>`; })}`
      : html`<p class="tn-hint py-3">Choose the countries you want to reach. You see what time it is there, and when to go live for all of them.</p>`);
  }
  function paintStrip() {
    const now = Date.now(), places = known().sort(function (a, b) { return b.main - a.main; }).slice(0, 5), strip = $("#live-clocks");      // the most important first: in a narrow window not all fit
    strip.classList.toggle("hidden", !config.on_live || !places.length);
    strip.setAttribute("aria-label", [TN.t("World Clock")].concat(places.map(function (place) { return nameOf(place) + " " + time(now, place.zone); })).join(", "));
    if (config.on_live) setHTML(strip, html`${places.map(function (place) { return html`<span class="wc-chip" data-level="${step(WorldClock.good(now, place))}" title="${nameOf(place)}: ${TN.t(WorldClock.doing(now, place))}" data-own-title><b data-notranslate>${place.country}</b><span data-notranslate>${time(now, place.zone)}</span></span>`; })}`);
  }

  // ── When to go live ──────────────────────────────────────────────────────
  const thereTimes = function (from, to) { return there(known(), from, to).join(" · "); };
  function paintWeek() {
    const places = known(), now = Date.now();
    $("#clock-week-card").classList.toggle("hidden", !places.length);
    if (!places.length) return;
    const { cells, today, top, daily, later, apart } = WorldClock.plan(now, HOME, places, hours);
    const card = function (label, found, day) {
      return html`<div class="wc-best"><div class="text-xs font-bold text-gray-400">${label}</div>
        ${found ? html`<div class="wc-hours" data-notranslate>${day ? day + " " : ""}${span(found.from, found.to, HOME)}</div><div class="text-xs text-gray-400" data-notranslate>${thereTimes(found.from, found.to)}</div>`
                : html`<div class="text-sm text-gray-300 mt-1">No good hours left today.</div>`}</div>`;
    };
    setHTML("#clock-best", html`${card(TN.t("Best today"), today, later ? dayName(today.from) : "")}${top ? card(TN.t("Best this week"), top, dayName(top.from)) : ""}`);
    $("#clock-apart").classList.toggle("hidden", !apart);
    const hoursOf = function (day) { return cells.filter(function (cell) { return cell.day === day; }); };
    const inside = function (cell) { return daily.some(function (found) { return found && cell.at >= found.from && cell.at < found.to; }); };
    setHTML("#clock-week", html`<div class="wc-row wc-axis" aria-hidden="true"><span></span>${Array.from({ length: 24 }, function (_none, hour) { return html`<span data-notranslate>${hour % 3 ? "" : hourName(hour)}</span>`; })}</div>
      ${Array.from({ length: 7 }, function (_none, day) {
        const line = hoursOf(day);
        return html`<div class="wc-row"><span class="wc-day" data-notranslate>${dayName(line[12].at, "short")}</span>${Array.from({ length: 24 }, function (_nothing, hour) {
          const cell = line.find(function (one) { return one.hour === hour; });
          if (!cell) return html`<i class="wc-cell past" data-level="0"></i>`;                    // this night the clocks go forward over it
          const label = dayName(cell.at) + " " + time(cell.at, HOME) + ": " + LEVELS[step(cell.score)] + "\n" + places.map(function (place) { return nameOf(place) + " " + time(cell.at, place.zone); }).join("\n");
          return html`<i class="wc-cell ${inside(cell) ? "best" : ""} ${cell.at <= now && now < cell.at + HOUR ? "now" : ""} ${cell.at + HOUR <= now ? "past" : ""}" data-level="${step(cell.score)}" title="${label}" data-own-title></i>`; })}</div>`; })}`);
    setHTML("#clock-list", html`${Array.from({ length: 7 }, function (_none, day) {
      const line = hoursOf(day), found = daily[day];
      return html`<tr><td class="font-bold text-white" data-notranslate>${dayName(line[12].at)}</td><td class="tabular-nums" data-notranslate>${found ? span(found.from, found.to, HOME) : "–"}</td><td class="text-gray-400" data-notranslate>${found ? thereTimes(found.from, found.to) : ""}</td></tr>`; })}`);
    // How much the streamer's own streams have to say.
    const enough = hours.length >= WorldClock.ENOUGH;
    $("#clock-own").textContent = enough ? TN.t("Your own streams count as well: {0} hours of them so far. Hours in which you had more viewers than usual are rated higher.", [hours.length])
      : TN.t("For now this is a rule of thumb. TikNova notes how many people watch in each hour you are live, and after a few streams that counts as well.");
    $("#clock-forget").classList.toggle("hidden", !enough);
  }
  function paintAdd() {
    setHTML("#clock-add", html`<option value="">Add a country…</option>${WorldClock.open(config.places, nameOf, TN.lang).map(function (place) { return html`<option value="${place.country} ${place.zone}" data-notranslate>${nameOf(place)}</option>`; })}`);
    $("#clock-add").disabled = $("#clock-add-now").disabled = known().length >= most;
    // Languages of the chat are the only hint TikTok leaves about where viewers are.
    const spoken = languages.map(function (entry) { try { return new Intl.DisplayNames([TN.lang, "en"], { type: "language" }).of(entry.language) + " (" + entry.viewers + ")"; } catch (error) { return entry.language; } });
    $("#clock-languages").classList.toggle("hidden", !spoken.length);
    $("#clock-languages-list").textContent = spoken.join(", ");
  }
  function paint() { paintPlaces(); paintWeek(); paintAdd(); paintStrip(); $("#clock-on-live").checked = config.on_live; $("#clock-home").textContent = cityOf(HOME) + ", " + time(Date.now(), HOME); }
  async function load(quiet) { const data = await api("/api/worldclock", { quiet: quiet }); config = data.config; hours = data.hours; languages = data.languages; most = data.most; loaded = true; paintStrip(); }
  /** What was chosen counts at once, so a second press builds on the first one; if it cannot be stored it goes back. Places whose zone this browser does not know are let go. */
  async function save(places) {
    const before = config;
    config = Object.assign({}, config, { places: places });
    paint();
    try { await post("/api/worldclock/config", { places: places }); } catch (error) { config = before; paint(); throw error; }
  }

  TN.tab("clock", { async show() { await load(); paint(); } });
  TN.socket.on("worldclock_updated", function (next) {
    if (JSON.stringify(next) === JSON.stringify(config)) return;    // what this window has just stored stands there already
    config = next;
    paintStrip();
    if (loaded && !$("#section-clock").classList.contains("hidden")) paint();
  });
  TN.socket.on("connect", function () { load(true).catch(function () {}); });
  if (TN.socket.connected) load(true).catch(function () {});
  let minute = "";
  setInterval(function () {                                       // the minutes change on every clock of the world at the same moment
    const next = time(Date.now(), HOME);
    if (next === minute || document.hidden) return;
    minute = next;
    paintStrip();
    if (loaded && !$("#section-clock").classList.contains("hidden")) { paintPlaces(); paintWeek(); $("#clock-home").textContent = cityOf(HOME) + ", " + next; }
  }, 1000);

  const placeOf = function (button) { const row = button.closest("[data-zone]"); return function (place) { return place.zone === row.dataset.zone && place.country === row.dataset.country; }; };
  TN.on("clock.add", async function () {
    const chosen = $("#clock-add").value.split(" ");
    if (chosen.length === 2) await save(known().concat({ zone: chosen[1], country: chosen[0], main: false }));
    else $("#clock-add").focus();
  });
  TN.on("clock.remove", function (button) { const mine = placeOf(button); return save(known().filter(function (place) { return !mine(place); })); });
  TN.on("clock.main", function (button) { const mine = placeOf(button); return save(known().map(function (place) { return mine(place) ? Object.assign({}, place, { main: !place.main }) : place; })); });
  TN.on("clock.onLive", async function (box) { config = (await post("/api/worldclock/config", { on_live: box.checked })).config; paintStrip(); });
  TN.on("clock.open", function () { TN.show("clock"); });
  TN.on("clock.forget", async function () {
    if (!(await TN.confirm({ title: "Forget the numbers of your past streams?", message: "The best times go back to the rule of thumb until new streams have been counted.", confirmText: "Forget" }))) return;
    hours = (await post("/api/worldclock/forget")).hours;
    paintWeek();
  });
})();
