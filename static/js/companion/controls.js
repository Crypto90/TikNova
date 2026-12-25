/* The Companion, area Controls: what the streamer sets off while they play. Their own rules come first, as big buttons. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const act = function (label, url, fields, className) { return CP.button(label, function () { return CP.post(url, fields); }, className); };

  // What the streamer can do in the Arcade game that is running. The others would do nothing, so they get no button.
  const rounds = function () { return [act(say("Start a quiz round"), "/api/rounds/start")]; };
  const ARCADE = {
    titan: function () { return [act(say("Titan rally"), "/api/titan/rally")]; },
    comet: function () { return [act(say("Start comet race"), "/api/comet/start"), act(say("Boost my comet"), "/api/comet/boost")]; },
    treasure: function () { return [act(say("Fill dig energy"), "/api/treasure/refill")]; },
    skyline: function () { return [act(say("Send a storm"), "/api/skyline/storm")]; },
    sprint: rounds, quiz: rounds, guess: rounds,
    island: function () { return [act(say("Send the island wave"), "/api/island/wave")]; },
    drift: function () { return [act(say("Steer left"), "/api/drift/wheel", { side: "left" }), act(say("Steer right"), "/api/drift/wheel", { side: "right" })]; },
    guard: function () { return [act(say("Call the next wave"), "/api/guard/wave"), act(say("Repair the gate"), "/api/guard/repair")]; },
    stardrop: function () { return [act(say("Star Drop bonus round"), "/api/stardrop/bonus")]; },
    pond: function () { return [act(say("Feeding frenzy"), "/api/pond/frenzy"), act(say("Change the pond's weather"), "/api/pond/weather")]; },
    lamp: function () { return [act(say("Fire the flare"), "/api/lamp/flare"), act(say("Break the ice"), "/api/lamp/crack")]; },
    versus: function () { return [1, 2, 3, 4, 5, 6, 7].map(function (column) { return act(String(column), "/api/versus/move", { column: column }, "column"); }); },
  };

  CP.area("controls", say("Controls"), "bolt", function (area) {
    area.box.classList.add("scroll");
    const part = function (title, art, ...inside) { const words = el("h3", "", title), more = el("span", "count"), node = CP.box("part", CP.box("head", TN.art(art, 22), words, more), ...inside); node.more = more; node.words = words; return node; };

    // ── The streamer's own rules ───────────────────────────────────────────
    const keys = CP.box("keys own"), rules = part(say("Your rules"), "bolt", keys);
    let drawn = null;
    async function loadRules() {
      const data = await CP.get("/api/actions");
      if (!data.success) return;
      const now = JSON.stringify(data.rules);
      if (now === drawn) return;                            // a button that is made anew would lose the finger that is on it
      drawn = now;
      keys.replaceChildren(...data.rules.map(function (rule) {
        const node = act(rule.name, "/api/actions/" + rule.id + "/run");
        node.classList.toggle("rests", !rule.enabled);
        return node;
      }));
      if (!data.rules.length) keys.append(CP.nothing(say("Rules from Actions & Events appear here as buttons.")));
    }

    // ── The Arcade game that runs ──────────────────────────────────────────
    const gameKeys = CP.box("keys"), game = part("", "gamepad", gameKeys);
    game.hidden = true;
    let playing = "";
    CP.arcadeRuns = function (running) {
      const key = running ? running.key : "";
      if (key === playing) return;
      playing = key;
      const nodes = ARCADE[key] ? ARCADE[key]() : [];
      game.words.textContent = key === "versus" ? say("Chat versus you: your column") : running ? running.name : "";
      gameKeys.classList.toggle("columns", key === "versus");
      gameKeys.replaceChildren(...nodes);
      game.hidden = !nodes.length;
    };

    // ── Timer ──────────────────────────────────────────────────────────────
    const clock = el("b", "clock"), run = CP.button(say("Start"), function () { return CP.post("/api/timer/" + (CP.timer().running ? "pause" : "start")); }, "main");
    const more = function (label, seconds) { return act(label, "/api/timer/add", { seconds: seconds }); };
    const timer = part(say("Timer"), "clock", clock, CP.box("keys", run, more(say("+1 min"), 60), more(say("+5 min"), 300), more(say("+10 min"), 600), more(say("−1 min"), -60), CP.careful(say("Reset"), function () { return CP.post("/api/timer/reset"); }, "bad")));
    function tick() { clock.textContent = CP.length(Math.ceil(CP.timeLeft()), true); }
    CP.timerMoved = function () { run.querySelector(".label").textContent = CP.timer().running ? say("Pause") : say("Start"); timer.classList.toggle("runs", CP.timer().running); tick(); };
    CP.every(tick);

    // ── Giveaway ───────────────────────────────────────────────────────────
    const PHASES = { idle: say("not running"), open: say("open"), closed: say("entries closed"), draw: say("drawing"), claim: say("waiting for the winners"), done: say("finished") };
    const STATUS = { drawn: say("is being drawn"), waiting: say("has to answer in chat"), confirmed: say("has won"), missed: say("did not answer"), replaced: say("drawn again") };
    const line = el("p", "hint"), winners = CP.box("winners");
    const open = act(say("Open the giveaway"), "/api/giveaway/open", undefined, "main"), close = act(say("Close the entries"), "/api/giveaway/close"), draw = act(say("Draw the winners"), "/api/giveaway/draw", undefined, "main");
    const giveaway = part(say("Giveaway"), "giftbox", line, winners, CP.box("keys", open, close, draw));
    let give = { phase: "idle", winners: [] }, told = 0;
    function paintGiveaway() {
      const phase = give.phase, left = give.left === null || give.left === undefined || give.held || give.paused ? -1 : Math.max(0, give.left - (CP.now() - told));
      giveaway.more.textContent = PHASES[phase] || phase;
      line.textContent = phase === "idle" ? say("Prize, word and rules are set on the computer.") : [give.prize, say(TN.plural(give.count, "{0} entrant", "{0} entrants"), [TN.format(give.count)]), left >= 0 && phase === "open" ? CP.length(left) : ""].filter(Boolean).join(" · ");
      open.hidden = !["idle", "done"].includes(phase) && !(phase === "closed" && !give.count);
      close.hidden = phase !== "open";
      draw.hidden = !["open", "closed"].includes(phase) || !give.count;
      winners.hidden = !(give.winners || []).length;
    }
    function takeGiveaway(state) {
      give = state; told = CP.now();
      winners.replaceChildren(...(state.winners || []).map(function (winner) {
        const person = CP.box(["winner", winner.status].join(" "), TN.avatar(winner.avatar_url, winner.nickname, 40), CP.box("words", el("b", "", winner.status === "drawn" ? "…" : winner.nickname), el("span", "under", STATUS[winner.status] || "")));
        return person;
      }));
      paintGiveaway();
    }
    CP.every(function () { if (give.phase === "open") paintGiveaway(); });

    // ── Everything else that is one press ──────────────────────────────────
    const sounds = part(say("Sounds and chat"), "megaphone", CP.box("keys", act(say("Stop speech"), "/api/audio/clear"), act(say("Skip sound"), "/api/audio/skip"), CP.careful(say("Clear chat"), function () { return CP.post("/api/chat/remove", { all: true }); })));
    const wheel = part(say("Wheel of Fortune"), "wheel", CP.box("keys", act(say("Spin the wheel"), "/api/wheel/spin", undefined, "main")));

    // ── The small games ────────────────────────────────────────────────────
    const SMALL = [["pointsdrop", say("Points drop"), say("Start"), ""], ["poll", say("Poll"), say("Start"), say("Stop")], ["penalty", say("Penalty Battle"), say("Start"), say("Stop")], ["coinmatch", say("Coin Match"), say("Start"), say("Stop")], ["battle", say("Gift Battle"), say("Start"), say("Stop")]];
    const small = {}, smallBox = CP.box("small"), wins = el("b", "", "0 / 0");
    SMALL.forEach(function (entry) {
      const node = CP.button(entry[2], function () { return CP.post("/api/games/" + entry[0] + "/" + (small[entry[0]].runs && entry[3] ? "stop" : "start")); }, "small");
      small[entry[0]] = { runs: false, node: node, start: entry[2], stop: entry[3] };
      smallBox.append(CP.box("row", el("span", "", entry[1]), node));
    });
    smallBox.append(CP.box("row", el("span", "", say("Win Goal")), wins, CP.icon("minus", say("One less"), function () { return CP.post("/api/games/wingoal/add", { amount: -1 }); }), CP.icon("plus", say("One more"), function () { return CP.post("/api/games/wingoal/add", { amount: 1 }); })));
    function takeGame(key, state) {
      if (key === "wingoal") wins.textContent = TN.format(state.wins) + " / " + TN.format(state.target);
      const one = small[key];
      if (!one) return;
      one.runs = Boolean(state.running);
      one.node.querySelector(".label").textContent = one.runs && one.stop ? one.stop : one.start;
      one.node.classList.toggle("main", one.runs);
      one.node.disabled = one.runs && !one.stop;
    }
    const games = part(say("Games"), "trophy", smallBox);

    area.box.append(rules, game, sounds, timer, giveaway, wheel, games);

    TN.sync(async function () {
      loadRules();
      const [state, all] = await Promise.all([CP.get("/api/giveaway"), CP.get("/api/games")]);
      if (state.success) takeGiveaway(state.state);
      if (all.success) Object.keys(all.games).forEach(function (key) { takeGame(key, all.games[key]); });
      CP.timerMoved();
    });
    TN.on("giveaway_updated", function (data) { takeGiveaway(data.state); });
    TN.on("giveaway_entered", function (data) { give.count = data.count; paintGiveaway(); });
    TN.on("game_updated", function (data) { takeGame(data.game, data.state); });
    TN.on("setup_loaded", loadRules);                       // under the same numbers there may be other rules now
    area.seen = loadRules;
    setInterval(function () { if (area.open && !document.hidden) loadRules(); }, 15000);
    paintGiveaway();
  });
})();
