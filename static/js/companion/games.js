/* The Companion, area Games: starts a game on the computer, and says which level of VacuumAdventure or Station Shine comes next.
   The names of the levels stand in the page (companion.html); one that is newer than the app brings its own. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const WORLDS = ["home", "shine"], playable = (document.documentElement.dataset.playable || "").split(" ");
  const names = {};
  document.querySelectorAll("#names [data-world]").forEach(function (node) { names[node.dataset.world + "/" + node.dataset.deck] = [node.children[0].textContent, node.children[1].textContent]; });

  CP.area("games", say("Games"), "gamepad", function (area) {
    let shown = "home", games = [], running = null, remembered = [], shape = "";
    const states = {}, places = {};
    area.box.classList.add("scroll");
    const tabs = CP.choice([["home", "VacuumAdventure"], ["shine", "Station Shine"], ["arcade", say("Arcade")]], shown, function (key) { shown = key; paint(); area.seen(); });
    const now = CP.box("playing"), later = CP.box("card later"), shapes = CP.box("shapes"), levels = CP.box("levels"), list = CP.box("arcade");
    tabs.classList.add("tabs");
    area.box.append(tabs, now, later, shapes, levels, list);

    const nameOf = function (id, deck) { const place = (places[id] || []).find(function (one) { return one.deck === deck; }), known = names[id + "/" + deck]; return (place && place.name) || (known && known[0]) || deck; };
    const pictureOf = function (id, deck) { const place = (places[id] || []).find(function (one) { return one.deck === deck; }); return place ? place.picture : ""; };
    const gameName = function (key) { const game = games.find(function (one) { return one.key === key; }); return game ? game.name : key; };
    const back = function (node, picture) { node.style.backgroundImage = picture ? 'url("' + picture + '")' : ""; };

    // ── Opening a game on the computer ─────────────────────────────────────
    const TOLD = { app: say("The game is open on the computer."), browser: say("The game is open in the browser of the computer."), elsewhere: say("The game is open already, in your browser or in OBS.") };
    async function show(id) {
      const result = await CP.post("/api/play/open", { game: id, shape: states[id] && states[id].open ? "front" : shape || (remembered.includes(id) ? "last" : "landscape") });
      if (result.success !== false) CP.word(TOLD[result.window] || TOLD.app);
      return result;
    }
    /** On first, if it is off: only a game that is on takes gifts. The others go off by themselves, one runs at a time. */
    async function on(id) {
      if (running && running.key === id) return {};
      const result = await CP.post("/api/" + id + "/config", { enabled: true });
      if (result.success !== false) running = { key: id, name: gameName(id) };
      return result;
    }
    async function start(id, deck) {
      let result = await on(id);
      if (result.success === false) return result;
      if (deck) {
        result = await CP.post("/api/" + id + "/play", { deck: deck });
        if (result.success === false) return result;
        states[id] = result.state;
      }
      result = await show(id);
      setTimeout(look, 1500);                               // by then the window has said that it is there
      return result;
    }
    async function then(id, deck) {
      const result = await CP.post("/api/" + id + "/then", { deck: deck });
      if (result.success !== false) { states[id] = result.state; paint(); if (deck) CP.word(say("Next: {0}", [nameOf(id, deck)])); }
      return result;
    }

    // ── A game with levels ─────────────────────────────────────────────────
    function paintWorld(id) {
      const state = states[id];
      if (!state) return;
      const here = state.deck, won = state.phase === "won", is = state.enabled && state.open, begun = state.begun && !won;
      const clean = state.total ? Math.max(0, state.total - state.dirt) * 100 / state.total : 0, fill = el("i");
      fill.style.width = (won ? 100 : begun ? clean : 0) + "%";
      const words = CP.box("words", el("span", "kicker" + (is ? " live" : ""), won ? say("Done") : is ? say("Playing now") : begun ? say("Started") : say("Ready")), el("b", "", nameOf(id, here)),
        el("span", "note", won ? say("Everything is clean") : begun ? say("{0}% clean · {1}", [Math.floor(clean), CP.length(state.elapsed)]) : !is ? say("The game opens on the computer.") : ""), CP.box("line", fill));
      const keys = CP.box("keys", CP.button(is ? say("To the game") : begun ? say("Play on") : say("Start playing"), function () { return start(id); }, "main", is ? "" : "play"));
      if (is && state.ready) keys.append(CP.button(id === "home" ? say("Deep breath") : say("Pulse"), function () { return CP.post("/api/" + id + "/pulse"); }));
      if (begun && is) keys.append(CP.careful(say("On to the next level"), async function () { const result = await CP.post("/api/" + id + "/new"); load(id); return result; }));
      now.replaceChildren(words, keys);
      back(now, pictureOf(id, here));

      const next = state.next || (state.after === "same" ? state.stay || here : ""), picture = el("div", "small-picture");
      if (next) back(picture, pictureOf(id, next)); else picture.append(TN.art(state.after === "vote" ? "chat" : "luckydie", 34));
      later.replaceChildren(picture, CP.box("words", el("span", "kicker", say("After that")), el("b", "", next ? nameOf(id, next) : state.after === "vote" ? say("The chat votes") : say("A random level")),
        el("span", "under", state.next ? say("As soon as this round is won.") : say("Touch a level to choose another one."))), ...(state.next ? [CP.icon("close", say("Do not play it next"), function () { return then(id, ""); })] : []));

      const known = (places[id] || []).map(function (place) { return place.deck; }).join() + "|" + here + "|" + next + "|" + is;
      if (levels.dataset.drawn === id + known) return;      // tiles that are made anew would swallow the tap
      levels.dataset.drawn = id + known;
      levels.replaceChildren(...(places[id] || []).map(function (place) {
        const tile = el("button", "level"), mark = place.deck === here ? (is ? say("Playing now") : say("Ready")) : place.deck === next ? say("Next") : "";
        tile.type = "button";
        back(tile, place.picture);
        tile.append(el("b", "", nameOf(id, place.deck)));
        if (mark) tile.append(el("i", place.deck === here ? "here" : "", mark));
        tile.addEventListener("click", function () { choose(id, place); });
        return tile;
      }));
    }
    function choose(id, place) {
      const state = states[id], here = state.deck === place.deck, over = state.begun && state.phase === "play" && !here, picture = el("div", "level wide"), known = names[id + "/" + place.deck];
      back(picture, place.picture);
      const inside = [picture];
      if (known) inside.push(el("p", "", known[1]));
      if (over) inside.push(el("p", "hint", say("Running now: {0}. If you play here now, that round is over and does not count.", [nameOf(id, state.deck)])));
      const close = function (run) { return async function () { const result = await run(); if (result.success !== false) CP.unsheet(); return result; }; };
      const play = close(function () { return start(id, here && state.begun ? "" : place.deck); });
      inside.push(over ? CP.careful(say("Play here now"), play, "main", "play") : CP.button(here && state.begun ? say("Play on") : say("Play here now"), play, "main", "play"));
      inside.push(state.next === place.deck ? CP.button(say("Do not play it next"), close(function () { return then(id, ""); })) : CP.button(here ? say("Once more after this round") : say("Play it next"), close(function () { return then(id, place.deck); })));
      CP.sheet(nameOf(id, place.deck), inside);
    }

    // ── The Arcade ─────────────────────────────────────────────────────────
    function paintArcade() {
      const all = games.filter(function (game) { return !WORLDS.includes(game.key); }), drawn = all.map(function (game) { return game.key; }).join() + "|" + (running ? running.key : "");
      if (list.dataset.drawn === drawn) return;
      list.dataset.drawn = drawn;
      list.replaceChildren(el("p", "hint", say("One game runs at a time. It is seen in its overlay.")), ...all.map(function (game) {
        const is = running && running.key === game.key, row = CP.box("row" + (is ? " on" : ""), el("b", "", game.name));
        if (is && playable.includes(game.key)) row.append(CP.button(say("Open"), function () { return show(game.key); }, "small main"));
        row.append(CP.button(is ? say("Stop") : say("Start"), async function () { const result = await CP.post("/api/" + game.key + "/config", { enabled: !is }); if (result.success !== false) loadArcade(); return result; }, "small" + (is ? " bad" : "")));
        return row;
      }));
    }

    function paint() {
      const world = shown !== "arcade";
      [now, later, levels].forEach(function (box) { box.hidden = !world || !states[shown]; });
      shapes.hidden = !world || !states[shown] || states[shown].open;
      list.hidden = world;
      if (world) paintWorld(shown); else paintArcade();
    }
    const shapeChoice = function () {
      const known = remembered.includes(shown), entries = [["landscape", say("Wide window")], ["portrait", say("Tall window")]];
      if (known) entries.unshift(["last", say("Window as last time")]);
      if (!shape || (shape === "last" && !known)) shape = entries[0][0];
      shapes.replaceChildren(CP.choice(entries, shape, function (value) { shape = value; }));
    };
    async function load(id) {
      const [state, where] = await Promise.all([CP.get("/api/" + id), CP.get("/api/" + id + "/places")]);
      if (state.success) states[id] = state.state;
      if (where.success) places[id] = where.places;
      if (shown === id) { shapeChoice(); paint(); }
    }
    /** How the round stands: only the game's own window knows, and it tells the server, not the pages. */
    async function look() {
      const id = shown;
      if (id === "arcade" || !area.open || document.hidden || !TN.socket.connected) return;
      const answer = await CP.get("/api/" + id);
      if (answer.success) { states[id] = answer.state; if (shown === id) paint(); }
    }
    async function loadArcade() {
      const data = await CP.get("/api/arcade");
      if (!data.success) return;
      games = data.games; running = data.running;
      CP.arcadeRuns(running);
      paint();
    }
    async function loadAll() {
      const window_ = await CP.get("/api/play");
      if (window_.success) remembered = window_.remembered;
      await Promise.all([loadArcade(), load("home"), load("shine")]);
    }
    area.seen = function () { if (shown === "arcade") loadArcade(); else load(shown); };
    TN.sync(loadAll);
    TN.on("arcade_changed", loadArcade);
    TN.on("setup_loaded", loadAll);
    TN.on("home_levels_updated", function () { load("home"); });
    WORLDS.forEach(function (id) {
      TN.on(id + "_updated", function (data) { states[id] = data.state; if (shown === id && area.open) paint(); });
    });
    setInterval(look, 4000);
  });
})();
