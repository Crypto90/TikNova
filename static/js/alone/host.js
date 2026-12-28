/* VacuumAdventure as a game of its own: what stands where TikNova's server stands otherwise.

   The rules (static/js/played.js) run here, in the page. This file gives them a clock, a place for what is kept and the levels that are
   open, and it speaks to the window of the game (templates/overlays/_world.html) as the server would:

     ALONE.server(WORLD)   { session, on, choose, places }
     ALONE.sit()                     resolves with the state once this page plays
     ALONE.play(deck, size)          a round there, in this size; ALONE.next() the round after one that is won. Both give { success, state }
     ALONE.now(), ALONE.places()     how it stands; the places that are open, with the times of all of them
     ALONE.quit()                    the player has had enough
     ALONE.go(address)               to another page of the game, with everything kept; ALONE.renew() loads this one again
     ALONE.left()                    this page has said goodbye: another one is on its way, or the game is over
     ALONE.ask(what, data)           one of the things the program does for the page (tiknova/alone.py)
     ALONE.told                      what the program said when this page got the seat: { window, version, phone: "" on a computer }
     ALONE.world()                   "home" or "shine"
     ALONE.connected()               is a chat there that plays along (static/js/alone/audience.js knows whose it is)
     ALONE.kept(name), .keep(name, value)   what another part of the page wants to find again (twitch.js)
     ALONE.shop()                    the levels that are sold: which are the player's, what the others cost, what is being downloaded (levels.public
                                     in tiknova/levels.py); null in Station Shine, where nothing is sold
     ALONE.trade(action, data)       redeem { code }, choose { level }, lost { email }, refresh, release, look: what the shop is asked for. The
                                     answer has { success, error, got }, and by then ALONE.shop() is as it is now
     ALONE.parting                   and one here: the page is being closed or loaded again, and nobody has asked for it through ALONE.go
     ALONE.changed                   the start screen puts a function here: something about the levels is different

   What it asks of the program is little: a seat (one window plays at a time), and what was kept. On a phone static/js/alone/phone.js answers. */
(function () {
  "use strict";
  const ALONE = window.ALONE = { told: {} }, copy = function (value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); };
  const page = Math.random().toString(36).slice(2, 12) + Date.now().toString(36), before = sessionStorage.getItem("alone_page") || "";      // the page that was here until now: its seat is free, even if its last word is still on its way
  const HERE_MS = 2000, AGAIN_MS = 1500, TICK_MS = 250, BEACON_MOST = 60000;      // a browser takes no more than that from a page that is being closed
  sessionStorage.setItem("alone_page", page);
  const ask = ALONE.ask = function (what, data) {
    return fetch("/api/alone/" + what, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ page: page }, data)) })
      .then(function (response) { return response.json(); }).catch(function () { return { success: false }; });
  };

  // ── What is kept: at hand here, and written down by the program ──
  let kept = {}, waiting = {}, flying = [], sending = null, left = false;      // flying: said to the program, and not confirmed yet
  const store = {
    get: function (name) { return name in kept ? copy(kept[name]) : null; },
    set: function (name, value) { kept[name] = copy(value); waiting[name] = true; if (!left) send(); },
  };
  ALONE.kept = store.get; ALONE.keep = store.set;
  /** One after the other, and always the newest: what is said twice while the program writes is written once. */
  function send() {
    if (!sending) sending = Promise.resolve().then(async function () {
      while (Object.keys(waiting).length && !left) {
        const names = flying = Object.keys(waiting), what = {}; names.forEach(function (name) { what[name] = kept[name]; }); waiting = {};
        const fine = (await ask("keep", { kept: what })).success; flying = [];
        if (fine) continue;
        names.forEach(function (name) { waiting[name] = true; });
        await new Promise(function (later) { setTimeout(later, AGAIN_MS); });
      }
    }).finally(function () { sending = null; });
    return sending;
  }

  // ── The game ──
  let game = null, world = null, levels = null, calm = false;
  const heard = {};
  const tell = function (name, data) {
    const said = copy(data);
    if (calm) return;
    Promise.resolve().then(function () { (heard[name] || []).forEach(function (run) { run(said); }); });      // never in the middle of an answer
  };
  ALONE.connected = function () { return ALONE.viewers.there(); };
  ALONE.world = function () { return world.key; };

  // ── The levels that are sold ──
  ALONE.shop = function () { return levels && world.key === "home" ? levels.shop : null; };
  const cards = {}, asked = {};                                    // what the newer places say about themselves, as far as the page had to ask for it; and which picture a place had then, which is another one if its pack is
  /** What the page does not know of a place: nothing if the game was made with it, for then it has no name here. The first of the newer ones have their card in the
      shop's list. The card of any other is in its pack and is asked for once, when the place is played: until it is here, and also if it never comes, the
      place has only its name, and the gifts are called as everywhere (learn in templates/overlays/_world.html). */
  const about = function (deck) {
    const face = levels.faces[deck];
    if (levels.about[deck] || !face || !face.name) return levels.about[deck] || {};
    if (asked[deck] !== face.picture && levels.open.includes(deck)) {
      asked[deck] = face.picture;
      fetch("/levels/home/" + deck + "/scripts").then(function (answer) { return answer.json(); }).then(function (answer) {
        if (!answer.card || left) return;
        cards[deck] = answer.card; if (game.now().state.deck === deck) game.configure({});      // the window hears of it as of any other change
      }).catch(function () { /* the round goes on without it */ });
    }
    return { card: cards[deck] || { name: face.name, line: "", told: "", gifts: {}, drawings: {} } };
  };
  /** What came about the levels. A phone tells a picture that is in the shop's list only once (known in levels.js), so it is put where the game looks for it. */
  const whole = function (told) { if (told) told.shop.levels.forEach(function (one) { const face = told.faces[one.id]; if (face && !face.picture) face.picture = one.picture; }); return told; };
  let looking = null, more = false;
  /** How it stands with the levels now. While one answer is on its way the next question waits, so that an old answer never comes last. */
  const fresh = function () {
    if (looking) { more = true; return looking; }
    looking = (async function () {
      do {
        more = false; const answer = await ask("levels"); if (!answer.success || left || !game) continue;
        levels = whole(answer.levels); if (ALONE.changed) ALONE.changed();
        Object.keys(cards).forEach(function (deck) { if (levels.faces[deck]) cards[deck].name = levels.faces[deck].name; });      // the website may have had it in the player's language by now
      } while (more && !left);
    })().finally(function () { looking = null; });
    return looking;
  };
  ALONE.trade = async function (action, data) {
    const answer = await fetch("/api/home/levels/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }).then(function (said) { return said.json(); }).catch(function () { return { success: false }; });
    await fresh(); return answer;
  };
  const open = function () {
    const home = world.key === "home", decks = home ? HOME.ORDER : Object.keys(world.places);
    game = PLAYED.open(PLAYED.GAMES[world.key], {
      clock: function () { return Date.now() / 1000; }, random: Math.random, store: store, emit: tell, decks: decks, skins: home ? Object.keys(HOME.SKINS) : [],
      known: function () { return home ? levels.known : decks; }, playable: function () { return home ? levels.open : decks; },
      about: function (deck) { return home ? about(deck) : {}; }, face: function (deck) { return home ? levels.faces[deck] || {} : { picture: "/static/img/decks/" + deck + ".webp" }; },
      asks: function () { return false; }, connected: ALONE.connected, avatar: ALONE.viewers.avatar, gift: ALONE.viewers.gift, joined: ALONE.viewers.joined, rows: function () { return ALONE.viewers.rows(PLAYED.GAMES[world.key]); }, currency: function () { return ""; }, earn: function () {}, alone: true,
    });
    setInterval(function () { game.tick(); }, TICK_MS);
    setInterval(function () { if (!left) ask("here", { known: ALONE.viewers.known() }).then(function (answer) { if (left || !answer.success) return; if (answer.granted) ALONE.viewers.missed(answer.gifts); else { left = true; location.reload(); } }); }, HERE_MS);      // another window plays now: this page says so, and waits for its turn
  };
  let sitting = null;
  /** Ask for the seat. The start screen and the game behind it both do, at the same moment: one question, one answer. */
  const sit = ALONE.sit = function () {
    if (game) return Promise.resolve(copy(game.post("seat", { page: page })));
    if (!sitting) sitting = seated().finally(function () { sitting = null; });
    return sitting;
  };
  const seated = async function () {
    const answer = await ask("seat", { before: before });
    if (!answer.success || !answer.granted) return { success: answer.success, granted: false };
    kept = answer.kept; levels = whole(answer.levels); ALONE.told = { window: answer.window, version: answer.version, phone: answer.phone || "" };
    ALONE.viewers.begin(answer, world.key); open();
    const said = copy(game.post("seat", { page: page })); ALONE.viewers.plays(game);
    return said;
  };
  const goodbye = function () {                                    // the last word of this page
    if (left || !game) return null;
    left = true; game.save();
    return Object.keys(waiting).concat(flying).reduce(function (all, name) { all[name] = kept[name]; return all; }, {});
  };
  window.addEventListener("pagehide", function () {
    if (!left && game && ALONE.parting) ALONE.parting();
    const last = goodbye(); if (!last) return;
    if (window.PHONE) { PHONE.leave(last); return; }               // static/js/alone/phone.js writes it down at once
    if (!navigator.sendBeacon) return;
    const say = function (what) { const words = JSON.stringify({ page: page, kept: what, known: ALONE.viewers.known() }); return words.length < BEACON_MOST && navigator.sendBeacon("/api/alone/leave", new Blob([words], { type: "application/json" })); };
    if (!say(last)) say({});                                       // too much for it: what was written ten seconds ago stays
  });
  window.addEventListener("pageshow", function (event) { if (event.persisted) location.reload(); });      // brought back from the browser's memory: it has given its seat away
  ALONE.go = async function (address) {
    if (left) return;                                              // it is on its way already
    const last = goodbye();
    if (last) await ask("leave", { kept: last, known: ALONE.viewers.known() });
    if (window.PHONE) PHONE.go(address); else if (address) location.href = address + location.search; else location.reload();      // ?app=1: it is still the window of the program
  };
  ALONE.renew = function () { return ALONE.go(""); };
  ALONE.left = function () { return left; };
  ALONE.save = function () { if (game && !left) game.save(); };
  /** The player has had enough. */
  ALONE.quit = async function () { await ALONE.twitch.close(); const last = goodbye(); if (last) await ask("leave", { kept: last }); return ask("quit"); };
  const quietly = function (action, data) {                        // the window asks for this round itself and builds it from the answer: told once more, it would take the new size for a change in the round that runs
    calm = true;
    try { return copy(game.post(action, Object.assign({ page: page }, data))); } finally { calm = false; }
  };
  ALONE.play = function (deck, size) { return quietly("play", { deck: deck, size: size }); };
  ALONE.next = function () { return quietly("begin"); };
  /** Change the settings. The answer says what was refused, and why. */
  ALONE.choose = function (what) { return copy(game.configure(what)); };
  /** What a made-up viewer does: "chat", "like" or "gift" (static/js/alone/crowd.js). */
  ALONE.play_along = function (what, event) { game[what](event); };
  ALONE.places = function () { return copy(game.places()); };
  ALONE.now = function () { return game && copy(game.now()); };

  /** What the window of a game asks of the server. */
  ALONE.server = function (WORLD) {
    world = WORLD;
    if (world.key === "home") TN.on("home_levels_updated", fresh);      // one has arrived, or the shop has something new
    TN.busy = function () { return Promise.resolve(false); };     // the round is kept: the page may be loaded again at any time (another language)
    return {
      session: function () { return { page: page, post: function (action, data) { return action === "seat" ? sit() : Promise.resolve(game ? copy(game.post(action, Object.assign({ page: page }, data))) : { success: false }); } }; },
      on: function (name, run) { (heard[name] = heard[name] || []).push(run); },
      choose: function (what) { game.configure(what); },
      places: function () { return Promise.resolve(ALONE.places()); },
    };
  };
})();
