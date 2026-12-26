/* The Companion, area World Clock: what time it is for the audiences the streamer wants to reach, and when to go live for them. The
   arithmetic is the one of the dashboard (static/js/worldclock.js); this device knows the time zones itself. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, LANG = window.TN_LANG || "en", HOUR = 3600000;

  CP.area("clock", say("World Clock"), "globe", function (area) {
    area.box.classList.add("scroll");
    const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", W = WorldClock.words(LANG, HOME);
    let config = null, hours = [], languages = [], most = 12;
    const known = function () { return config.places.filter(function (place) { return WorldClock.at(Date.now(), place.zone); }); };
    const same = function (a) { return function (b) { return a.zone === b.zone && a.country === b.country; }; };

    // ── The clocks ─────────────────────────────────────────────────────────
    const own = el("b"), clocks = CP.box("clocks"), chat = el("p", "hint");
    const add = CP.select(say("Add a country"), function (value) {
      const chosen = value.split(" ");
      add.value = "";
      if (chosen.length === 2) return change({ country: chosen[0], zone: chosen[1], main: false });
    });
    /** It counts at once; if the computer cannot keep it, it goes back. */
    async function change(place, remove) {
      const before = config, rest = config.places.filter(function (one) { return !same(place)(one); }), at = config.places.findIndex(same(place));
      const places = remove ? rest : at < 0 ? config.places.concat(place) : config.places.map(function (one, index) { return index === at ? place : one; });
      config = Object.assign({}, config, { places: places });
      paint();
      const result = await CP.post("/api/worldclock/place", remove ? { zone: place.zone, country: place.country, remove: true } : place);
      config = result.success === false ? before : result.config;
      paint();
      return result;
    }
    let changed = 0;
    /** After a touch the next country may stand under the finger: a second tap right behind the first one is not meant for it. */
    const once = function (run) {
      return async function () {
        if (Date.now() - changed < 400) return null;
        changed = Date.now();
        const result = await run();
        return result.success === false ? result : null;
      };
    };
    function row(place, now) {
      const day = W.dayWord(now, place.zone), prime = W.primeTime(place, now), name = W.nameOf(place);
      const star = CP.icon("star", say("Counts double: my most important audience") + ", " + name, once(function () { return change(Object.assign({}, place, { main: !place.main })); }), place.main ? "star on" : "star");
      star.setAttribute("aria-pressed", String(Boolean(place.main)));
      const node = CP.box("place", el("span", "code", place.country), el("b", "", name), el("b", "time", W.time(now, place.zone)), star,
        CP.icon("close", say("Remove") + ", " + name, once(function () { return change(place, true); })),
        el("span", "under", [day && say(day), say(WorldClock.doing(now, place)), prime && say("their evening is {0} for you", [W.span(prime.from, prime.to, HOME)])].filter(Boolean).join(" · ")));
      node.dataset.level = WorldClock.step(WorldClock.good(now, place));
      return node;
    }

    // ── When to go live ────────────────────────────────────────────────────
    const best = CP.box("bests"), apart = el("p", "warn", say("Your audiences have their evenings at different times, so no hour is good for all of them. Take turns, or give your most important one a star."));
    const week = CP.box("week"), daily = CP.box("daily"), basis = el("p", "hint");
    week.setAttribute("aria-hidden", "true");               // the list below says the same in words
    const legend = CP.box("legend", el("span", "", say("hardly anybody")), ...[0, 1, 2, 3, 4].map(function (level) { const node = el("i", "hour"); node.dataset.level = level; return node; }), el("span", "", say("most")));
    legend.setAttribute("aria-hidden", "true");
    const when = CP.part(say("When to go live, in your time"), "clock", best, apart, week, legend, daily, basis);
    /** What time it is then for each audience, one below the other. */
    const there = function (found) { return CP.box("under theirs", ...W.there(known(), found.from, found.to).map(function (line) { return el("span", "", line); })); };
    function card(label, found, day) {
      return CP.box("card best", el("span", "under", label), ...(found ? [el("b", "", (day ? day + " " : "") + W.span(found.from, found.to, HOME)), there(found)] : [el("p", "", say("No good hours left today."))]));
    }
    function paintWeek(now) {
      const places = known();
      when.hidden = !places.length;
      if (!places.length) return;
      const plan = WorldClock.plan(now, HOME, places, hours), inside = function (cell) { return plan.daily.some(function (found) { return found && cell.at >= found.from && cell.at < found.to; }); };
      best.replaceChildren(card(say("Best today"), plan.today, plan.later ? W.dayName(plan.today.from) : ""), ...(plan.top ? [card(say("Best this week"), plan.top, W.dayName(plan.top.from))] : []));
      apart.hidden = !plan.apart;
      const axis = CP.box("days axis", el("span"), ...[0, 6, 12, 18].map(function (hour) { return el("span", "", W.hourName(hour)); }));
      const days = [0, 1, 2, 3, 4, 5, 6].map(function (day) { return plan.cells.filter(function (cell) { return cell.day === day; }); });
      week.replaceChildren(axis, ...days.map(function (line) {
        const row_ = CP.box("days", el("span", "", W.dayName(line[12].at, "short")));
        for (let hour = 0; hour < 24; hour++) {
          const cell = line.find(function (one) { return one.hour === hour; }), node = el("i", "hour" + (!cell || cell.at + HOUR <= now ? " past" : "") + (cell && inside(cell) ? " good" : "") + (cell && cell.at <= now && now < cell.at + HOUR ? " now" : ""));      // no cell: this night the clocks go forward over it
          node.dataset.level = cell ? WorldClock.step(cell.score) : 0;
          row_.append(node);
        }
        return row_;
      }));
      daily.replaceChildren(...days.map(function (line, day) {
        const found = plan.daily[day];
        return CP.box("row", CP.box("words", el("b", "", W.dayName(line[12].at)), ...(found ? [there(found)] : [])), el("b", "span", found ? W.span(found.from, found.to, HOME) : "–"));
      }));
      basis.textContent = hours.length >= WorldClock.ENOUGH ? say("Your own streams count as well: {0} hours of them so far. Hours in which you had more viewers than usual are rated higher.", [hours.length])
        : say("For now this is a rule of thumb. TikNova notes how many people watch in each hour you are live, and after a few streams that counts as well.");
    }

    // ── The clocks in the area Live ────────────────────────────────────────
    const onLive = CP.toggle(say("Show these clocks on the Live page"), true, async function (on) {
      const result = await CP.post("/api/worldclock/config", { on_live: on });
      if (result.success !== false) { config = result.config; paintStrip(Date.now()); }
      return result;
    });
    function paintStrip(now) {
      const places = config.on_live ? known().sort(function (a, b) { return b.main - a.main; }) : [];
      CP.clockStrip.hidden = !places.length;
      CP.clockStrip.replaceChildren(...places.map(function (place) {
        const node = CP.box("chip", el("i"), el("span", "", W.country(place.country)), el("b", "", W.time(now, place.zone)));
        node.dataset.level = WorldClock.step(WorldClock.good(now, place));
        return node;
      }));
    }

    function paintClocks(now) {
      own.textContent = W.time(now, HOME);
      const places = known();
      clocks.replaceChildren(...(places.length ? places.map(function (place) { return row(place, now); }) : [CP.nothing(say("Choose the countries you want to reach. You see what time it is there, and when to go live for all of them."))]));
      onLive.hidden = !places.length;
      paintStrip(now);
    }
    function paint() {
      const now = Date.now();
      paintClocks(now);
      paintWeek(now);
      add.fill([["", say("Add a country…")]].concat(WorldClock.open(config.places, W.nameOf, LANG).map(function (place) { return [place.country + " " + place.zone, W.nameOf(place)]; })));
      add.value = "";
      add.disabled = config.places.length >= most;
      onLive.set(config.on_live);
      const spoken = languages.map(function (one) { return CP.tongues.called(one.language) + " (" + one.viewers + ")"; });
      chat.textContent = spoken.length ? say("Languages in your chat lately, by viewers:") + " " + spoken.join(", ") : "";
      chat.hidden = !spoken.length;
    }
    area.box.append(CP.box("row home", el("span", "", say("Your time")), own), clocks, add, chat, when, onLive);
    when.hidden = true;

    TN.sync(async function () {
      const data = await CP.get("/api/worldclock");
      if (data.success === false) return;
      config = data.config; hours = data.hours; languages = data.languages; most = data.most;
      paint();
    });
    TN.on("worldclock_updated", function (next) { if (JSON.stringify(next) !== JSON.stringify(config)) { config = next; paint(); } });
    let minute = "";
    CP.every(function () {                                  // the minutes change on every clock of the world at the same moment
      const now = Date.now(), next = W.time(now, HOME);
      if (!config || next === minute) return;
      minute = next;
      if (area.open) { paintClocks(now); paintWeek(now); } else paintStrip(now);
    });
    area.seen = function () { if (config) paint(); };
  });
})();
