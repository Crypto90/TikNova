/* Arcade tab: the full-page games (tiknova/titan.py, tiknova/clash.py, tiknova/comet.py, tiknova/treasure.py, tiknova/skyline.py …).
   Every game answers /api/<game>, /api/<game>/config and /api/<game>/<action> and has the same switch, preview,
   link and sound settings, so those are handled once here. A game adds how its state is painted, its test
   buttons and the questions asked before its bigger actions. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, overlayUrl, avatar } = TN;
  const VIEWERS = [["luna", "Luna"], ["max", "Max"], ["mia", "Mia"], ["yuki", "Yuki"], ["sunny", "Sunny"], ["jonas", "Jonas"], ["amira", "Amira"], ["pixel_pete", "Pixel Pete"]];
  const known = {};                                             // per game: its settings as stored
  let current = "titan", listening = false, turn = 0, timer = 0, beats = 0, asking = false, applied = 0;
  let halted = 0;                                               // the clocks of a game that is paused stand still, like those on its page
  const moment = function () { return halted || performance.now(); };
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
      next: { title: "Bring the next Titan?", message: "This Titan leaves without a reward and the next one appears.", confirmText: "Next Titan", danger: false },
    },
  };

  // ── Star Clash ──────────────────────────────────────────────────────────
  let clashEnds = 0;
  const clash = {
    mood(state) { return state.pause_left ? ["fallen", TN.t("round over")] : !state.enabled ? ["off", TN.t("paused")] : state.left !== null ? ["live", TN.t("running")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      clashEnds = state.left === null || state.pause_left ? 0 : moment() + state.left * 1000;
      $("#clash-round").textContent = fmt.num(state.round);
      $("#clash-pilots").textContent = fmt.num(state.pilot_count);
      $("#clash-left").textContent = state.left === null ? "–" : fmt.duration(state.left);
      setHTML("#clash-fleets", html`${state.fleets.map(function (fleet) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg"><span class="w-3 h-3 rounded-full shrink-0" style="background:${fleet.colour}"></span>
          <span class="font-bold text-white capitalize flex-1 truncate" data-notranslate>${fleet.word}</span>
          <span class="tabular-nums font-bold" style="color:${fleet.colour}">${TN.t("{0} fields", [fleet.cells])}</span>
          <span class="tabular-nums text-gray-400 w-24 text-right whitespace-nowrap">${TN.count(fleet.members, "{0} pilot", "{0} pilots")}</span>
          <span class="tabular-nums text-amber-300 w-40 text-right whitespace-nowrap">${TN.count(fleet.wins, "{0} round won", "{0} rounds won")}</span></div>`; })}`);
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
    const now = moment();
    $("#comet-time").textContent = cometSince ? fmt.duration(Math.max(0, (now - cometSince) / 1000)) : cometUntil ? fmt.duration(Math.max(0, (cometUntil - now) / 1000)) : "–";
  }
  const comet = {
    mood(state) {
      return state.phase === "results" ? ["fallen", TN.t("podium")] : !state.enabled ? ["off", TN.t("paused")] : state.phase === "race" ? ["live", TN.t("racing")]
        : state.racers.length ? ["live", TN.t("lining up")] : ["idle", TN.t("waiting")];
    },
    paint(state) {
      const now = moment();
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
  function stormClock() { $("#skyline-storm").textContent = stormUntil ? fmt.duration(Math.max(0, (stormUntil - moment()) / 1000)) : "–"; }
  const skyline = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.storm.warn ? ["fallen", TN.t("storm coming")] : state.builders ? ["live", TN.t("building")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      stormUntil = state.storm.in === null ? 0 : moment() + state.storm.in * 1000;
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

  // ── The quiz games: all of them are rounds of questions (tiknova/rounds.py) ──
  const asked = {};                                            // per game: when the open question's time is up
  function roundClock(id) {
    const box = panel(id);
    if (box) $("[data-round-clock]", box).textContent = asked[id] ? fmt.duration(Math.max(0, (asked[id] - moment()) / 1000)) : "–";
  }
  function roundGame(id, more) {
    return Object.assign({
      mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.phase === "idle" ? ["idle", TN.t("waiting")] : state.phase === "podium" ? ["fallen", TN.t("podium")] : ["live", TN.t("round running")]; },
      paint(state) {
        const box = panel(id), running = state.phase !== "idle", list = running ? state.players : state.champions;
        this.state = state;
        asked[id] = state.phase === "ask" ? moment() + state.left * 1000 : 0;
        $("[data-round-number]", box).textContent = fmt.num(state.round);
        $("[data-round-question]", box).textContent = running && state.number ? state.number + " / " + state.questions : "–";
        $("[data-round-players]", box).textContent = fmt.num(state.player_count);
        $("[data-round-out]", box).classList.toggle("hidden", !state.left_out);
        $("[data-round-out-count]", box).textContent = TN.count(state.left_out, "You took {0} question out of the game.", "You took {0} questions out of the game.");
        roundClock(id);
        $("[data-round-note]", box).textContent = (running ? TN.t("The standings of this round:") : TN.t("The game waits. A viewer types {0}, or you start a round. Champions so far:", [state.start_word]))
          + (this.note ? " " + this.note(state) : "");
        setHTML($("[data-round-list]", box), list.length ? html`${list.slice(0, 5).map(function (player, index) {
          return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(player.avatar_url, player.nickname, 24)}
            <span class="font-bold text-white truncate flex-1" data-notranslate>${player.nickname}</span>
            <span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${running ? TN.count(player.points, "{0} point", "{0} points") : TN.count(player.wins, "{0} round won", "{0} rounds won")}</span></div>`; })}`
          : html`<p class="tn-hint">Nobody yet.</p>`);
      },
      test(kind, who, config) {
        if (kind === "start") return [Object.assign({ type: "chat", message: config.start_word }, who)];
        if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
        if (kind === "rose") return [Object.assign({ type: "gift", gift: "Rose", diamonds: 1, count: 5 }, who)];
        return [Object.assign({ type: "chat", message: this.guess(this.state || {}) }, who)];
      },
      guess() { return String(1 + Math.floor(Math.random() * 20)); },        // what a made-up viewer answers; they do not know better than a real one
      ask: {
        reset: { title: "Start a new season?", message: "The count of rounds starts again and the list of champions is emptied. Coins that viewers earned stay with them.", confirmText: "New season" },
        stop: { title: "End the round now?", message: "The round stops without a podium and the game waits.", confirmText: "End the round", danger: false },
      },
    }, more || {});
  }
  const sprint = roundGame("sprint", {
    note(state) { return TN.t("The tasks are at level {0}.", [state.level]); },
    guess(state) { return state.question && state.question.show.picks ? "ABCD"[Math.floor(Math.random() * 4)] : String(1 + Math.floor(Math.random() * 40)); },
  });
  let ownStored = "";                                          // the streamer's own questions as they are stored
  const quiz = roundGame("quiz", {
    note(state) { return TN.t("The library holds about {0} things to ask about in this language.", [fmt.num(state.size)]); },
    guess() { return "ABCD"[Math.floor(Math.random() * 4)]; },
    async opened() {                                             // the streamer's own questions, as they typed them
      const own = await api("/api/quiz/own"), box = $("#quiz-own"), saved = box.value === ownStored;
      if (saved) box.value = own.text;                          // what was typed and not saved yet stays
      ownStored = saved ? box.value : own.text;                 // as the box writes it: it has its own line ends
      $("#quiz-own-count").textContent = box.value !== ownStored ? TN.t("Not saved yet.") : TN.count(own.count, "{0} question is complete.", "{0} questions are complete.")
        + (own.problems.length ? " " + TN.t("Something is missing in the question that starts in line {0}.", [own.problems[0]]) : "");
    },
  });
  const guess = roundGame("guess", {
    note(state) { return state.open ? TN.t("A question of yours is open: type its answer below when you have it.") : ""; },
    guess() { return String(1 + Math.floor(Math.random() * 120)); },
  });
  guess.ask.skip = function (state) {                           // on a question that waits for the streamer's answer there is none to show
    return state.phase === "hold" ? { title: "Drop this question?", message: "It waits for your answer. Without one, the guesses for it are thrown away and the round goes on with the next question.", confirmText: "Drop it" } : null;
  };
  // ── Vault ───────────────────────────────────────────────────────────────
  const vault = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.phase === "cracked" ? ["fallen", TN.t("cracked")] : state.phase === "shut" ? ["idle", TN.t("stayed shut")] : state.tried ? ["live", TN.t("chat is cracking it")] : ["idle", TN.t("waiting")]; },
    paint(state) {
      this.state = state;
      $("#vault-number").textContent = fmt.num(state.vault);
      $("#vault-level").textContent = state.level + " / " + state.levels;
      $("#vault-left").textContent = state.left + " / " + state.attempts;
      $("#vault-cracked").textContent = fmt.num(state.cracked);
      $("#vault-shape").textContent = TN.t("This vault: {0} digits, each from 1 to {1}.", [state.digits, state.top]) + " " + (state.repeats ? TN.t("A digit can come twice.") : TN.t("Every digit comes only once."))
        + " " + (state.set_by ? TN.t("You locked it.") : TN.t("The game drew the code.")) + " " + TN.t("Cracking it is worth {0} {1}.", [fmt.num(state.reward), state.currency]);
      setHTML("#vault-champions", state.champions.length ? html`${state.champions.map(function (player, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(player.avatar_url, player.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${player.nickname}</span><span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${TN.count(player.wins, "{0} vault cracked", "{0} vaults cracked")}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has cracked a vault yet.</p>`);
    },
    test(kind, who) {
      const state = this.state || { digits: 3, top: 5 };
      let code = "";
      for (let place = 0; place < state.digits; place++) code += 1 + Math.floor(Math.random() * state.top);
      if (kind === "code") return [Object.assign({ type: "chat", message: code }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign({ type: "gift", gift: "Rose", diamonds: 1, count: 5 }, who)];
    },
    ask: {
      reset: { title: "Start a new season?", message: "The count of vaults starts again at the level you set, and the list of safe-crackers is emptied. Coins that viewers earned stay with them.", confirmText: "New season" },
      show: { title: "Show the code?", message: "This vault stays shut and nobody gets the reward. A new one comes a moment later.", confirmText: "Show it", danger: false },
      new: { title: "Lock a new vault?", message: "This vault is given up without showing its code, and a fresh one of the same level starts.", confirmText: "A new vault", danger: false },
    },
  };
  // ── Chat versus you ─────────────────────────────────────────────────────
  let versusUntil = 0;
  function versusClock() { $("#versus-clock").textContent = versusUntil ? fmt.duration(Math.max(0, (versusUntil - moment()) / 1000)) : "–"; }
  const versus = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.phase === "over" ? ["fallen", TN.t("game over")] : state.phase === "you" && state.opponent === "streamer" ? ["live", TN.t("your move")] : ["live", TN.t("playing")]; },
    paint(state) {
      this.state = state;
      versusUntil = state.running && state.phase !== "over" ? moment() + state.left * 1000 : 0;
      $("#versus-score").textContent = state.score.chat + " : " + state.score.you;
      $("#versus-game").textContent = fmt.num(state.game);
      $("#versus-voters").textContent = fmt.num(state.players);
      versusClock();
      $("#versus-turn").textContent = state.phase === "chat" ? (state.running ? TN.t("Chat is voting.") : TN.t("It is chat's turn. The clock starts with the first vote."))
        : state.phase === "you" ? (state.opponent === "computer" ? TN.t("The computer is thinking.") : TN.t("It is your turn: choose a column."))
        : state.winner === 1 ? TN.t("Chat won this game. The next one starts in a moment.") : state.winner === 2 ? TN.t("You won this game. The next one starts in a moment.") : TN.t("A draw. The next game starts in a moment.");
      $$("#versus-columns button").forEach(function (button) {
        button.disabled = state.phase !== "you" || state.opponent !== "streamer" || state.free.indexOf(Number(button.dataset.column) - 1) < 0;
      });
    },
    test(kind, who) {
      const free = (this.state && this.state.free.length ? this.state.free : [3]), column = free[Math.floor(Math.random() * free.length)] + 1;
      if (kind === "vote") return [Object.assign({ type: "chat", message: String(column) }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign({ type: "gift", gift: "Rose", diamonds: 1, count: 5 }, who)];
    },
    ask: {
      reset: { title: "Set the score back?", message: "The score goes back to 0 : 0 and the board is cleared. Coins that viewers earned stay with them.", confirmText: "Back to 0 : 0" },
      new: { title: "Start a new game?", message: "The board is cleared and the game that is running does not count.", confirmText: "New game", danger: false },
    },
  };
  // ── Last Island ─────────────────────────────────────────────────────────
  let islandUntil = 0;
  function islandClock() { $("#island-clock").textContent = islandUntil ? fmt.duration(Math.max(0, (islandUntil - moment()) / 1000)) : "–"; }
  const island = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.phase === "idle" ? ["idle", TN.t("waiting")] : state.phase === "lobby" ? ["live", TN.t("line-up")] : state.phase === "podium" ? ["fallen", TN.t("podium")] : ["live", TN.t("waves are coming")]; },
    paint(state) {
      this.state = state;
      islandUntil = state.left && state.phase !== "idle" ? moment() + state.left * 1000 : 0;
      $("#island-game").textContent = fmt.num(state.game);
      $("#island-wave").textContent = state.wave ? fmt.num(state.wave) : "–";
      $("#island-alive").textContent = state.phase === "idle" ? "0" : state.alive + " / " + state.joined;
      islandClock();
      $("#island-note").textContent = state.phase === "idle" ? TN.t("The game waits. A viewer types {0}, or you open the line-up.", [state.join_word])
        : state.phase === "lobby" ? TN.t("Castaways are joining. The first wave is announced when the time is up.")
        : state.phase === "pick" ? TN.t("{0} of {1} viewers have picked an island.", [state.picked, state.viewers]) : state.phase === "wave" ? TN.t("The wave is here.") : TN.t("The game is over. A new one can start in a moment.");
      setHTML("#island-champions", state.champions.length ? html`${state.champions.map(function (player, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(player.avatar_url, player.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${player.nickname}</span><span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${TN.count(player.wins, "{0} game won", "{0} games won")}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has won a game yet.</p>`);
    },
    test(kind, who, config) {
      const state = this.state || { islands: 4, players: [] };
      if (kind === "join") return [Object.assign({ type: "chat", message: config.join_word }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      if (kind === "rose") return [Object.assign({ type: "gift", gift: "Rose", diamonds: 1, count: 5 }, who)];
      return state.players.filter(function (player) { return player.alive && !player.drifter && !player.picked; }).map(function (player) {      // every made-up viewer who is in picks an island
        return { type: "chat", username: player.username, nickname: player.nickname, message: "ABCD"[Math.floor(Math.random() * state.islands)] };
      });
    },
    ask: {
      reset: { title: "Start a new season?", message: "The count of games starts again and the list of champions is emptied. Coins that viewers earned stay with them.", confirmText: "New season" },
      stop: { title: "End the game now?", message: "The game stops without a winner and waits for the next line-up.", confirmText: "End the game", danger: false },
    },
  };
  // ── Nebula Drift ────────────────────────────────────────────────────────
  const drift = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.phase === "over" ? ["fallen", TN.t("flight over")] : ["live", TN.t("flying")]; },
    paint(state) {
      $("#drift-far").textContent = fmt.num(state.far);
      $("#drift-record").textContent = fmt.num(state.record);
      $("#drift-hull").textContent = state.hull + " / " + state.hull_most;
      $("#drift-pilots").textContent = fmt.num(state.pilots);
      $("#drift-note").textContent = (state.phase === "vote" ? (state.wheel !== null ? TN.t("You have the wheel for this fork.") : TN.t("Chat is voting at a fork: {0} for the left way, {1} for the right.", [state.votes[0], state.votes[1]]))
        : state.phase === "fly" ? TN.t("The ship is flying the way it took.") : TN.t("The flight is over. The next one starts in a moment."))
        + (state.shield ? " " + TN.t("The shield is up.") : "") + (state.jump ? " " + TN.t("A jump is charged.") : "");
    },
    test(kind, who) {
      if (kind === "vote") return [Object.assign({ type: "chat", message: Math.random() < 0.5 ? "1" : "2" }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign(kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 } : { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 }, who)];
    },
    ask: {
      reset: { title: "Start a new season?", message: "The count of flights starts again and the distance record is set back to zero. Coins that viewers earned stay with them.", confirmText: "New season" },
      new: { title: "Start a new flight?", message: "The flight that is running ends without coins and does not count for the record.", confirmText: "New flight", danger: false },
    },
  };
  // ── Gate Guard ──────────────────────────────────────────────────────────
  const guard = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.phase === "idle" ? ["idle", TN.t("waiting")] : state.phase === "over" ? ["fallen", TN.t("gate fallen")] : state.phase === "wave" ? ["live", TN.t("under attack")] : ["live", TN.t("resting")]; },
    paint(state) {
      $("#guard-wave").textContent = state.wave ? fmt.num(state.wave) : "–";
      $("#guard-gate").textContent = state.gate + " / " + state.gate_most;
      $("#guard-defenders").textContent = fmt.num(state.defenders);
      $("#guard-record").textContent = fmt.num(state.record);
      $("#guard-note").textContent = state.phase === "idle" ? TN.t("The wall is empty. The first viewer who types a number from 1 to 5 starts a game.")
        : state.phase === "wave" ? TN.t("{0} creatures are on the lanes, {1} more are coming.", [state.creatures.length, state.coming])
        : state.phase === "rest" ? TN.t("The wall rests before the next wave.") : TN.t("The gate has fallen. A new game starts in a moment.");
    },
    test(kind, who) {
      if (kind === "post") return [Object.assign({ type: "chat", message: String(1 + Math.floor(Math.random() * 5)) }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign(kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 } : { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 }, who)];
    },
    ask: { reset: { title: "Start a new season?", message: "The count of games starts again and the record of waves held is set back to zero. Coins that viewers earned stay with them.", confirmText: "New season" } },
  };
  // ── Star Drop ───────────────────────────────────────────────────────────
  const stardrop = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.times > 1 ? ["fallen", TN.t("prizes multiplied")] : ["live", TN.t("open")]; },
    paint(state) {
      $("#stardrop-jackpot").textContent = fmt.num(state.jackpot);
      $("#stardrop-drops").textContent = fmt.num(state.drops);
      $("#stardrop-hits").textContent = fmt.num(state.hits);
      $("#stardrop-times").textContent = "× " + state.times;
      setHTML("#stardrop-best", state.best.length ? html`${state.best.map(function (player, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(player.avatar_url, player.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${player.nickname}</span><span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${fmt.num(player.coins)} ${state.currency}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has dropped a star yet.</p>`);
    },
    test(kind, who) {
      if (kind === "star") return [Object.assign({ type: "chat", message: String(1 + Math.floor(Math.random() * 9)) }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign(kind === "rose" ? { type: "gift", gift: "Rose", diamonds: 1, count: 5 } : { type: "gift", gift: "Galaxy", diamonds: 1000, count: 1 }, who)];
    },
    ask: { reset: { title: "Start over?", message: "The jackpot goes back to its start and the list of winners is emptied. Coins that viewers earned stay with them.", confirmText: "Start over" } },
  };
  // ── Moon Pond ───────────────────────────────────────────────────────────
  const pond = {
    mood(state) { return !state.enabled ? ["off", TN.t("paused")] : state.frenzy_left > 0 ? ["fallen", TN.t("feeding frenzy")] : state.fishing ? ["live", TN.t("lines are out")] : ["idle", TN.t("quiet")]; },
    paint(state) {
      this.state = state;
      $("#pond-fishing").textContent = fmt.num(state.fishing);
      $("#pond-catches").textContent = fmt.num(state.catches);
      $("#pond-collectors").textContent = fmt.num(state.collectors);
      $("#pond-weather").textContent = { clear: TN.t("Clear sky"), rain: TN.t("Rain"), fog: TN.t("Fog"), aurora: TN.t("Northern lights") }[state.weather];
      setHTML("#pond-best", state.best.length ? html`${state.best.map(function (player, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(player.avatar_url, player.nickname, 24)}
          <span class="font-bold text-white truncate flex-1" data-notranslate>${player.nickname}</span><span class="text-amber-300 font-bold tabular-nums whitespace-nowrap">${player.species} / ${state.species}</span></div>`; })}`
        : html`<p class="tn-hint">Nobody has caught anything yet.</p>`);
    },
    test(kind, who, config) {
      if (kind === "cast") return [Object.assign({ type: "chat", message: config.cast_word }, who)];
      if (kind === "album") return [Object.assign({ type: "chat", message: "album" }, who)];
      if (kind === "like") return [Object.assign({ type: "like", count: 25 }, who)];
      return [Object.assign({ type: "gift", gift: "Rose", diamonds: 1, count: 5 }, who)];
    },
    ask: { empty: { title: "Empty all albums?", message: "Every viewer's album is emptied and cannot be brought back. Coins that viewers earned stay with them.", confirmText: "Empty all albums" } },
  };
  // ── Lamplighter ─────────────────────────────────────────────────────────
  const lamp = {
    mood(state) {
      return state.phase === "lit" ? ["fallen", TN.t("sky lit")] : !state.enabled ? ["off", TN.t("paused")] : state.ship.frozen ? ["live", TN.t("frozen")]
        : state.ship.mode === "hand" ? ["live", TN.t("you are flying")] : ["live", TN.t("flying by itself")];
    },
    opened() {                                                  // the drawings beside the gifts are our own (static/js/art.js)
      $$("[data-lamp-art]").forEach(function (place) { if (!place.childElementCount) setHTML(place, html`${raw(ART.svg(place.dataset.lampArt, 32))}`); });
    },
    paint(state) {
      $("#lamp-night").textContent = fmt.num(state.night);
      $("#lamp-dark").textContent = fmt.num(state.dark);
      $("#lamp-time").textContent = fmt.duration(state.elapsed);
      $("#lamp-record").textContent = state.record ? fmt.duration(state.record) : "–";
      $("#lamp-bar").style.width = (state.total ? (1 - state.dark / state.total) * 100 : 0).toFixed(1) + "%";
      $("#lamp-note").textContent = TN.t("Your ship has lit {0} stars in this night, and {1} viewers have helped. The flare is {2}.", [fmt.num(state.by_ship), fmt.num(state.helpers),
        state.flare ? TN.t("charged") : Math.round(state.meter * 100) + "%"]);
      const worst = state.darkest[0];
      setHTML("#lamp-helpers", html`${state.top.length ? state.top.map(function (person, index) {
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(person.avatar_url, person.nickname, 24)}
          <span class="font-bold text-white truncate flex-1">${person.nickname}</span><span class="text-amber-300 font-bold tabular-nums">${TN.t("{0} lit", [fmt.num(person.lit)])}</span></div>`; })
        : html`<p class="tn-hint">No viewer has lit a star in this night yet.</p>`}${worst ? html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg"><span class="w-5"></span>${avatar(worst.avatar_url, worst.nickname, 24)}
          <span class="font-bold text-white truncate flex-1">${worst.nickname}</span><span class="text-rose-300 font-bold tabular-nums">${TN.t("{0} put out", [fmt.num(worst.dark)])}</span></div>` : ""}`);
    },
    test(kind, who) {
      return [Object.assign(kind === "like" ? { type: "like", count: 25 } : { type: "chat", message: "hello" }, who)];
    },
    ask: {
      reset: { title: "Start a new season?", message: "The game goes back to night one and forgets its fastest night. Coins that viewers earned stay with them.", confirmText: "New season" },
      night: { title: "Start a new night?", message: "The sky goes dark and the night that is running does not count.", confirmText: "New night", danger: false },
    },
  };
  const GAMES = { titan: titan, clash: clash, comet: comet, treasure: treasure, skyline: skyline, sprint: sprint, quiz: quiz, guess: guess, vault: vault, versus: versus, island: island, drift: drift, guard: guard,
                  stardrop: stardrop, pond: pond, lamp: lamp };
  const ROUNDS = ["sprint", "quiz", "guess"];

  // ── What every game has ─────────────────────────────────────────────────
  function apply(id, result) {
    const box = panel(id), state = result.state, mood = GAMES[id].mood(state), badge = $("[data-game-state]", box);
    known[id] = result.config;
    applied++;
    if (id === current) halted = state.enabled ? 0 : performance.now();
    const auto = $('[name="autopilot"]', box);                  // the game's own window switches it too, with the Q key
    if (auto) known[id].autopilot = auto.checked = state.autopilot;
    badge.textContent = mood[1];
    badge.className = "tn-badge " + ({ live: "bg-emerald-500/20 text-emerald-300", fallen: "bg-amber-500/20 text-amber-300" }[mood[0]] || "");
    $("[data-game-enabled]", box).checked = state.enabled;
    $("[data-game-off]", box).classList.toggle("hidden", state.enabled);
    GAMES[id].paint(state);
  }
  /** The numbers of the game on show, asked for quietly: between two full states a game only sends small messages to its page. */
  async function refresh() {
    if (asking || document.hidden || !known[current]) return;
    const id = current, before = applied;
    asking = true;
    try {
      const result = await api("/api/" + id, { quiet: true });
      if (id === current && before === applied) apply(id, result);        // nothing newer came meanwhile
    } catch (error) { /* the next beat asks again */ }
    finally { asking = false; }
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
    if (GAMES[id].opened) GAMES[id].opened();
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
      ROUNDS.forEach(function (id) { TN.socket.on(id + "_updated", live(id)); });
      TN.socket.on("vault_updated", live("vault"));
      TN.socket.on("versus_updated", live("versus"));
      TN.socket.on("island_updated", live("island"));
      TN.socket.on("drift_updated", live("drift"));
      TN.socket.on("guard_updated", live("guard"));
      TN.socket.on("stardrop_updated", live("stardrop"));
      TN.socket.on("pond_updated", live("pond"));
      TN.socket.on("lamp_updated", live("lamp"));
      TN.socket.on("skyline_bricks", function (batch) { $("#skyline-bar").style.width = (batch.progress * 100).toFixed(1) + "%"; $("#skyline-builders").textContent = fmt.num(batch.builders); });
    },
    show() {
      clearInterval(timer);
      timer = setInterval(function () {
        if (clashEnds) $("#clash-left").textContent = fmt.duration(Math.max(0, (clashEnds - moment()) / 1000));
        cometClock();
        stormClock();
        ROUNDS.forEach(roundClock);
        versusClock();
        islandClock();
        if (++beats % 2 === 0) refresh();
      }, 1000);
      return pick(current);
    },
    hide() { clearInterval(timer); preview(current, false); },
  });
  TN.on("arcade.pick", function (button) { return pick(button.dataset.game); });
  TN.on("arcade.config", async function (input) {
    const id = gameOf(input), changed = {};                     // only this one: the rest of the form may be older than what the game does by now
    if (!known[id]) return;
    changed[input.name] = TN.form.read($("[data-game-form]", panel(id)))[input.name];
    try { apply(id, await post("/api/" + id + "/config", changed)); }
    finally { fill(id); }                                        // shows what was stored: a refused word goes back to the old one
  });
  TN.on("arcade.volume", function (input) { $("[data-game-volume]", panel(gameOf(input))).textContent = input.value; });
  TN.on("arcade.toggle", async function (input) {
    const id = gameOf(input), result = await post("/api/" + id + "/config", { enabled: input.checked });
    apply(id, result);
    if (result.stopped && result.stopped.length) TN.toast(TN.t("{0} was switched off: one game runs at a time.", [result.stopped.join(", ")]), "info");
  });
  TN.on("arcade.listen", function (input) {                     // the preview is loaded again, this time with or without its sound
    listening = input.checked;
    preview(gameOf(input), true);
  });
  /** What is asked before "/api/<game>/<action>", if anything. The test buttons of the Overlays tab ask the same. */
  TN.arcadeQuestion = async function (path) {
    const parts = path.split("/"), asks = GAMES[parts[2]] && GAMES[parts[2]].ask[parts[3]];
    return typeof asks === "function" ? asks((await api("/api/" + parts[2])).state) : asks;      // this tab may never have been open
  };
  TN.on("arcade.do", async function (button) {
    const id = gameOf(button), action = button.dataset.do, asks = GAMES[id].ask[action];
    const question = typeof asks === "function" ? asks(GAMES[id].state || {}) : asks;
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
  TN.on("arcade.typing", function (box) { TN.typing(box, box.value !== ownStored); $("#quiz-own-count").textContent = box.value !== ownStored ? TN.t("Not saved yet.") : ""; });
  TN.on("arcade.questions", async function () {
    const text = $("#quiz-own").value;
    apply("quiz", await post("/api/quiz/questions", { text: text }));
    ownStored = text;
    TN.typing($("#quiz-own"), $("#quiz-own").value !== text);
    await quiz.opened();
    TN.toast("Your questions are saved.", "success");
  });
  TN.on("arcade.ask", async function () {                       // one question from the streamer, asked now
    const fields = ["text", "right", "wrong1", "wrong2", "wrong3"].map(function (name) { return $("#quiz-live-" + name); });
    apply("quiz", await post("/api/quiz/ask", { text: fields[0].value, answers: fields.slice(1).map(function (field) { return field.value; }) }));
    fields.forEach(function (field) { field.value = ""; });
    TN.toast("Your question is on its way.", "success");
  });
  TN.on("arcade.estimate", async function () {                  // a question of the streamer's whose answer is a number
    const text = $("#guess-live-text"), answer = $("#guess-live-answer");
    apply("guess", await post("/api/guess/ask", { text: text.value, answer: answer.value }));
    text.value = answer.value = "";
    TN.toast("Your question is on its way.", "success");
  });
  TN.on("arcade.solve", async function () {
    const answer = $("#guess-solve");
    apply("guess", await post("/api/guess/solve", { answer: answer.value }));
    answer.value = "";
  });
  TN.on("arcade.lock", async function () {                      // the streamer locks a vault with a code of their own
    const input = $("#vault-code");
    apply("vault", await post("/api/vault/hide", { code: input.value }));
    input.value = "";
    TN.toast("The vault is locked with your code.", "success");
  });
  TN.on("arcade.drop", async function (button) {               // the streamer's move in Chat versus you
    apply("versus", await post("/api/versus/move", { column: Number(button.dataset.column) }));
  });
  TN.on("arcade.steer", async function (button) {              // the streamer takes the wheel of Nebula Drift for one fork
    apply("drift", await post("/api/drift/wheel", { side: button.dataset.side }));
  });
  TN.on("arcade.effect", async function (button) {             // one of Lamplighter's effects, as if a made-up viewer had sent its gift
    if (!known.lamp.enabled) { TN.toast("Switch the game on first.", "info"); return; }
    const viewer = VIEWERS[turn++ % VIEWERS.length];
    apply("lamp", await post("/api/lamp/try", { effect: button.dataset.effect, username: viewer[0], nickname: viewer[1] }));
  });
  TN.on("arcade.window", async function (button) {              // the streamer plays in a window of its own, as big as they like
    const result = await post("/api/play/open", { game: "lamp", shape: button.dataset.shape });
    TN.toast(result.window === "app" ? "The game is open in a window of its own. Press F in it for fullscreen." : "The game is open in your browser. Press F in it for fullscreen.", "success");
  });
  TN.on("arcade.copy", function (button) { return TN.copy($("[data-game-url]", panel(gameOf(button))).value); });
})();
