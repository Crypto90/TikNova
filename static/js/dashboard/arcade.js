/* Arcade tab: the full-page games (tiknova/titan.py, tiknova/clash.py, tiknova/comet.py, tiknova/treasure.py, tiknova/skyline.py …).
   Every game answers /api/<game>, /api/<game>/config and /api/<game>/<action> and has the same switch, preview,
   link and sound settings, so those are handled once here. A game adds how its state is painted, its test
   buttons and the questions asked before its bigger actions. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, overlayUrl, avatar } = TN;
  const VIEWERS = [["luna", "Luna"], ["max", "Max"], ["mia", "Mia"], ["yuki", "Yuki"], ["sunny", "Sunny"], ["jonas", "Jonas"], ["amira", "Amira"], ["pixel_pete", "Pixel Pete"]];
  const known = {};                                             // per game: its settings as stored
  let current = "titan", listening = false, turn = 0, timer = 0;
  const panel = function (id) { return $('[data-arcade="' + id + '"]'); };
  const gameOf = function (element) { return element.closest("[data-arcade]").dataset.arcade; };

  // ── Titan Raid ──────────────────────────────────────────────────────────
  function titanNumbers(health, max) {
    const share = max ? Math.max(0, health / max) : 0;
    $("#titan-percent").textContent = (health > 0 ? Math.max(1, Math.round(share * 100)) : 0) + "%";
    $("#titan-bar").style.width = (share * 100).toFixed(1) + "%";
    $("#titan-health").textContent = TN.t("{0} of {1} left", [fmt.num(health), fmt.num(max)]);
  }
  const titan = {
    mood(state) { return state.fallen_left ? ["fallen", TN.t("fallen")] : !state.enabled ? ["off", TN.t("paused")] : state.raiders ? ["live", TN.t("fighting")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      if (!$("#titan-gallery").childElementCount) {             // the drawings are our own (static/js/bosses.js); only their names are text
        setHTML("#titan-gallery", html`${window.BOSSES.map(function (boss, index) {
          return html`<div class="rounded-xl border border-gray-800 ring-brand-400 p-2 text-center overflow-hidden" data-titan="${index}" style="--eye:${boss.eyes[0]};background:radial-gradient(circle at 50% 42%, ${boss.sky[0]}, #050917 78%)">
            <svg viewBox="${boss.box}" class="w-full" style="aspect-ratio: 9 / 10" aria-hidden="true">${raw(boss.svg)}</svg>
            <div class="text-xs font-bold text-white mt-1 truncate">${TN.t(boss.name)}</div></div>`; })}`);
      }
      $("#titan-level").textContent = fmt.num(state.level);
      $("#titan-raiders").textContent = fmt.num(state.raiders);
      $("#titan-fallen").textContent = fmt.num(state.fallen);
      $$("#titan-gallery [data-titan]").forEach(function (tile) { tile.classList.toggle("ring-2", Number(tile.dataset.titan) === (state.level - 1) % window.BOSSES.length); });
      titanNumbers(state.health, state.max_health);
      setHTML("#titan-helpers", state.helpers.length ? html`${state.helpers.slice(0, 5).map(function (helper, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(helper.avatar_url, helper.nickname, 24)}
          <span class="font-bold text-white truncate flex-1">${helper.nickname}</span><span class="text-fuchsia-300 font-bold tabular-nums">${fmt.num(helper.damage)}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has hit this Titan yet.</p>`);
    },
    test(kind, who, config) {
      const event = kind === "like" ? { type: "like", count: 25 } : kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 }
        : kind === "galaxy" ? { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 } : { type: "chat", message: config[kind + "_word"] };
      return [Object.assign(event, who)];
    },
    ask: {
      reset: { title: "Start the raid over?", message: "The raid goes back to the first Titan. Coins that viewers earned stay with them.", confirmText: "Start over" },
      next: { title: "Bring the next Titan?", message: "This Titan leaves without a reward and a stronger one appears.", confirmText: "Next Titan", danger: false },
    },
  };

  // ── Star Clash ──────────────────────────────────────────────────────────
  let clashEnds = 0;
  const clash = {
    mood(state) { return state.pause_left ? ["fallen", TN.t("round over")] : !state.enabled ? ["off", TN.t("paused")] : state.left !== null ? ["live", TN.t("running")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      clashEnds = state.left === null || state.pause_left ? 0 : performance.now() + state.left * 1000;
      $("#clash-round").textContent = fmt.num(state.round);
      $("#clash-pilots").textContent = fmt.num(state.pilot_count);
      $("#clash-left").textContent = state.left === null ? "–" : fmt.duration(state.left);
      setHTML("#clash-fleets", html`${state.fleets.map(function (fleet) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg"><span class="w-3 h-3 rounded-full shrink-0" style="background:${fleet.colour}"></span>
          <span class="font-bold text-white capitalize flex-1 truncate" data-notranslate>${fleet.word}</span>
          <span class="tabular-nums font-bold" style="color:${fleet.colour}">${TN.t("{0} fields", [fleet.cells])}</span>
          <span class="tabular-nums text-gray-400 w-24 text-right whitespace-nowrap">${TN.t(fleet.members === 1 ? "{0} pilot" : "{0} pilots", [fmt.num(fleet.members)])}</span>
          <span class="tabular-nums text-amber-300 w-40 text-right whitespace-nowrap">${TN.t(fleet.wins === 1 ? "{0} round won" : "{0} rounds won", [fleet.wins])}</span></div>`; })}`);
    },
    test(kind, who, config) {
      const word = config["word_" + (turn % 4 + 1)], joined = Object.assign({ type: "chat", message: word }, who);      // a made-up viewer joins a fleet before doing anything in it
      if (kind === "join") return [joined];
      if (kind === "vote") return [joined, Object.assign({ type: "chat", message: config["word_" + ((turn + 1) % 4 + 1)] }, who)];
      const event = kind === "like" ? { type: "like", count: 25 } : kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 } : { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 };
      return [joined, Object.assign(event, who)];
    },
    ask: {
      reset: { title: "Start a new season?", message: "Every fleet loses its pilots and the rounds it won. Coins that viewers earned stay with them.", confirmText: "New season" },
      finish: { title: "End the round now?", message: "The fleet with the most fields wins at once.", confirmText: "End the round", danger: false },
    },
  };

  // ── Comet Run ───────────────────────────────────────────────────────────
  let cometUntil = 0, cometSince = 0;
  function cometClock() {
    const now = performance.now();
    $("#comet-time").textContent = cometSince ? fmt.duration(Math.max(0, (now - cometSince) / 1000)) : cometUntil ? fmt.duration(Math.max(0, (cometUntil - now) / 1000)) : "–";
  }
  const comet = {
    mood(state) {
      return state.phase === "results" ? ["fallen", TN.t("podium")] : !state.enabled ? ["off", TN.t("paused")] : state.phase === "race" ? ["live", TN.t("racing")]
        : state.racers.length ? ["live", TN.t("lining up")] : ["idle", TN.t("waiting")];
    },
    paint(state) {
      const now = performance.now();
      cometSince = state.phase === "race" ? now - (state.elapsed - state.starts_in) * 1000 : 0;
      cometUntil = state.phase === "results" ? now + state.pause_left * 1000 : state.phase === "lobby" && state.lobby_left !== null ? now + state.lobby_left * 1000 : 0;
      $("#comet-race").textContent = fmt.num(state.race);
      $("#comet-grid").textContent = fmt.num(state.racers.length);
      $("#comet-waiting").textContent = fmt.num(state.waiting);
      $("#comet-time-label").textContent = state.phase === "race" ? TN.t("Race time") : state.phase === "results" ? TN.t("Next line-up in") : TN.t("Race starts in");
      cometClock();
      setHTML("#comet-positions", state.racers.length ? html`${state.racers.slice(0, 6).map(function (racer, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${racer.place}</span>${avatar(racer.avatar_url, racer.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${racer.nickname}</span>
          <span class="text-gray-400 whitespace-nowrap">${racer.bot ? TN.t("computer") : racer.host ? TN.t("your comet") : ""}</span>
          <span class="text-amber-300 font-bold tabular-nums w-24 text-right whitespace-nowrap">${racer.done !== null ? TN.t("at the finish") : state.phase === "race" ? Math.round(racer.p * 100) + "%" : racer.ready ? TN.t("with a shield") : ""}</span></div>`; })}`
        : html`<p class="tn-hint">No comet is lined up yet.</p>`);
    },
    test(kind, who, config) {
      const joined = Object.assign({ type: "chat", message: config.join_word }, who);       // a made-up viewer lines up before doing anything in the race
      if (kind === "join") return [joined];
      const event = kind === "like" ? { type: "like", count: 25 } : kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 }
        : kind === "galaxy" ? { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 } : { type: "follow" };
      return [joined, Object.assign(event, who)];
    },
    ask: {
      reset: { title: "Start a new season?", message: "The grid is emptied and the list of champions starts again. Coins that viewers earned stay with them.", confirmText: "New season" },
      finish: { title: "End the race now?", message: "The comets are ranked by how far they came, and the first three earn their coins.", confirmText: "End the race", danger: false },
    },
  };

  // ── Treasure Grid ───────────────────────────────────────────────────────
  let closed = [];                                             // the fields nobody has dug yet: where a made-up viewer digs
  const treasure = {
    mood(state) { return state.phase === "found" ? ["fallen", TN.t("treasure found")] : !state.enabled ? ["off", TN.t("paused")] : state.left < 100 ? ["live", TN.t("digging")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      closed = state.cells.map(function (cell, field) { return cell ? "" : "ABCDEFGHIJ"[field % 10] + (Math.floor(field / 10) + 1); }).filter(Boolean);
      $("#treasure-game").textContent = fmt.num(state.game);
      $("#treasure-left").textContent = fmt.num(state.left);
      $("#treasure-energy").textContent = Math.round(state.energy * 100) + "%";
      $("#treasure-bar").style.width = (state.energy * 100).toFixed(1) + "%";
      $("#treasure-found").textContent = fmt.num(state.found);
      $("#treasure-last").textContent = (state.hidden_by === "streamer" ? TN.t("You buried this treasure.") : TN.t("The game buried this treasure."))
        + (state.next_hidden ? " " + TN.t("The next one lies where you said.") : "")
        + (state.last ? " " + (state.last.finder ? TN.t("The last one was found by {0} on {1}.", [state.last.finder.nickname, state.last.field]) : TN.t("The last one lay on {0}; nobody dug it up.", [state.last.field])) : "");
      setHTML("#treasure-diggers", state.diggers.length ? html`${state.diggers.map(function (digger, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(digger.avatar_url, digger.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${digger.nickname}</span><span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${TN.count(digger.digs, "{0} field dug", "{0} fields dug")}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has dug yet.</p>`);
    },
    test(kind, who) {
      const field = closed.length ? closed[Math.floor(Math.random() * closed.length)] : "A1", typed = Object.assign({ type: "chat", message: field }, who);
      if (kind === "dig") return [typed];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign(kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 } : { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 }, who)];
    },
    ask: {
      reset: { title: "Start over?", message: "The count of games and of treasures found starts again. Coins that viewers earned stay with them.", confirmText: "Start over" },
      show: { title: "Show where the treasure is?", message: "This game ends and nobody gets the treasure. A new one is buried a moment later.", confirmText: "Show it", danger: false },
      new: { title: "Bury a new treasure?", message: "This field is given up and a fresh one starts. Nobody gets the treasure that lies here.", confirmText: "Bury a new one", danger: false },
    },
  };

  // ── Skyline ─────────────────────────────────────────────────────────────
  let stormUntil = 0;
  function stormClock() { $("#skyline-storm").textContent = stormUntil ? fmt.duration(Math.max(0, (stormUntil - performance.now()) / 1000)) : "–"; }
  const skyline = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.storm.warn ? ["fallen", TN.t("storm coming")] : state.builders ? ["live", TN.t("building")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      stormUntil = state.storm.in === null ? 0 : performance.now() + state.storm.in * 1000;
      $("#skyline-height").textContent = TN.t("{0} m", [fmt.num(state.height * state.metres)]);
      $("#skyline-record").textContent = TN.t("{0} m", [fmt.num(state.record * state.metres)]);
      $("#skyline-builders").textContent = fmt.num(state.builders);
      $("#skyline-bar").style.width = (state.progress * 100).toFixed(1) + "%";
      stormClock();
      $("#skyline-vote").textContent = TN.t("Chat votes on the next special floor: {0}.", [state.vote.options.map(function (option, index) { return (index + 1) + " " + TN.t(option) + " (" + state.vote.counts[index] + ")"; }).join(" · ")])
        + (state.last_storm ? " " + (state.last_storm.held ? TN.t("The tower held in the last storm.") : TN.count(state.last_storm.lost, "The last storm took {0} floor.", "The last storm took {0} floors.")) : "");
      setHTML("#skyline-top", state.top_builders.length ? html`${state.top_builders.map(function (builder, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(builder.avatar_url, builder.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${builder.nickname}</span><span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${TN.count(builder.bricks, "{0} brick", "{0} bricks")}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has laid a brick yet.</p>`);
    },
    test(kind, who, config) {
      const event = kind === "like" ? { type: "like", count: 25 } : kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 } : kind === "galaxy" ? { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 }
        : { type: "chat", message: kind === "vote" ? String(turn % 3 + 1) : config.hold_word };
      return [Object.assign(event, who)];
    },
    ask: {
      new: { title: "Start a new tower?", message: "The tower is taken down and a new one starts from the ground. The record stays, and so do the coins viewers earned.", confirmText: "New tower" },
      reset: { title: "Start a new tower and forget the record?", message: "The tower is taken down and the record starts at zero. Coins that viewers earned stay with them.", confirmText: "New tower, no record" },
    },
  };
  const GAMES = { titan: titan, clash: clash, comet: comet, treasure: treasure, skyline: skyline };

  // ── What every game has ─────────────────────────────────────────────────
  function apply(id, result) {
    const box = panel(id), state = result.state, mood = GAMES[id].mood(state), badge = $("[data-game-state]", box);
    known[id] = result.config;
    badge.textContent = mood[1];
    badge.className = "tn-badge " + ({ live: "bg-emerald-500/20 text-emerald-300", fallen: "bg-amber-500/20 text-amber-300" }[mood[0]] || "");
    $("[data-game-enabled]", box).checked = state.enabled;
    $("[data-game-off]", box).classList.toggle("hidden", state.enabled);
    GAMES[id].paint(state);
  }
  function preview(id, on) {
    const box = $("[data-game-preview]", panel(id)), frame = $("iframe", box);
    if (frame) frame.remove();
    if (!on) return;
    const page = document.createElement("iframe");              // the real game page, at half size
    page.title = TN.t("Preview of the game");
    page.style.cssText = "width:540px;height:960px;border:0;transform:scale(.526);transform-origin:0 0";
    page.src = overlayUrl("/overlay/" + id, listening ? { preview: 1, listen: 1 } : { preview: 1 });
    box.appendChild(page);
  }
  function fill(id) {
    const box = panel(id);
    TN.form.fill($("[data-game-form]", box), known[id]);
    $("[data-game-volume]", box).textContent = known[id].volume;
  }
  async function pick(id) {
    preview(current, false);                                     // a game nobody looks at does not have to be drawn
    current = id;
    try { localStorage.setItem("tiknova_arcade", id); } catch (error) { /* private mode */ }
    Object.keys(GAMES).forEach(function (game) { panel(game).classList.toggle("hidden", game !== id); });
    $$("#arcade-picker [data-game]").forEach(function (button) {
      button.classList.toggle("tn-btn-primary", button.dataset.game === id);
      button.classList.toggle("tn-btn-ghost", button.dataset.game !== id);
    });
    $("[data-game-listen]", panel(id)).checked = listening;
    $("[data-game-url]", panel(id)).value = overlayUrl("/overlay/" + id);
    apply(id, await api("/api/" + id));
    fill(id);
    preview(id, true);
  }

  TN.tab("arcade", {
    init() {
      try { current = GAMES[localStorage.getItem("tiknova_arcade")] ? localStorage.getItem("tiknova_arcade") : current; } catch (error) { /* private mode */ }
      const live = function (id) { return function (data) { if (known[id]) apply(id, { state: data.state, config: known[id] }); }; };
      TN.socket.on("titan_updated", live("titan"));
      TN.socket.on("titan_hits", function (batch) { titanNumbers(batch.health, batch.max_health); });
      TN.socket.on("clash_updated", live("clash"));
      TN.socket.on("clash_moves", function () { /* the fleets' numbers follow with the next state, every two seconds */ });
      TN.socket.on("comet_updated", live("comet"));
      TN.socket.on("treasure_updated", live("treasure"));
      TN.socket.on("skyline_updated", live("skyline"));
      TN.socket.on("skyline_bricks", function (batch) { $("#skyline-bar").style.width = (batch.progress * 100).toFixed(1) + "%"; $("#skyline-builders").textContent = fmt.num(batch.builders); });
    },
    show() {
      clearInterval(timer);
      timer = setInterval(function () {
        if (clashEnds) $("#clash-left").textContent = fmt.duration(Math.max(0, (clashEnds - performance.now()) / 1000));
        cometClock();
        stormClock();
      }, 1000);
      return pick(current);
    },
    hide() { clearInterval(timer); preview(current, false); },
  });
  TN.on("arcade.pick", function (button) { return pick(button.dataset.game); });
  TN.on("arcade.config", async function (input) {
    const id = gameOf(input);
    if (!known[id]) return;
    try { apply(id, await post("/api/" + id + "/config", TN.form.read($("[data-game-form]", panel(id))))); }
    finally { fill(id); }                                        // shows what was stored: a refused word goes back to the old one
  });
  TN.on("arcade.volume", function (input) { $("[data-game-volume]", panel(gameOf(input))).textContent = input.value; });
  TN.on("arcade.toggle", async function (input) { const id = gameOf(input); apply(id, await post("/api/" + id + "/config", { enabled: input.checked })); });
  TN.on("arcade.listen", function (input) {                     // the preview is loaded again, this time with or without its sound
    listening = input.checked;
    preview(gameOf(input), true);
  });
  TN.on("arcade.do", async function (button) {
    const id = gameOf(button), action = button.dataset.do, question = GAMES[id].ask[action];
    if (question && !(await TN.confirm(question))) return;
    apply(id, await post("/api/" + id + "/" + action));
  });
  TN.on("arcade.test", async function (button) {
    const id = gameOf(button);
    if (!known[id].enabled) { TN.toast("Switch the game on first.", "info"); return; }
    const viewer = VIEWERS[turn % VIEWERS.length], events = GAMES[id].test(button.dataset.kind, { username: viewer[0], nickname: viewer[1] }, known[id]);
    turn++;
    for (const event of events) await post("/api/simulate", event);
  });
  TN.on("arcade.hide", async function () {                    // the streamer buries the treasure of the next game on a field of their choice
    const input = $("#treasure-field");
    apply("treasure", await post("/api/treasure/hide", { field: input.value }));
    input.value = "";
    TN.toast("The treasure is buried. A new game has started.", "success");
  });
  TN.on("arcade.copy", function (button) { return TN.copy($("[data-game-url]", panel(gameOf(button))).value); });
})();
