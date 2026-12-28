/* VacuumAdventure as a game of its own: the start screen, its pages, and what the game says to somebody who plays without viewers.

   The place that is played lies behind it. At first that is a picture of it, and as soon as the place is built it is the place itself; the
   round stands still as long as the menu is open, so the same screen is also the pause. Everything in it is a button: keys, a controller,
   a mouse and a finger all go through the same ones (PAD.beside, pad.menu).

     const menu = ALONE.menu(page)      page: what templates/overlays/_world.html gives it
     menu.open                          the start screen or one of its pages is there
     menu.show("levels"), menu.hide()   "" is the start screen itself
     menu.start()                       the Start button of a controller, or Escape
     menu.paint(state), .guide(pad), .built(), .won(), .soon(effect), .happens(event), .away(on)      the page tells it what has happened
     menu.waits()                       after a round that is won the player says how it goes on, not the clock
     menu.renew()                       load the page again and come back to where the player is

   The levels that are sold stand on the same shelf, below those that are open. What can be done with one follows from what the shop
   says (ALONE.shop); buying itself happens on Ko-fi, in the browser, and a code brings it here.

   What the player reads is in the main catalogue where TikNova says the same, and otherwise in static/i18n/_alone/. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, $ = function (id) { return document.getElementById(id); }, TAU = Math.PI * 2;
  const SIZES = ["small", "medium", "large"], GAME = { home: "/play/home", shine: "/play/shine" }, REMEMBER = "alone_menu";
  const SOON = 3, STAYS_MS = { help: 3200, trouble: 1600 }, HINTS_MS = 11000, RESTS_MS = { mouse: 160, focus: 400 }, CARD_MS = 2100;      // RESTS_MS: so long somebody stays on a tile before its film is fetched, longer with a controller, which goes past many of them; CARD_MS: the winners' card is there, and nobody who still hammers a button chooses something on it by accident
  const STAR = '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.6" fill="currentColor"/></svg>';
  const FILM = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="rgba(23, 14, 13, .72)"/><path d="M9.6 7.4l7 4.6-7 4.6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  const RUBOUT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h10.5A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H9l-6-7zM12 9.4l5.2 5.2M17.2 9.4L12 14.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ", MAIL = "1234567890qwertyuiopasdfghjklzxcvbnm@._-+", LETTERS = 16, KEY = "psrpt-", SHOTS = 6;      // the letters a code can have (tiknova/levels.py), and those of an e-mail address; a supporter key begins with KEY
  /** A code as it stands in the e-mail, while it is being written: four letters, a dash. A supporter key stays as it is. */
  const grouped = function (text) { if (text.trim().toLowerCase().indexOf(KEY) === 0 || KEY.indexOf(text.trim().toLowerCase()) === 0 && text) return text; const plain = text.toUpperCase().replace(/[^A-Z0-9]/g, ""); return plain.length > LETTERS ? text : plain.replace(/(.{4})(?=.)/g, "$1-"); };
  const drawing = function (code) { const box = document.createElement("span"); box.innerHTML = code; return box.firstChild; };
  const star = function (got) { const box = document.createElement("span"); box.innerHTML = STAR; box.firstChild.classList.toggle("got", got); return box.firstChild; };
  const wear = function (i, link) { if (link) i.style.backgroundImage = 'url("' + link + '")'; return i; }, picture = function (link) { return wear(el("i", ""), link); };

  /** One of many levels by its name, without going through all of them for each: a list is never changed, only replaced by another one. */
  const tables = new WeakMap(), oneOf = function (list, key, name) { if (!tables.has(list)) tables.set(list, new Map(list.map(function (one) { return [one[key], one]; }))); return tables.get(list).get(name); };

  const PLACES = 6;                                               // of one code: the shop counts them (paid/, and the sentences of tiknova/levels.py)
  const DEVICE = document.documentElement.dataset.phone || "";     // "" on a computer, otherwise "phone", "tablet" or "tv" (phone.js)

  ALONE.menu = function (page) {
    const root = $("menu"), stage = $("stage"), lines = $("menu-lines"), body = $("menu-body"), home = page.WORLD.key === "home", rules = PLAYED.GAMES[page.WORLD.key];
    const menu = { open: true }, way = [];                       // way: the pages that lead to the one that is seen
    let state = null, places = null, chosen = 0, built = false, gone = false, drawn = [], view = null, held = false, flown = 0, hinted = 0, boxed = 0, counts = 0, had = false, dressed = "", dealing = false, seenAs = "";      // held: the player has the controller in hand; seenAs: what the page that is seen was made from

    const spells = function () { return held || DEVICE === "tv"; };      // nobody has a keyboard then: the letters are there as buttons

    // ── What stands where ──
    const button = function (className, key, run) { const one = document.createElement("button"); one.type = "button"; one.className = className; one.dataset.key = key; one.addEventListener("click", run); return one; };
    const connected = function () { return ALONE.connected(); };
    const begun = function () { return state && state.phase === "play" && state.begun; };
    const effects = function () { return page.WORLD.effects ? page.WORLD.effects(state.deck) : page.EFFECT; };
    const placeOf = function (deck) { return places && oneOf(places.places, "deck", deck); };      // null or nothing: it is not open
    const titled = function (deck) { const one = placeOf(deck); return one && one.name || page.WORLD.places[deck] || (sold(deck) || {}).name || ""; };
    const pictured = function (deck) { const one = placeOf(deck), other = sold(deck); return one && one.picture || other && (other.picture || "/static/img/levels/" + deck + ".webp") || ""; };
    // The levels that are sold. A level that is newer than this version says itself what it is called; what the others are like stands in the page (templates/alone/menu.html).
    const shop = function () { return ALONE.shop(); };
    const sold = function (deck) { const told = shop(); return told && oneOf(told.levels, "id", deck) || null; };
    const isOpen = function (deck) { return !!placeOf(deck); };
    const likened = function (deck) { const one = sold(deck), text = document.querySelector('#menu-told [data-deck="' + deck + '"]'); return one && one.told || text && text.textContent || ""; };
    const chooses = function (one) { return !!one && shop().credits > 0 && (one.state === "locked" || one.state === "member"); };      // one of the levels a code still has free can be this one
    const hasAll = function () { return shop().levels.every(function (one) { return one.state === "free" || one.state === "yours"; }); };
    const day = function (seconds) { return new Date(seconds * 1000).toLocaleDateString(window.TN_LANG || "en-US"); };
    const leftToChoose = function (many) { return many === 1 ? say("You may still choose one level.") : say("You may still choose {0} levels.", [many]); };
    const loading = function (told) { return told.busy.level ? say("Downloading {0} ({1} of {2})…", [titled(told.busy.level), told.busy.done + 1, told.busy.of]) : ""; };
    /** What the shop has refused, or why it could not be asked. The sentences are the server's (tiknova/levels.py, levels.js), and one of them means TikNova when it
        speaks of this program. TikNova runs on computers only, this game on phones and TVs as well, and each of them takes a place of a code. */
    const DEVICES = {
      "This code is in use in six places already: every app on every computer counts. Remove one of them first.": say("All places of this code are taken already: every app on every device counts. Remove the code from one of them first."),
      "The levels could not be unpacked. Is there enough space on this computer?": say("The levels could not be unpacked. Is there enough space on this device?"),
    };
    const sorry = function (text) { return DEVICES[text] || say(text || "The shop gave no answer. Try again later.").replace("TikNova", "VacuumAdventure"); };
    const standing = function (told) {
      return loading(told) || (told.busy.error ? sorry(told.busy.error) : told.late ? say("Some of your levels need a newer version of this app. Update it, then they are downloaded.") : told.credits ? leftToChoose(told.credits)
        : told.member ? say("Your membership runs until {0}.", [day(told.member)]) : told.ended ? say("Your membership ended on {0}.", [day(told.ended)]) : "");
    };
    const times = function (deck, what) { return places && places[what] && places[what][deck] || {}; };
    const starred = function (deck) { return SIZES.filter(function (size) { return size in times(deck, "records") || size in times(deck, "calm"); }); };
    const done = function () { return state.total > 0 && state.dirt > 0 ? Math.max(1, Math.min(99, Math.round(100 * (1 - state.dirt / state.total)))) : 0; };
    const HOW = { off: [say("Off"), say("Only you and the dirt")], seldom: [say("Seldom"), say("Every two to three minutes, mostly a help")], sometimes: [say("Sometimes"), say("About once a minute, and what stops you for a moment comes too")], often: [say("Often"), say("Every 30 to 50 seconds, half of it help and half of it trouble")] };

    // ── The lines of the start screen ──
    const LINES = [
      { key: "play", word: function () { return state && state.phase === "won" ? say("Next round") : begun() ? say("Go on playing") : say("Start playing"); },
        note: function () { return !state ? "" : state.phase === "won" ? say("{0} is clean", [titled(state.deck)]) : done() && begun() ? say("{0}, {1} % clean", [titled(state.deck), done()]) : titled(state.deck); },
        run: function () { if (state && state.phase === "won") take(ALONE.next()); else menu.hide(); } },
      { key: "levels", word: function () { return home ? say("Choose a level") : say("Choose a deck"); }, run: function () { turn("levels"); },
        note: function () { return !places ? "" : say("{0} of {1} stars", [places.places.reduce(function (sum, place) { return sum + starred(place.deck).length; }, 0), places.places.length * SIZES.length]); } },
      ALONE.crowd && ALONE.crowd.any() ? { key: "crowd", word: function () { return say("Play with viewers"); }, note: function () { return state ? ALONE.crowd.note() : ""; }, run: function () { turn("crowd"); } } : null,
      home ? { key: "other", word: function () { return "Station Shine"; }, note: function () { return say("Where it all began"); }, run: function () { ALONE.go(GAME.shine); } }
        : { key: "other", word: function () { return "VacuumAdventure"; }, note: function () { return say("The little robot vacuum"); }, run: function () { ALONE.go(GAME.home); } },
      home ? { key: "shop", word: function () { return say("Shop and codes"); }, note: function () { const told = shop(); return told && (loading(told) || told.credits && leftToChoose(told.credits)) || say("More levels, your code, membership"); }, run: function () { turn("shop"); } } : null,
      home ? { key: "workshop", word: function () { return say("Workshop"); }, note: function () { return say("Skin, colour and light of your robot"); }, off: function () { return !page.ready(); }, run: function () { menu.hide(); page.WORLD.workshop(true); } } : null,
      { key: "settings", word: function () { return say("Settings"); }, note: function () { return state ? say("Surprises: {0}", [HOW[state.surprises][0]]) : ""; }, run: function () { turn("settings"); } },
      { key: "controller", word: function () { return say("Controller"); }, note: function () { const pad = page.pad(), it = pad && pad.pad; return it ? say("{0} connected", [it.name]) : had ? say("The connection is lost") : DEVICE ? say("Every floor feels different") : say("Every floor feels different, best of all with a DualSense"); }, run: function () { turn("controller"); } },      // without one the line says what there is to feel
    ].filter(Boolean);
    LINES.forEach(function (line, n) {
      line.button = button("line", line.key, function () { if (!line.off || !line.off()) line.run(); }); line.button.append(el("b", "", ""), el("span", "", ""));
      if (line.key === "other") line.button.firstChild.dataset.notranslate = "";
      line.button.addEventListener("focus", function () { choose(n); });
      line.button.addEventListener("pointermove", function () { if (chosen !== n) { choose(n); line.button.focus({ preventScroll: true }); } });
      lines.appendChild(line.button);
    });
    function choose(n) {
      const robot = $("menu-robot"), down = n > chosen;
      if (n !== chosen) { robot.classList.remove("down", "up"); void robot.offsetWidth; robot.classList.add(down ? "down" : "up"); }      // it leans into the way it goes
      chosen = n; lines.style.setProperty("--at", n);
      LINES.forEach(function (line, at) { line.button.classList.toggle("at", at === n); });
    }
    const crumbs = root.querySelector(".crumbs");
    for (let n = 0; n < 26; n++) { const one = document.createElement("s"), size = 0.18 + Math.random() * 0.42; one.style.cssText = "width:" + size.toFixed(2) + "rem;height:" + size.toFixed(2) + "rem;left:" + (Math.random() * 88).toFixed(0) + "%;top:" + (6 + Math.random() * 86).toFixed(0) + "%;animation-delay:-" + (Math.random() * 2.4).toFixed(2) + "s"; crumbs.appendChild(one); }
    /** The robot seen from above, dressed as the player has dressed it. In Station Shine it is the pod with its two brushes. */
    function dress() {
      if (!home) { if (!dressed) { dressed = "pod"; pod(root.querySelector("canvas").getContext("2d")); } return; }
      const skin = HOME.SKINS[state && state.skin] || HOME.SKINS.classic, paint = state && state.paint || skin.paint, light = state && state.light || skin.light, key = [state && state.skin, paint, light].join();
      if (key === dressed) return;
      dressed = key;
      const g = root.querySelector("canvas").getContext("2d"), circle = function (r, colour, line) { g.beginPath(); g.arc(0, 0, r, 0, TAU); if (line) { g.lineWidth = line; g.strokeStyle = colour; g.stroke(); } else { g.fillStyle = colour; g.fill(); } };
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 320, 320); g.translate(160, 160); g.rotate(Math.PI / 2);      // it drives to the right
      circle(159, "#17181c"); circle(154, paint); g.save(); g.beginPath(); g.arc(0, 0, 154, 0, TAU); g.clip(); g.scale(0.31, 0.31); if (skin.lid) skin.lid(g, paint); g.restore();
      circle(139, light, 9); circle(43, "#17181c"); circle(33, paint);
    }

    function pod(g) {
      const shape = function (x, y, w, h, r, colour) { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = colour; g.fill(); }, ring = function (x, y, r, colour, line) { g.beginPath(); g.arc(x, y, r, 0, TAU); if (line) { g.lineWidth = line; g.strokeStyle = colour; g.stroke(); } else { g.fillStyle = colour; g.fill(); } };
      g.canvas.classList.add("pod"); g.translate(160, 160);
      [-1, 1].forEach(function (side) {
        shape(-104, side * 74 - 13, 74, 26, 10, "#ff9a3d"); shape(20, side * 52 - 10, 62, 20, 8, "#39406b");      // the fins, and the arms with the brushes
        ring(100, side * 58, 50, "#17181c"); ring(100, side * 58, 40, "#6fdcff", 10); ring(100, side * 58, 12, "#f3f6ff");
        for (let n = 0; n < 8; n++) { const a = n / 8 * TAU; g.beginPath(); g.moveTo(100 + Math.cos(a) * 14, side * 58 + Math.sin(a) * 14); g.lineTo(100 + Math.cos(a) * 34, side * 58 + Math.sin(a) * 34); g.lineWidth = 6; g.strokeStyle = "#cfe9f7"; g.stroke(); }
      });
      shape(-150, -34, 40, 68, 14, "#39406b"); shape(-128, -62, 214, 124, 60, "#17181c"); shape(-123, -57, 204, 114, 55, "#f3f6ff"); shape(-60, -57, 10, 114, 2, "#d3daf0");
      ring(10, 0, 36, "#263062"); ring(10, 0, 29, "#8fe3ff"); ring(0, -10, 9, "#ffffff");
    }

    // ── The pages behind them ──
    const row = function (list, art, word, note, under) {        // a line of a page: [drawing] word, with a note beside it or below
      const one = document.createElement(list.tag || "div"), words = el("div", "", word); one.className = "row"; if (art) one.appendChild(TN.art(art, 40));
      if (note) { const small = el("small", under ? "under" : "", note); words.appendChild(small); }
      one.appendChild(words); return one;
    };
    const update = function (run) { drawn.push(run); run(); };
    /** Something that is on or off. what: { key, art, word, note, under, on(), set(yes), off() } */
    const flip = function (what) {
      const one = row({ tag: "button" }, what.art, what.word, what.note, what.under); one.type = "button"; one.dataset.key = what.key; one.setAttribute("role", "switch"); one.appendChild(el("span", "flip", ""));
      one.addEventListener("click", function () { what.set(!what.on()); });
      update(function () { one.setAttribute("aria-checked", String(!!what.on())); one.disabled = !!what.off && what.off(); });
      return one;
    };
    /** One of a few: { key, word, note, all: [[value, word]], now(), set(value) } */
    const few = function (what) {
      const one = row({}, what.art, what.word, what.note, what.under), box = el("div", "few", ""); one.classList.add("oneof");
      what.all.forEach(function (choice) { const b = button("", what.key + "-" + choice[0], function () { what.set(choice[0]); }); b.textContent = choice[1]; update(function () { b.setAttribute("aria-pressed", String(what.now() === choice[0])); }); box.appendChild(b); });
      one.appendChild(box); return one;
    };
    /** How loud something is, in steps of ten: nothing at all switches it off. */
    const much = function (what) {
      const one = row({}, what.art, what.word), box = el("div", "much", ""), bar = document.createElement("i"), number = el("u", "tn-tabular", "");
      const step = function (by) { const now = what.now(), next = Math.max(0, Math.min(100, by > 0 ? Math.floor(now / 10) * 10 + 10 : Math.ceil(now / 10) * 10 - 10)); if (next !== now) what.set(next); };
      const less = button("", what.key + "-less", function () { step(-1); }), more = button("", what.key + "-more", function () { step(1); });
      less.textContent = "−"; more.textContent = "+"; less.setAttribute("aria-label", say("{0}: quieter", [what.word])); more.setAttribute("aria-label", say("{0}: louder", [what.word]));
      update(function () { bar.style.setProperty("--much", what.now() / 100); number.textContent = what.now() + " %"; });
      box.append(less, bar, more, number); one.appendChild(box); return one;
    };
    const leads = function (key, word, note) { const one = row({ tag: "button" }, "", word); one.type = "button"; one.dataset.key = key; const said = el("small", "", ""); update(function () { said.textContent = note(); }); one.appendChild(said); one.addEventListener("click", function () { turn(key); }); return one; };
    const box = function (title, rows, className) { const one = el("div", "box" + (className ? " " + className : ""), ""); if (title) one.appendChild(el("h3", "", title)); const list = el("div", "list", ""); rows.filter(Boolean).forEach(function (part) { list.appendChild(part); }); one.appendChild(list); return one; };
    const set = function (what) { page.choose(what); refresh(); };
    /** A large button: what it does, and a word about it below. */
    const wide = function (key, word, note, mark, end, run) { const one = button("big", key, run), words = el("div", "", ""); if (mark) one.appendChild(mark); words.append(el("b", "", word)); if (note) words.append(el("span", "", note)); one.appendChild(words); if (end) one.appendChild(el("u", "tn-tabular", end)); return one; };

    // ── What the shop is asked for ──
    /** What is to be said about it stands above the page, until the player goes on. */
    /** Something outside the game, in the browser. A TV often has none: then the address is said. */
    const visit = function (what, then, code) { ALONE.ask("visit", { what: what, code: code }).then(function (answer) { if (answer.success) news(then); else if (answer.address) news(say("There is no browser on this device. Open this address on your phone or computer: {0}", [answer.address.replace("https://", "")])); }); };
    const news = function (text, bad) { const line = $("menu-news"); line.textContent = text || ""; line.hidden = !text; line.classList.toggle("bad", !!bad); };
    /** One thing at a time. done(answer) goes on from there and gives the words for it; what went wrong is said by itself. */
    const deal = async function (action, data, done) {
      if (dealing) { news(say("One moment…")); return; }          // the shop has not answered yet to what was asked before
      const at = here(); dealing = true; news(say("One moment…"));
      const answer = await ALONE.trade(action, data); dealing = false;
      if (!answer.success) news(sorry(answer.error), true); else news(done && here() === at ? done(answer) : "");      // the player may be somewhere else by now, and is left there
    };
    const sure = function (what) { turn("sure", what); };        // what: { title, text, word, run }: something that cannot be undone
    /** What can be bought. The browser opens with it: Ko-fi is not a page of this program. */
    const offers = function () {
      const told = shop(), buy = function (key, word, note, price) {
        const one = row({ tag: "button" }, "", word, note, true); one.type = "button"; one.dataset.key = "buy-" + key; one.appendChild(el("u", "tn-tabular", price));
        one.addEventListener("click", function () { visit(key, say("Ko-fi is open in your browser now. The code comes by e-mail; enter it here.")); }); return one;
      };
      const launch = function (offer) {                           // a launch price says how long it is there, and what comes after it
        return offer.until ? " " + say("Launch price until {0}, then {1}.", [new Date(offer.until + "T12:00").toLocaleDateString(window.TN_LANG || "en-US", { day: "numeric", month: "long", year: "numeric" }), offer.then.replace(" ", "\u00a0")]) : "";
      };
      return box(say("Get it on Ko-fi"), told.offers.map(function (offer) {
        return offer.levels === 0 ? buy(offer.id, say("All levels"), say("Every level there is and every one that is still to come.") + launch(offer), offer.price) : offer.levels === 1 ? buy(offer.id, say("One level"), say("You choose which one after buying.") + launch(offer), offer.price)
          : buy(offer.id, offer.levels === 5 ? say("Five levels") : say("{0} levels", [offer.levels]), say("You choose them one by one, whenever you like.") + launch(offer), offer.price);
      }).concat(buy("member", say("Membership"), say("All levels while it runs, and everything that is sold in ControlTogether and CryptoPad."), say("{0} a month", [told.price]))), "offers");
    };
    // ── The film of a level, from the game's website (levels_info.MEDIA) ──
    const unmoving = function () { return matchMedia("(prefers-reduced-motion: reduce)").matches; };      // somebody who wants nothing to move sees the pictures
    /** It lies over the picture, below whatever else stands there, and shows once it plays. Without a connection, or in a window that cannot play it, the picture stays. */
    const filmed = function (deck, frame) {
      const film = document.createElement("video"); film.muted = film.loop = film.playsInline = true; film.setAttribute("aria-hidden", "true");
      film.addEventListener("playing", function () { film.classList.add("on"); }, { once: true }); film.addEventListener("error", function () { film.remove(); });
      if (!gone && !unmoving()) { film.src = shop().media + "clips/" + deck + ".mp4"; frame.prepend(film); film.play().catch(function () { /* the picture stays */ }); }
      return film;
    };
    const ends = function (film) { film.pause(); film.removeAttribute("src"); film.load(); film.remove(); };      // otherwise it goes on loading, and playing where nobody sees it
    // On the shelf one tile at a time plays its film: the one under the mouse, or the one the focus is on. What the player used last decides which. (Asking the
    // browser with :focus-visible does not do: it goes by the last key or click it has seen, and knows nothing of a controller.)
    let moving = null, waits = 0, focused = false, mouse = "";      // focused: that was the keys or the controller, not the mouse or a finger; mouse: where that one is
    const move = function (tile) {
      if (moving === tile) return;
      clearTimeout(waits); if (moving) moving.querySelectorAll("video").forEach(function (film) { if (!film.classList.contains("on")) { ends(film); return; } film.classList.remove("on"); setTimeout(function () { ends(film); }, 320); });      // what has not been seen yet has nothing to fade: it would only begin where nobody is any more
      moving = tile; const deck = tile && tile.dataset.key.replace("level:", ""); if (!tile || !home || !sold(deck) || unmoving()) return;
      waits = setTimeout(function () { filmed(deck, tile.firstChild); }, focused ? RESTS_MS.focus : RESTS_MS.mouse);
    };
    /** The keys or the controller have come to a button. */
    const comes = function () { focused = true; move(document.activeElement.closest(".tile")); };
    /** The mouse goes on from here, or a finger, under which no film plays. */
    const points = function (event) { focused = false; move(event.pointerType === "touch" ? null : event.target.closest(".tile")); };
    /** No film is left: another page comes, or the game goes on. */
    const still = function () { move(null); body.querySelectorAll("video").forEach(ends); };
    // While somebody goes through the shelf with a controller it moves under a mouse that lies still. That is not the mouse coming to a tile.
    root.addEventListener("pointermove", function (event) {
      const at = event.clientX + ":" + event.clientY, before = mouse; if (event.pointerType === "touch" || at === before) return;
      mouse = at; if (focused && before) points(event);
    });
    root.addEventListener("pointerdown", function (event) { if (focused) points(event); });
    root.addEventListener("wheel", function () { focused = false; }, { passive: true });
    body.addEventListener("pointerover", function (event) { if (event.pointerType !== "touch" && !focused) move(event.target.closest(".tile")); });
    body.addEventListener("pointerleave", function () { if (!focused) move(null); });
    body.addEventListener("focusin", function () { if (focused) comes(); });      // not when the page itself puts the focus somewhere while the mouse is in use, or when the window comes to the front again
    body.addEventListener("focusout", function () { if (focused) move(null); });

    // A tile on the shelf gets its picture when it comes near what is seen: of very many levels most lie far below, and those that are not on this device have
    // their picture on the website. A shelf that is drawn anew has those at once that were seen before (met).
    const met = new Set(), near = window.IntersectionObserver ? new IntersectionObserver(function (all) {
      all.forEach(function (one) { if (!one.isIntersecting) return; const deck = one.target.dataset.key.replace("level:", ""); near.unobserve(one.target); met.add(deck); wear(one.target.firstChild, pictured(deck)); });
    }, { root: body, rootMargin: "100% 0px" }) : null;
    const faced = function (tile, deck) { if (!near || met.has(deck)) return picture(pictured(deck)); near.observe(tile); return picture(""); };

    /** What a level looks like: its film and its large pictures, as far as the shop has it. */
    const seen = function (deck, one) {
      const side = el("div", "seen", ""), frame = picture(pictured(deck)), words = likened(deck); side.appendChild(frame);
      if (one) {
        const media = shop().media, film = filmed(deck, frame), strip = el("div", "shots", "");
        const shows = function (key, link, word, run) {
          const show = function () { strip.querySelectorAll("button").forEach(function (other) { other.setAttribute("aria-pressed", String(other === b)); }); run(); }, b = button("", key, show), img = document.createElement("img");
          img.alt = "";
          img.addEventListener("error", function () {              // no connection: what cannot be seen cannot be chosen, and the film alone is no choice either
            const had = strip.contains(document.activeElement); if (b.getAttribute("aria-pressed") === "true" && b !== strip.firstChild) strip.firstChild.click();
            b.remove(); if (strip.children.length < 2) strip.remove();
            if (had && !body.contains(document.activeElement)) { focus("", begins()); steer(); }
          });
          img.src = link; b.setAttribute("aria-label", word); b.setAttribute("aria-pressed", String(!strip.firstChild)); b.addEventListener("focus", show); b.appendChild(img); strip.appendChild(b); return b;
        };
        if (one.shots) shows("shot:0", pictured(deck), say("Film"), function () { film.hidden = false; frame.style.backgroundImage = 'url("' + pictured(deck) + '")'; });
        if (one.shots && !unmoving()) { const sign = drawing(FILM); strip.firstChild.appendChild(sign); film.addEventListener("error", function () { sign.remove(); }); }      // no film, no sign
        for (let n = 1; n <= Math.min(SHOTS, one.shots); n++) { const link = media + "shots/" + deck + "-" + n + ".webp"; shows("shot:" + n, link, say("Picture {0}", [n]), function () { film.hidden = true; frame.style.backgroundImage = 'url("' + link + '")'; }); }
        if (one.shots) side.appendChild(strip);
      }
      if (words) side.appendChild(el("p", "remark", words));
      return side;
    };
    /** A line to write in, and for somebody who has only a controller in hand the letters as buttons. What was written stays while the player looks something up.
        what: { key, label, sample, keys, most, form(text), whole(text), word, run(text), typed(text) }; before: what stands there at first */
    const written = {};
    const writes = function (what, before) {
      const sheet = el("div", "writes", ""), line = document.createElement("input"), keys = el("div", "letters", ""), go = wide("send", what.word, "", null, "", function () { if (line.value.trim()) Promise.resolve(what.run(line.value)).then(function () { if (here() !== at) written[what.key] = ""; else if (!spells()) line.focus(); }); else focus(""); }), at = here();
      line.type = "text"; line.id = "menu-write"; line.maxLength = what.most; line.autocomplete = "off"; line.spellcheck = false; line.setAttribute("autocapitalize", "off"); line.setAttribute("aria-label", what.label); line.dataset.notranslate = ""; line.placeholder = what.sample;
      const put = function (text) { line.value = written[what.key] = what.form(text).slice(0, what.most); if (what.typed) what.typed(line.value); };
      put(written[what.key] || before || "");
      line.addEventListener("input", function () { const atEnd = line.selectionStart === null || line.selectionStart === line.value.length; if (atEnd) put(line.value); else { written[what.key] = line.value; if (what.typed) what.typed(line.value); } });      // somebody who corrects a letter in the middle is left alone
      const key = function (name, run) { const b = button("", name, run); keys.appendChild(b); return b; };
      what.keys.split("").forEach(function (letter) { const b = key("letter-" + letter, function () { put(line.value + letter); if (what.whole(line.value)) focus("send"); }); b.textContent = letter === " " ? "\u2423" : letter; if (letter === " ") b.setAttribute("aria-label", say("Space")); b.dataset.notranslate = ""; });
      const less = key("rubout", function () { put(line.value.slice(0, -1)); }); less.appendChild(drawing(RUBOUT)); less.setAttribute("aria-label", say("Delete"));
      go.classList.add("first"); keys.classList.toggle("many", what.keys.length > 32); sheet.append(line, keys, go); body.appendChild(sheet);
      update(function () { keys.hidden = !spells(); });
    };

    const PAGES = {
      levels: { title: function () { return home ? say("Choose a level") : say("Choose a deck"); }, note: function () { return say("Three stars for every place: one for each size you have cleaned it in."); },
        make: function () {
          const shelf = el("div", "shelf", ""), told = shop(), others = told ? told.levels.filter(function (one) { return !isOpen(one.id); }) : [], isNew = function (deck) { const one = sold(deck); return !!one && one.new; };
          places.places.forEach(function (place) {
            const tile = button("tile", "level:" + place.deck, function () { turn("level", place.deck); }), stars = el("span", "", ""), got = starred(place.deck);
            SIZES.forEach(function (size) { stars.appendChild(star(got.includes(size))); });
            if (state && place.deck === state.deck) stars.append(begun() ? say("{0} % clean", [done()]) : state.phase === "won" ? say("Just cleaned") : say("Open right now"));
            stars.setAttribute("aria-label", say("{0} of {1} stars", [got.length, SIZES.length])); tile.append(faced(tile, place.deck), el("b", "", titled(place.deck)), stars); if (isNew(place.deck)) tile.firstChild.appendChild(el("em", "", say("New"))); shelf.appendChild(tile);
          });
          body.appendChild(shelf);
          if (!others.length) return;
          const more = el("div", "shelf", "");
          others.forEach(function (one) {
            const tile = button("tile closed", "level:" + one.id, function () { turn("level", one.id); }), how = el("span", "", ""); if (one.state === "locked") how.appendChild(drawing(LOCK));
            how.append(one.waits ? say("Needs an update") : told.busy.level === one.id ? say("Downloading…") : one.state !== "locked" ? say("Not downloaded yet") : told.credits ? say("Choose this one") : say("Locked"));
            tile.append(faced(tile, one.id), el("b", "", titled(one.id)), how); if (one.new) tile.firstChild.appendChild(el("em", "", say("New"))); more.appendChild(tile);
          });
          body.append(el("h3", "part", say("More levels")), more);
        }, sells: function () { const told = shop(); return told && [places.places, told.levels, told.credits, told.busy.level]; }, first: function () { return "level:" + state.deck; } },
      level: { title: function (deck) { return titled(deck); }, note: function () { return ""; },
        make: function (deck) {
          const frame = el("div", "level", ""), side = el("div", "", ""), here = deck === state.deck && begun(), its = sold(deck), told = shop();
          const big = function () { const one = wide.apply(null, arguments); side.appendChild(one); return one; };
          const choosing = function () { return big("take", say("Choose this one"), leftToChoose(told.credits), null, "", function () { sure({ title: say("Choose {0}?", [titled(deck)]), word: say("Choose this one"), run: function () { return deal("choose", { level: deck }, function () { back(); return say("{0} is yours now.", [titled(deck)]); }); },
            text: its.state === "member" ? say("It is open as long as your membership runs. Once chosen, it stays yours after that too. It cannot be exchanged for another one.") : say("This level is yours for good then. It cannot be exchanged for another one.") }); }); };
          frame.append(seen(deck, its), side); body.appendChild(frame);
          if (!isOpen(deck)) {
            if (!its) return;                                      // the shop has it no longer
            const busy = loading(told);
            if (its.waits) { side.appendChild(el("p", "remark", say("This level needs a newer version of this app. Update it first."))); if (ALONE.updates) side.appendChild(wide("updates", say("Updates"), ALONE.updates.said(), null, "", function () { turn("updates"); })); return; }
            if (its.state !== "locked") { side.appendChild(el("p", "remark", told.busy.level === deck ? say("Downloading…") : busy || say("This level is yours, but its files are not on this device yet.") + (told.busy.error ? " " + sorry(told.busy.error) : ""))); if (told.busy.level !== deck) big("load", say("Download it now"), "", null, "", function () { deal("refresh", { level: deck }); }).classList.add("first"); }      // also while others are on their way: this one is the next then
            if (chooses(its)) choosing().classList.toggle("first", its.state === "locked"); else if (its.state === "locked") side.append(offers(), wide("code", say("I have a code"), say("It is in the e-mail from Ko-fi."), null, "", function () { turn("code"); }));
            return;
          }
          if (here) big("go", say("Go on playing"), say("{0} % clean", [done()]) + " · " + page.SIZE[state.size], null, "", function () { menu.hide(); }).classList.add("first");
          const NOTES = { small: say("A short round"), medium: say("Just right for a while"), large: say("A long round") };
          SIZES.forEach(function (size) {
            const fast = times(deck, "records")[size], calm = times(deck, "calm")[size], one = big("size:" + size, page.SIZE[size], NOTES[size] + (calm ? " · " + say("without surprises {0}", [page.clock(calm)]) : ""), star(starred(deck).includes(size)), fast ? page.clock(fast) : "", function () { play(deck, size); });
            if (!here && size === state.size) one.classList.add("first");
          });
          if (begun()) side.appendChild(el("p", "remark", say("If you start now, the round that is running does not count.")));
          if (chooses(its)) choosing();      // open for as long as the membership runs, and here it could stay
        }, sells: function (deck) { const told = shop(), its = sold(deck); return its && [isOpen(deck), its, told.credits, !isOpen(deck) && its.state !== "locked" && told.busy, told.offers, told.price]; },
        first: function (deck) { return !isOpen(deck) ? !sold(deck) ? "" : (sold(deck).state !== "locked" ? "load" : chooses(sold(deck)) ? "take" : "buy-" + shop().offers[0].id) : deck === state.deck && begun() ? "go" : "size:" + state.size; } },
      shop: { title: function () { return say("Shop and codes"); }, note: function () { return hasAll() ? say("Every level is yours, and every one that is still to come. Thank you!") : say("Living room, garden and Station Shine are free. The other levels are sold on Ko-fi: what you buy stays yours for good, and a code brings it here."); },
        make: function () {
          const told = shop(), two = el("div", "two", ""), how = standing(told), act = function (key, word, run) { const one = row({ tag: "button" }, "", word); one.type = "button"; one.dataset.key = key; one.addEventListener("click", run); return one; }; two.style.marginTop = 0;
          if (!hasAll()) two.append(offers());
          two.append(box(say("Your code"), [
            how ? el("p", "remark how", how) : null,
            wide("code", say("Enter a code"), say("It is in the e-mail from Ko-fi."), null, "", function () { turn("code"); }),
            told.late && ALONE.updates ? leads("updates", say("Updates"), function () { return ALONE.updates.said(); }) : null,
            leads("lost", say("Code lost?"), function () { return ""; }),
            told.redeemed ? act("refresh", say("Look for my levels again"), function () { deal("refresh", {}, function () { return say("Everything is up to date now."); }); }) : null,
            told.redeemed ? act("release", say("Remove this device"), function () { sure({ title: say("Remove this device?"), word: say("Remove"), run: function () { return deal("release", {}, function () { back(); return ""; }); },
              text: say("The levels you bought are removed from this device, and its place on your codes is free for another one. You can redeem the codes here again at any time.") }); }) : null,
          ], "codes"));
          body.append(two, el("p", "remark", say("A code works in {0} places. Every app on every device counts as one; removing a device frees its place.", [PLACES])), el("p", "remark", say("Levels you buy work here and in TikNova with the same code. A membership works in all four apps.")));
        }, sells: function () { const told = shop(); return told && [told.busy, told.late, told.credits, told.member, told.ended, told.offers, told.price, told.redeemed, hasAll()]; }, first: function () { return "code"; } },
      code: { title: function () { return say("Enter a code"); }, note: function () { return say("It is in the e-mail from Ko-fi: 16 letters and digits, in groups of four."); },
        make: function () {
          writes({ key: "code", label: say("Your code from the e-mail"), sample: "ABCD-EFGH-JKLM-NPQR", keys: CODE, most: 200, form: grouped, whole: function (text) { return text.replace(/-/g, "").length === LETTERS; }, word: say("Redeem"), run: function (text) {
            return deal("redeem", { code: text }, function (answer) {
              const got = answer.got; back(); if (got.credits && !got.but && here().name === "shop") turn("levels");      // whoever came from a level is there again, and can choose it
              return got.but ? say(got.but) : got.credits ? say("Thank you! Now choose your levels.") : say("Thank you! Your levels are being downloaded.");
            });
          } });
        } },
      lost: { title: function () { return say("Code lost?"); }, note: function () { return say("Enter the e-mail address you used on Ko-fi. New codes for everything it bought are sent there, and the old ones stop working. Devices that have your levels keep them."); },
        make: function () { writes({ key: "lost", label: say("E-mail address"), sample: "", keys: MAIL, most: 254, form: String, whole: function () { return false; }, word: say("Send new codes"), run: function (text) { return deal("lost", { email: text }, function () { back(); return say("If something was bought with this address, new codes are on their way."); }); } }); } },
      sure: { title: function (what) { return what.title; }, note: function (what) { return what.text; },
        make: function (what) { const both = el("div", "sure", ""), no = wide("no", say("Cancel"), "", null, "", back), yes = wide("yes", what.word, "", null, "", what.run); no.classList.add("first"); both.append(no, yes); body.appendChild(both); }, first: function () { return "no"; } },
      settings: { title: function () { return say("Settings"); }, note: function () { return ""; },
        make: function () {
          const two = el("div", "two", ""), sound = function () { return state.sound; }; two.style.marginTop = 0;
          two.append(
            box(say("The game"), [
              leads("surprises", say("Surprises"), function () { return HOW[state.surprises][0]; }),
              flip({ key: "autopilot", word: say("Auto mode"), note: say("The robot cleans by itself, and you watch"), under: true, on: function () { return state.autopilot; }, set: function (on) { set({ autopilot: on }); } }),
              flip({ key: "hud", word: say("Show time and progress"), note: say("Off: only the place and your robot"), under: true, on: function () { return state.hud; }, set: function (on) { set({ hud: on }); } }),
              leads("language", say("Language"), function () { return tongue; }),
              ALONE.updates ? leads("updates", say("Updates"), function () { return ALONE.updates.said(); }) : null,
            ]),
            box(say("Sound and picture"), [
              much({ key: "volume", word: say("Sound effects"), now: function () { return sound().on ? sound().volume : 0; }, set: function (n) { set(n ? { sound: true, volume: n } : { sound: false }); } }),
              much({ key: "music", word: say("Music"), now: function () { return sound().music ? sound().music_volume : 0; }, set: function (n) { set(n ? { ambience: true, music_volume: n } : { ambience: false }); } }),
              few({ key: "quality", word: say("Picture"), note: say("Beautiful needs more power"), under: true, all: [["high", say("Beautiful")], ["low", say("Smooth")]], now: function () { return state.quality; }, set: function (value) { if (value !== state.quality) set({ quality: value }); } }),
              DEVICE ? null : leads("streams", say("One game, two streams"), function () { return ALONE.streams.said(); }),
              DEVICE ? null : (function () { const one = row({ tag: "button" }, "", say("Fullscreen")); one.type = "button"; one.dataset.key = "full"; one.appendChild(el("small", "", "F")); one.addEventListener("click", full); return one; })(),
            ]));
          body.appendChild(two);
        } },
      streams: { title: function () { return say("One game, two streams"); }, note: function () { return say("Stream tall to TikTok and wide to Twitch at the same time, while you play in the window of the game, in fullscreen too. Each picture is a window of its own with a layout of its own. The game runs only once and is heard only once, so a second picture is little extra work for your computer."); },
        make: function () { ALONE.streams.make({ body: body, el: el, flip: flip, box: box, button: button, update: update, picture: function () { return pictured(state.deck); } }); }, first: function () { return "tall-on"; } },
      updates: { title: function () { return say("Updates"); }, note: function () { return ALONE.updates.note(); },
        make: function () { ALONE.updates.make({ body: body, el: el, flip: flip, box: box, wide: wide, update: update, news: news, visit: visit }); }, sells: function () { return ALONE.updates.looks(); }, first: function () { return ALONE.updates.first(); } },
      surprises: { title: function () { return say("Surprises"); }, note: function () { return say("When you play on your own, something happens by itself now and then. You decide how often."); },
        make: function () {
          const four = el("div", "four", ""), what = effects(), alone = rules.alone, two = el("div", "two", ""), rare = alone.once, all = function () { return state.surprises === "sometimes" || state.surprises === "often"; }, none = function () { return state.surprises === "off"; };
          Object.keys(HOW).forEach(function (key) { const one = button("", "how-" + key, function () { set({ surprises: key }); }); one.append(el("b", "", HOW[key][0]), el("span", "", HOW[key][1])); update(function () { one.setAttribute("aria-pressed", String(state.surprises === key)); }); four.appendChild(one); });
          const wished = function (key) { return !state.surprise_off.includes(key); }, wish = function (key, on) { set({ surprise_off: state.surprise_off.filter(function (one) { return one !== key; }).concat(on ? [] : [key]) }); };
          const plain = function (key, note, off) { return flip({ key: key, art: what[key][1], word: what[key][0], note: note, on: function () { return wished(key) && !(off && off()); }, set: function (on) { wish(key, on); }, off: function () { return none() || !!off && off(); } }); };
          const rough = function () { return !all(); };
          two.append(
            box(say("This helps"), alone.helps.map(function (one) { return plain(one[0], one[0] === rare ? say("at most once a round") : ""); })
              .concat(flip({ key: "peak", art: what[rules.peak][1], word: what[rules.peak][0], note: say("the big moment, now and then"), on: function () { return state.surprise_peak; }, set: function (on) { set({ surprise_peak: on }); }, off: none }))),
            box(say("This makes trouble"), alone.gentle.map(function (key) { return plain(key, ""); }).concat(alone.rough.map(function (key) { return plain(key, say("from “{0}” on", [HOW.sometimes[0]]), rough); }))
              .concat(alone.feast.map(function (key) { return flip({ key: key, art: what[key][1], word: what[key][0], note: say("makes everything dirty again"), on: function () { return state.surprise_feast; }, set: function (on) { set({ surprise_feast: on }); }, off: none }); }))));
          body.append(four, two, el("p", "remark", home ? say("Every level has its own: blossom and thunderstorms in the garden, meteors and an eclipse on the moon. Trouble is announced three seconds before it comes. Without surprises your times are kept on their own.")
            : say("Trouble is announced three seconds before it comes. Without surprises your times are kept on their own.")));
        }, first: function () { return "how-" + state.surprises; } },
      language: { title: function () { return say("Language"); }, note: function () { return ""; },
        make: function () {
          const grid = el("div", "tongues", ""); body.appendChild(grid);
          tongues().then(function (told) {
            [{ code: "", name: say("Like this device") }].concat(told.languages).forEach(function (one) {
              const b = button("", "tongue-" + one.code, function () { if (one.code === told.chosen) { back(); return; } remember(["settings"]); fetch("/api/i18n", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: one.code, audience: "" }) }).then(function () { ALONE.renew(); }); });
              b.textContent = one.name; if (one.code) b.dataset.notranslate = ""; b.setAttribute("aria-pressed", String(one.code === told.chosen)); grid.appendChild(b);
            });
            focus("tongue-" + told.chosen);
          });
        } },
      controller: { title: function () { return say("Controller"); }, note: function () { return say("Plug one in or pair it with this device. The game finds it by itself, and the hints then name its buttons."); },
        make: function () {
          const two = el("div", "two", ""), config = function () { const pad = page.pad(); return pad ? pad.config : {}; }, off = function () { return !config().on; }, about = el("p", "remark", "");
          const change = function (what) { fetch("/api/controller/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) }).then(function () { const pad = page.pad(); if (what.feel && pad && pad.feel) setTimeout(function () { pad.feel.hit("choose"); }, 150); }); };      // the new strength is felt at once; the page hears of the change itself (pad_state)
          update(function () { const pad = page.pad(), it = pad && pad.pad; about.textContent = it ? [it.name, it.link === "cable" ? say("by cable") : it.link === "wireless" ? say("wireless") : "", typeof it.battery === "number" ? say("battery {0} %", [it.battery]) : "", it.shakes ? say("vibration") : say("no vibration"), it.heavy ? say("triggers that push back") : it.trigger_shakes ? say("vibration in the triggers") : ""].filter(Boolean).join(" · ") : say("No controller found yet. Plug one in or switch it on; it appears here by itself."); });
          const strength = few({ key: "feel", word: say("Vibration"), all: [["off", say("Off")], ["soft", say("Soft")], ["medium", say("Moderate")], ["strong", say("Strong")]], now: function () { return config().feel; }, set: function (value) { change({ feel: value }); } });
          two.append(box(say("How it plays"), [
            flip({ key: "on", word: say("Play with a controller"), on: function () { return config().on; }, set: function (on) { change({ on: on }); } }), strength,
            DEVICE ? null : flip({ key: "triggers", word: say("Haptic triggers"), note: say("where the controller has them"), under: true, on: function () { return config().triggers; }, set: function (on) { change({ triggers: on }); }, off: off }),      // Android has no way to them
            flip({ key: "flip", word: say("Camera up and down the other way round"), on: function () { return config().flip; }, set: function (on) { change({ flip: on }); }, off: off }), about,
          ].filter(Boolean)), box(say("What does what"), buttons()));
          two.style.marginTop = 0; body.appendChild(two);
        } },
      apps: { title: function () { return say("More apps from us"); }, note: function () { return say("Levels you buy work here and in TikNova with the same code. A membership works in all four apps."); },
        make: function () {
          const all = el("div", "apps", "");
          [["tiknova", "TikNova", "/static/icon-96.png", say("The app for your TikTok LIVE: overlays, sounds, games and a companion. Your viewers play VacuumAdventure along with gifts and likes. Free.")],
            ["controltogether", "ControlTogether", "/static/img/apps/controltogether.svg", say("Play your PlayStation, Xbox or computer games together with friends, from anywhere.")],
            ["cryptopad", "CryptoPad", "/static/img/apps/cryptopad.svg", say("Shows your controller live in OBS, every button and stick.")]].forEach(function (app) {
            const one = el("div", "app", ""), logo = document.createElement("img"), name = el("b", "", app[1]), go = button("", "app-" + app[0], function () { visit(app[0], ""); }); logo.src = app[2]; logo.alt = ""; name.dataset.notranslate = ""; go.textContent = say("Have a look in the browser");
            one.append(logo, name, el("p", "", app[3]), go); all.appendChild(one);
          });
          body.appendChild(all);
        } },
    };
    if (ALONE.crowd) Object.assign(PAGES, ALONE.crowd.pages({ body: body, el: el, row: row, flip: flip, few: few, box: box, button: button, wide: wide, leads: leads, update: update, news: news, visit: visit, writes: writes, set: set, rules: rules, effects: effects,
      turn: function (name, about) { turn(name, about); }, back: function () { back(); }, at: function () { return here() ? here().name : ""; }, state: function () { return state; }, hide: function () { menu.hide(); }, again: function (key) { refresh(); lay(key, true); } }));
    /** What each button does, with the names of the controller that is there, or with the keys. */
    function buttons() {
      const by = function (keys, fingers, remote) { return !DEVICE ? keys : DEVICE === "tv" ? remote || "" : fingers || ""; };      // what somebody has in hand who has no controller
      const rows = [[say("Drive"), function (p) { return p ? say("Left stick") + ", " + p.name("trigger_right") + ", " + p.name("trigger_left") : by("W A S D", say("Left thumb"), say("Arrows")); }], [$("meter-word").textContent, function (p) { return p ? p.name("south") : by(say("Space"), say("The large button"), "OK"); }],
        [say("Turn the camera"), function (p) { return p ? say("Right stick") : by(say("Drag with the mouse"), say("Drag with one finger")); }], [say("Closer and further away"), function (p) { return p ? p.name("shoulder_right") + ", " + p.name("shoulder_left") : by(say("Mouse wheel"), say("Two fingers")); }],
        [say("Another camera"), function (p) { return p ? p.name("west") : by("C", say("The button with the camera")); }], [say("Auto mode"), function (p) { return p ? p.name("north") : by("Q"); }], [say("Music on and off"), function (p) { return p ? p.name("back") : by("M"); }],
        [say("Hide everything"), function (p) { return p ? p.name("east") : by("H"); }], [say("Pause and menu"), function (p) { return p ? p.name("start") : by("Esc", say("The button at the top"), say("Back")); }]];
      return rows.map(function (one) { const line = row({}, "", one[0]), key = el("small", "", ""); line.style.minHeight = "2.9rem"; update(function () { const pad = page.pad(); key.textContent = one[1](pad && pad.pad ? pad : null); line.hidden = !key.textContent; }); line.appendChild(key); return line; });
    }
    let tongue = "", asked = null;
    const tongues = function () { return asked = asked || fetch("/api/i18n").then(function (answer) { return answer.json(); }).then(function (told) { const now = told.languages.find(function (one) { return one.code === told.language; }); tongue = now ? now.name : ""; redraw(); return told; }); };

    // What stands under the last line of a long page would never be seen by somebody without a mouse: nothing there can be chosen, so nothing leads there.
    let touched = -1e9; body.addEventListener("pointerdown", function () { touched = performance.now(); }, true);
    body.addEventListener("focusin", function (event) {
      if (performance.now() - touched < 500) return; const low = function (one) { return one.getBoundingClientRect().bottom; }, end = low(event.target) + 4;      // with a mouse the page must not move away under the click
      if (Array.from(body.querySelectorAll("button")).every(function (one) { return low(one) <= end; })) body.scrollTop = body.scrollHeight;
    });

    // ── From one page to the next ──
    const here = function () { return way[way.length - 1] || null; };
    const redraw = function () { drawn.forEach(function (run) { run(); }); };
    if (ALONE.streams) ALONE.streams.changed = redraw;             // also when one of the windows is closed by hand
    menu.refused = function (why) { if (menu.open && here() && here().name === "streams") news(why, true); };
    /** The button a page begins with. */
    const begins = function () { const at = here(), what = at && PAGES[at.name]; return what && what.first ? what.first(at.about) : ""; };
    let astray = "";                                              // the button the focus has fallen to because the one the page begins with is not there yet: a level is still on its way
    const focus = function (key, first) {                        // first: where the page begins, if there is no such button any more
      const line = here() && body.querySelector("input"); if (line && !key) { if (!spells()) { line.focus(); return; } key = body.querySelector(".letters button").dataset.key; }      // a page to write on
      const all = Array.from((here() ? $("menu-page") : lines).querySelectorAll("button")), named = function (key) { return all.find(function (b) { return b.dataset.key === key; }); }, one = key && named(key) || first && named(first), other = one || (here() ? body.querySelector("button") || $("menu-back") : LINES[chosen].button);
      astray = !one && body.contains(other) ? other.dataset.key : ""; other.focus();
    };
    function turn(name, about) { if (state && places) { news(""); if (home && (name === "levels" || name === "shop")) ALONE.trade("look"); way.push({ name: name, about: about, from: document.activeElement && document.activeElement.dataset.key }); lay(); } }
    function back() {
      const last = way.pop(); news(""); if (last && PAGES[last.name].left) PAGES[last.name].left();
      if (!last) { if (built && !gone) menu.hide(); return; }      // from the start screen back into the round, once there is one to go back to
      lay(last.from);
    }
    /** Draw what is to be seen now: the start screen, or the page the player has come to. */
    function lay(key, again) {                                   // again: it is seen already, and only something in it is different now
      const at = here(), what = at && PAGES[at.name], top = body.scrollTop, under = moving && moving.dataset.key; drawn = [];
      still(); if (near) near.disconnect();                        // nobody waits any longer for the tiles of before
      root.classList.toggle("page", !!at); $("menu-main").hidden = !!at; $("menu-page").hidden = !at; body.replaceChildren();
      if (at) {
        const sheet = $("menu-page"); if (!again) { sheet.style.animation = "none"; void sheet.offsetWidth; sheet.style.animation = ""; }
        sheet.querySelector("h2").textContent = what.title(at.about); sheet.querySelector("header p").textContent = what.note(at.about);
        what.make(at.about); body.scrollTop = again ? top : 0;
        if (at.name === "settings") tongues();
      }
      seenAs = sells();
      refresh();
      focus(again && key === astray ? "" : key, begins());      // whoever has gone on from there stays where they are
      steer(!again);
      if (again && !focused) { body.scrollTop = top; move(Array.from(body.querySelectorAll(".tile")).find(function (tile) { return tile.dataset.key === under; }) || null); }      // the mouse still lies there: the shelf does not run away under it to where the focus is
    }
    /** What the page that is seen shows of the levels that are sold, to tell whether it has to be drawn anew. */
    function sells() { const at = here(), what = at && PAGES[at.name]; return what && what.sells ? JSON.stringify(what.sells(at.about)) : ""; }
    ALONE.changed = function () {
      if (gone) return;
      refresh(); if (!menu.open || sells() === seenAs) return;
      const now = document.activeElement; lay(now && now.dataset.key, true);
    };
    if (ALONE.viewers) ALONE.viewers.changed = function () { ALONE.changed(); };
    if (ALONE.updates) ALONE.updates.changed = function () { corner(); ALONE.changed(); };
    /** From a button to the next one that way, for the keys and the controller. The page of a level has two columns, and their buttons do not stand in the same rows: the pictures
        lie lower than the sizes. So at the end of a row it goes on to the other column, and from the button above the page down to where the page begins, not to the pictures.
        In a tall window one column stands below the other: down from the pictures come the sizes, though the foot of the page may lie nearer to the first of them. */
    const beside = function (among, now, x, y) {
      const next = PAD.beside(among, now, x, y), level = body.querySelector(".level"), one = level && level.firstChild, two = level && level.lastChild;
      if (!level) return next;
      if (one.getBoundingClientRect().left === two.getBoundingClientRect().left) return y > 0 && one.contains(now) && !one.contains(next) && two.querySelector("button") || next;
      const first = two.querySelector('[data-key="' + begins() + '"]');
      if (y > 0 && now === $("menu-back")) return first || next;
      return next || (x < 0 && two.contains(now) ? Array.from(one.querySelectorAll("button")).pop() : x > 0 && one.contains(now) ? first : null);
    };
    /** The controller goes through what is seen now, and begins where the focus is. came: that is where the player has come to with it, and not only something there that is different now. */
    function steer(came) {
      const pad = page.pad(); if (!pad || !menu.open || gone) return; if (held && document.activeElement && document.activeElement.id === "menu-write") focus("");
      let silent = !came && !focused; pad.menu(root, { back: back, beside: beside, moved: function () { if (!silent) comes(); } }); silent = false;      // every step it takes from here on counts
    }
    function refresh() {
      const now = ALONE.now(); if (!now) return;
      state = now.state; places = ALONE.places(); lines_(); redraw();
    }
    function lines_() {
      LINES.forEach(function (line) { line.button.firstChild.textContent = line.word(); line.button.lastChild.textContent = line.note(); line.button.disabled = !!line.off && line.off(); });
      dress(); if (!built && state) $("menu-still").style.backgroundImage = 'url("' + pictured(state.deck) + '")';
    }

    // ── Into the game and back ──
    const remember = function (pages) { sessionStorage.setItem(REMEMBER, JSON.stringify(pages)); };      // null: the round itself
    menu.renew = function () { if (ALONE.left()) return; remember(menu.open ? pages() : null); ALONE.renew(); };
    const pages = function () { const at = way.findIndex(function (one) { return one.about !== undefined; }); return (at < 0 ? way : way.slice(0, at)).map(function (one) { return one.name; }); };      // up to the first one that is about something: the shelf, not the level that was looked at
    ALONE.parting = function () { if (!menu.open && !gone) remember(null); };      // loaded again in the middle of a round, by the player or because a level has got better: it goes on from there
    /** A round somewhere else, or in another size. */
    function play(deck, size) { const other = size !== state.size; take(ALONE.play(deck, size), other); }
    function take(answer, other) {
      if (!answer || !answer.success) return;
      if (!page.ready() || other && !home) { remember(null); ALONE.renew(); return; }      // it is still being built, or the whole station has another size now: the page begins anew with it
      const now = page.state(); if (now && now.seed === answer.state.seed) menu.hide(); else page.anew(answer.state);
    }
    menu.show = function (name) {
      if (gone) return;
      if (page.WORLD.aside) page.WORLD.aside();
      const was = menu.open; menu.open = true; clearTimeout(flown); way.length = 0; root.hidden = false; root.classList.remove("leaving"); stage.classList.add("menu"); quiet();
      if (!was) { ALONE.save(); page.rests(true); choose(0); }
      if (name && state) { way.push({ name: name }); if (home && name === "levels") ALONE.trade("look"); }
      lay(); aim();
    };
    menu.hide = function () {
      if (!menu.open) return;
      still(); menu.open = false; root.classList.add("leaving"); flown = setTimeout(function () { root.hidden = true; }, 300); stage.classList.remove("menu"); look(null);
      page.rests(false);
      if (!page.ready()) return;                                  // the loading screen is there now
      if (page.state().phase === "won") card(); else welcome();
    };
    /** The round goes on, or begins: how one drives is said for a while. */
    let greeted = "";
    function welcome() {
      const now = page.state(), key = now.round + ":" + now.seed;
      if (greeted !== key && !now.begun) page.line(page.WORLD.opened(titled(now.deck)), "#c7d2fe");
      greeted = key; hints();
    }
    function hints() { clearTimeout(hinted); stage.classList.remove("known"); hinted = setTimeout(function () { stage.classList.add("known"); }, HINTS_MS); }
    menu.start = function () { if (gone) return; if (stage.classList.contains("garage")) { page.WORLD.workshop(false); return; } if (menu.open) { if (here()) { way.length = 0; lay(); } else back(); } else menu.show(""); };
    menu.built = function () {
      built = true; root.classList.add("built"); refresh();
      if (menu.open) { page.rests(true); steer(); aim(); } else if (page.state().phase === "won") card(); else welcome();
    };
    menu.away = function (on) { if (gone === on) return; gone = on; if (on) { still(); root.hidden = true; stage.classList.remove("menu"); } else if (menu.open) { root.hidden = false; stage.classList.add("menu"); } };
    menu.paint = function () { refresh(); };
    const full = function () { window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyF", key: "f", bubbles: true })); };      // static/js/play.js knows how, in a window and in a browser

    // ── The place behind it: seen from low above the floor, the robot at the right, where no words are ──
    const live = function () { return home ? window.HOME && HOME.live : window.SHINE && SHINE.live; };
    const look = function (where) { const now = live(); if (now) now.look = where; };
    function aim() {
      const now = built && live(), it = now && now.rider, world = now && (home ? now.place && now.place.world : now.world);
      if (!it || !world) return;
      const room = function (a, most) { let far = 1.6; while (far < most && P3.gap(world, it.x + Math.sin(a) * far, it.z + Math.cos(a) * far) > 0.5) far += 0.4; return far; };
      let best = -1e9; view = null;
      for (let n = 0; n < 24; n++) { const a = it.heading + n / 24 * TAU, far = room(a, 8), behind = room(a + Math.PI, 20), good = far * 0.9 + behind * 0.35 + Math.cos(a - it.heading) * 1.4; if (good > best) { best = good; view = { a: a, far: Math.max(2.6, far - 0.6), x: it.x, y: it.y || 0, z: it.z }; } }
      fly();
    }
    function fly() {
      if (!menu.open || !view) return;
      const now = live(), camera = now && (now.camera || now.kit && now.kit.camera), slow = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.sin(performance.now() / 9000) * 0.07, a = view.a + slow;
      const high = Math.tan((camera && camera.fov || 50) * Math.PI / 360), wide = high * (camera && camera.aspect || innerWidth / innerHeight), tall = innerHeight > innerWidth, aside = tall ? 0 : 0.42 * wide * view.far, below = (tall ? 0.56 : 0.2) * high * view.far;
      const right = [Math.cos(a), -Math.sin(a)];                  // seen from where the camera stands: what is to its right
      look([view.x + Math.sin(a) * view.far, view.y + 1 + view.far * 0.3, view.z + Math.cos(a) * view.far, view.x - right[0] * aside, view.y + 0.4 + below, view.z - right[1] * aside]);
      requestAnimationFrame(fly);
    }

    // ── While somebody plays alone ──
    // What happens is called by its name: there is nobody who has sent it.
    const told = page.WORDS_OF.told, own = page.WORDS_OF.said;
    const nobody = function (key) { return !connected() && key !== "pulse"; };
    if (told) page.WORDS_OF.told = function (deck, key) { return nobody(key) ? "" : told(deck, key); };
    if (own) Object.keys(own).forEach(function (key) { const words = own[key]; Object.defineProperty(own, key, { get: function () { return nobody(key) ? "" : words; } }); });
    const said = $("soon").querySelector("div > span");           // the drawing beside it is made of a span as well
    page.copied("soon");                                           // a picture for a stream may still show what this page announced before it was loaded anew
    function boxes(effect, words, ms) {
      const what = effects()[effect]; clearTimeout(boxed);
      $("soon").firstElementChild.replaceChildren(TN.art(what[1], 64)); $("soon").querySelector("b").textContent = what[0]; said.textContent = words;
      $("soon").hidden = false; boxed = setTimeout(quiet, ms); page.copied("soon");
    }
    function quiet() { clearTimeout(boxed); clearInterval(counts); if ($("soon").hidden) return; $("soon").hidden = true; page.copied("soon"); }
    /** In three seconds there will be trouble: time enough to look where it comes from. */
    menu.soon = function (effect) {
      let left = SOON; const words = function () { return say(TN.plural(left, "in {0} second", "in {0} seconds"), [left]); };
      clearInterval(counts); boxes(effect, words(), (SOON + 1) * 1000); SFX.sample("tick-1", { gain: 0.5 });
      counts = setInterval(function () { left -= 1; if (left > 0) { said.textContent = words(); page.copied("soon"); } else clearInterval(counts); }, 1000);
    };
    menu.happens = function (data) {
      if (data.who || connected()) return;
      const help = rules.helps.includes(data.effect) || data.effect === rules.peak; if (!help && !rules.troubles.includes(data.effect)) return;
      clearInterval(counts); boxes(data.effect, help ? say("comes to help you") : say("now"), help ? STAYS_MS.help : STAYS_MS.trouble);
    };

    // ── A place is clean ──
    const go = el("div", "", ""), more = el("div", "", ""); go.id = "card-go";
    [["next", say("Next place"), function () { take(ALONE.next()); }, go], ["again", say("Once more"), function () { play(state.deck, state.size); }, more], ["levels", home ? say("Levels") : say("Decks"), function () { menu.show("levels"); }, more], ["menu", say("Menu"), function () { menu.show(""); }, more]].forEach(function (one) { const b = button("", "card-" + one[0], one[2]); b.textContent = one[1]; one[3].appendChild(b); });
    go.appendChild(more); $("card").appendChild(go);
    menu.waits = function () { const now = page.state(); return !connected() && !(now && now.autopilot); };
    menu.won = function () { quiet(); setTimeout(card, CARD_MS); };
    function card() {
      const now = page.state(), pad = page.pad(); if (menu.open || gone || !now || now.phase !== "won") return;
      go.querySelector("button").focus({ preventScroll: true });
      if (pad) pad.menu(go, { back: function () { menu.show(""); } });
    }

    // ── The hints at the bottom ──
    const key = function (name, word) { const one = el("span", "key", ""); one.append(el("kbd", "", name), word); return one; };
    menu.guide = function (used) {                                // called again whenever the player takes something else in the hand
      const pad = page.pad(), it = pad && pad.pad, by = function (b, k) { return used ? pad.name(b) : k; };
      if (had && !it && !menu.open && held) menu.show("");       // the controller they play with has gone: nothing happens to the robot until they are back
      const taken = !!used && !held; held = !!used; had = had || !!it;
      const tv = DEVICE === "tv", breath = $("meter-word").textContent;
      if (menu.touch) { menu.touch.join(); menu.touch.guide(); }
      stage.classList.toggle("fingers", !!menu.touch && menu.touch.on);      // nothing is said about keys then: what they press is there to be seen
      $("howto").replaceChildren.apply($("howto"), tv && !used ? [key(say("Arrows"), say("drive")), key("OK", breath), key(say("Back"), say("pause"))]
        : [key(used ? say("Left stick") : "W A S D", say("drive")), key(by("south", say("Space")), breath), key(by("north", "Q"), say("auto mode")), key(by("east", "H"), say("hide everything")), key(by("start", "Esc"), say("pause"))]);
      $("menu-keys").replaceChildren(key(by("south", tv ? "OK" : say("Enter")), say("Choose")), key(by("east", tv ? say("Back") : "Esc"), tv && !used ? "" : say("Back")));
      hints(); lines_(); redraw(); steer(taken);
    };
    if (ALONE.updates) $("menu-more").appendChild(button("fresh", "newer", function () { turn("updates"); }));
    /** A newer version is shown where it is seen without looking for it, and is in nobody's way there. */
    function corner() { const one = $("menu-more").querySelector(".fresh"); if (one) { one.textContent = ALONE.updates.corner(); one.hidden = !one.textContent; } }
    corner();
    [["apps", say("More apps from us"), function () { turn("apps"); }], ["quit", say("Quit"), function () { ALONE.quit().then(function () { still(); page.rests(true); gone = true; document.body.appendChild(el("p", "goodbye", say("The game has ended. You can close this window."))); }); }]].forEach(function (one) { const b = button("", one[0], one[2]); b.textContent = one[1]; $("menu-more").appendChild(b); });
    $("menu-back").innerHTML = ARROW; $("menu-back").setAttribute("aria-label", say("Back")); $("menu-back").dataset.key = "back"; $("menu-back").addEventListener("click", back);

    // While the menu is open its keys are its own, and so are those of the winners' card. F still fills the screen.
    window.addEventListener("keydown", function (event) {
      const winners = !menu.open && stage.classList.contains("over") && go.contains(document.activeElement);
      if (!gone && menu.open && document.activeElement && document.activeElement.id === "menu-write") {      // the letters belong to the line that is written in
        if (event.code === "Enter" || event.code === "NumpadEnter" || event.code === "ArrowDown" || event.code === "ArrowUp") { event.preventDefault(); event.stopImmediatePropagation(); if (event.code === "ArrowUp") $("menu-back").focus(); else if (event.code === "ArrowDown") focus("send"); else if (!event.repeat) body.querySelector('[data-key="send"]').click(); return; }
        if (event.code !== "Escape" || event.ctrlKey || event.metaKey || event.altKey) { event.stopImmediatePropagation(); return; }
      }
      if (event.ctrlKey || event.metaKey || event.altKey || gone) return;
      focused = true;                                             // also Tab, with which the browser itself goes on, and L, which leads from the round to the shelf
      if (!menu.open && event.code === "Escape" && !stage.classList.contains("garage")) { event.preventDefault(); event.stopImmediatePropagation(); if (!event.repeat) menu.show(""); return; }
      if (!menu.open && !winners || event.code === "KeyF" || event.code === "Tab" || event.key === "Shift") return;
      const step = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] }[event.code], pad = page.pad();
      event.stopImmediatePropagation(); if (pad) pad.leave();
      if (event.code === "Escape") { event.preventDefault(); if (!event.repeat) back(); return; }
      const among = winners ? go : root, lost = !among.contains(document.activeElement) || document.activeElement === root;
      if (lost && !here() && LINES[chosen].button !== document.activeElement) LINES[chosen].button.focus({ preventScroll: true });      // somebody has clicked beside it, or another window was in front: it goes on from the line that shines
      if (!step) { if (event.repeat) event.preventDefault(); return; }      // Enter and Space press the button the focus is on, as everywhere; held down they press only once
      event.preventDefault();
      if (lost && here()) { focus("", begins()); return; }
      const at = document.activeElement;
      const next = beside(among, at, step[0], step[1]); if (next) next.focus();
    }, true);

    // ── On a phone, a tablet or a TV ──
    if (DEVICE) {
      const home_ = home ? say("Tap the screen quickly to pull it out") : say("Tap the screen quickly to free them");
      if (DEVICE === "tv") {
        menu.key = "OK";                                           // what stands beside the meter instead of the space bar
        page.WORLD.hammer = page.WORLD.hammers.replace("{0}", "OK");
        window.addEventListener("keydown", function (event) { const pad = page.pad(); if (event.code === "Enter" && !event.repeat && !menu.open && !gone && !go.contains(document.activeElement) && pad && pad.press) { event.preventDefault(); pad.press("south"); } });      // the middle of the remote control
      } else { page.WORLD.hammer = home_; menu.touch = ALONE.touch(page, menu); }
      /** The button of the device that leads back: out of a page, out of the round, and from the start screen out of the game. */
      ALONE.back = function () { if (gone) return; if (!menu.open) menu.start(); else if (here()) back(); else SHELL.send("aside"); };
      /** Another app is in front now. */
      ALONE.rest = function () { if (menu.touch) menu.touch.rest(); if (!menu.open && built && !gone && !stage.classList.contains("over")) menu.show(""); ALONE.save(); };
    }

    // ── At first ──
    let from = null; try { const kept = sessionStorage.getItem(REMEMBER); sessionStorage.removeItem(REMEMBER); if (kept) from = { pages: JSON.parse(kept) }; } catch (error) { from = null; }
    if (from && !from.pages) { menu.open = false; root.hidden = true; } else { stage.classList.add("menu"); choose(0); LINES.forEach(function (line) { line.button.firstChild.textContent = line.word(); }); LINES[0].button.focus({ preventScroll: true }); }
    ALONE.sit().then(function (answer) {
      if (!answer.success || !answer.granted) return;              // the page asks again, and says why it does not play
      if (menu.open && from) from.pages.forEach(function (name) { way.push({ name: name }); });
      refresh(); if (menu.open) lay();
    });
    return menu;
  };
})();
