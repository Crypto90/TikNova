/* The Companion, area Controls: what the streamer sets off while they play. Their own rules come first, as big buttons. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const act = function (label, url, fields, className) { return CP.button(label, function () { return CP.post(url, fields); }, className); };
  /** What ends a round or throws something away asks first. `then` runs when it is done. */
  const sure = function (label, url, className, then) {
    return CP.careful(label, async function () { const result = await CP.post(url); if (then && result.success !== false) then(); return result; }, className);
  };
  const now = function () { return Date.now() / 1000; };    // only for how long ago something was: this device's clock may be minutes off
  /** What is left of a countdown of which the computer said `seconds` at the moment `at`. One that stands still does not move. */
  const leftOf = function (seconds, at, still) { return Math.max(0, Math.ceil(seconds - (still ? 0 : now() - at))); };

  /** One row in the box for each thing there is. A row whose `says` is the same as before stays, and only node.show(thing) is run on it:
      a button that is made anew would lose the finger that is on it. */
  function rows(box, things, says, make) {
    const before = Array.from(box.children), after = things.map(function (thing, index) {
      const key = says(thing, index), node = before.find(function (one) { return one.says === key; }) || make(thing, index);
      node.says = key;
      if (node.show) node.show(thing);
      return node;
    });
    if (after.length !== before.length || after.some(function (node, index) { return node !== before[index]; })) box.replaceChildren(...after);
    box.hidden = !after.length;
  }

  // ── What is typed into a sheet ───────────────────────────────────────────
  function field(name, most, hint, mode) {
    const node = el("input");
    node.type = "text"; node.maxLength = most; node.autocomplete = "off"; node.placeholder = hint || ""; node.setAttribute("aria-label", name);
    if (mode) node.inputMode = mode;
    return node;
  }
  /** Fields with their names above them, and the button that sends them. `needed` of them have to be filled in: an empty one gets the cursor
      instead. Made once and kept: what was typed is still there when the sheet was closed by mistake, and goes when it has arrived. */
  function form(fields, needed, label, send) {
    const go = CP.button(label, async function () {
      const empty = fields.slice(0, needed).find(function (one) { return !one.value.trim(); });
      if (empty) { empty.focus(); return; }
      const result = await send(fields.map(function (one) { return one.value.trim(); }));
      if (result.success === false) return result;
      fields.forEach(function (one) { one.value = ""; });
      if (node.isConnected) CP.unsheet();                   // not another sheet that was opened meanwhile
    }, "main", "send");
    const node = CP.box("form", ...fields.map(function (one) { return CP.named(one.getAttribute("aria-label"), one); }), go);
    fields.forEach(function (one, index) {
      const next = fields[index + 1];
      one.enterKeyHint = next ? "next" : "send";
      one.addEventListener("keydown", function (event) { if (event.key !== "Enter" || event.isComposing) return; event.preventDefault(); if (next) next.focus(); else go.click(); });
    });
    return node;
  }
  const onItsWay = function () { CP.word(say("Your question is on its way.")); };

  // ── The Arcade ───────────────────────────────────────────────────────────
  // What the streamer can do in the game that is running: [what it is played with, as large buttons, everything else]. The others would do
  // nothing, so they get no button. The server knows whether it can be done right now, and says why not.
  // In Best Guess the answer of a question may still be unknown. Showing it then throws the question away with every guess: that asks first.
  const round = function (key, ask, gone) {
    return [[act(say("Start a quiz round"), "/api/rounds/start")], [(key === "guess" ? sure : act)(say("Show the answer now"), "/api/" + key + "/skip"), sure(say("Not this one"), "/api/" + key + "/drop", "", gone), ask, sure(say("End the round"), "/api/" + key + "/stop", "bad", gone)].filter(Boolean)];
  };
  const ARCADE = {
    titan: function () { return [[act(say("Titan rally"), "/api/titan/rally")], [act(say("Titan strikes now"), "/api/titan/strike"), sure(say("Next Titan"), "/api/titan/next")]]; },
    clash: function () { return [[act(say("Asteroid storm"), "/api/clash/storm")], [sure(say("End the round now"), "/api/clash/finish", "bad")]]; },
    comet: function () { return [[act(say("Start comet race"), "/api/comet/start")], [act(say("Boost my comet"), "/api/comet/boost"), sure(say("End the race now"), "/api/comet/finish", "bad")]]; },
    treasure: function () { return [[act(say("Fill dig energy"), "/api/treasure/refill")], [sure(say("Show where it is"), "/api/treasure/show"), sure(say("Bury a new treasure"), "/api/treasure/new")]]; },
    skyline: function () { return [[act(say("Send a storm"), "/api/skyline/storm")], [act(say("Call the storm off"), "/api/skyline/calm"), sure(say("Start a new tower"), "/api/skyline/new", "bad")]]; },
    vault: function () { return [[act(say("One more attempt"), "/api/vault/extra")], [sure(say("Show the code"), "/api/vault/show"), sure(say("A new vault"), "/api/vault/new")]]; },
    island: function () { return [[act(say("Open the line-up, or start now"), "/api/island/start"), act(say("Send the island wave"), "/api/island/wave")], [act(say("Rescue the last one who went under"), "/api/island/rescue"), sure(say("End the game"), "/api/island/stop", "bad")]]; },
    drift: function () { return [[act(say("Steer left"), "/api/drift/wheel", { side: "left" }), act(say("Steer right"), "/api/drift/wheel", { side: "right" })], [act(say("Throw in asteroids"), "/api/drift/asteroids"), sure(say("New flight"), "/api/drift/new", "bad")]]; },
    guard: function () { return [[act(say("Call the next wave"), "/api/guard/wave")], [act(say("Repair the gate"), "/api/guard/repair")]]; },
    stardrop: function () { return [[act(say("Star Drop bonus round"), "/api/stardrop/bonus")], [act(say("Move the craters"), "/api/stardrop/shuffle")]]; },
    pond: function () { return [[act(say("Feeding frenzy"), "/api/pond/frenzy")], [act(say("Change the pond's weather"), "/api/pond/weather")]]; },
    lamp: function () { return [[act(say("Fire the flare"), "/api/lamp/flare")], [act(say("Break the ice"), "/api/lamp/crack"), sure(say("New night"), "/api/lamp/night", "bad")]]; },
    versus: function () { return [[1, 2, 3, 4, 5, 6, 7].map(function (column) { return act(String(column), "/api/versus/move", { column: column }, "column"); }), [sure(say("New game"), "/api/versus/new", "bad")]]; },
    sprint: function () { return round("sprint"); },
    quiz: function () {
      const wrong = function () { return field(say("Wrong answer"), 70); };
      const live = form([field(say("Question"), 180), field(say("Right answer"), 70), wrong(), wrong(), wrong()], 5, say("Ask it now"), async function (typed) {
        const result = await CP.post("/api/quiz/ask", { text: typed[0], answers: typed.slice(1) });
        if (result.success !== false) onItsWay();
        return result;
      });
      return round("quiz", CP.button(say("Ask a question now"), function () {
        CP.sheet(say("Ask a question now"), [live, el("p", "hint", say("It comes as the next question of the round that is running, or as a round of its own while the game waits. The answers are shown in a chance order."))]);
      }));
    },
    // Best Guess takes a question whose answer nobody knows yet: the streamer does it, and then says the number. Until then the button for that stands in front.
    guess: function () {
      let over = 0, skip = null;
      const solve = form([field(say("The answer of the open question"), 14, "", "decimal")], 1, say("That is the answer"), async function (typed) {
        const result = await CP.post("/api/guess/solve", { answer: typed[0] });
        if (result.success !== false) open(false);
        return result;
      });
      const live = form([field(say("Question with a number as its answer"), 180, say("How many push-ups can I do?")), field(say("Answer, if you know it now"), 14, "", "decimal")], 1, say("Ask it now"), async function (typed) {
        const result = await CP.post("/api/guess/ask", { text: typed[0], answer: typed[1] });
        if (result.success !== false) { onItsWay(); if (!typed[1]) open(true); }
        return result;
      });
      const first = CP.button(say("The answer of the open question"), function () { CP.sheet(say("The answer of the open question"), [solve]); solve.querySelector("input").focus(); });
      function open(yes) { first.hidden = !yes; if (skip) skip.hidden = yes; clearTimeout(over); if (yes) over = setTimeout(open, 12 * 60000, false); }      // the question waits ten minutes, then the round goes on without it
      open(false);
      const all = round("guess", CP.button(say("Ask your own question"), function () {
        CP.sheet(say("Ask your own question"), [live, el("p", "hint", say("Leave the answer empty for a question whose answer only shows on stream: chat guesses, you do it, and then you type the answer here. The points are given when you do. The question waits ten minutes for it; after that the round goes on without it.")), solve]);
      }), function () { open(false); });
      skip = all[1][0];
      all[0].unshift(first);
      return all;
    },
  };

  CP.area("controls", say("Controls"), "bolt", function (area) {
    area.box.classList.add("scroll");
    const part = CP.part;

    // How something stands is an answer to a question, or it comes by itself. An answer does not count if something came by itself while it was on its way.
    const came = {};
    async function hear(what, asked, take) {
      const before = came[what], answer = await asked;
      if (answer.success !== false && came[what] === before) take(answer);
      return answer;
    }
    const news = function (what) { came[what] = (came[what] || 0) + 1; };

    // ── The streamer's own rules ───────────────────────────────────────────
    const MANY = 12;                                        // more than that, and they can be searched
    const keys = CP.box("keys own"), search = el("input"), none = CP.nothing(say("No rule has these words.")), wipe = CP.icon("close", say("Clear"), function () { search.value = ""; sift(); }), finder = CP.box("write find", search, wipe);
    const rules = part(say("Your rules"), "bolt", finder, keys, none);
    let drawn = null;
    search.type = "search"; search.autocomplete = "off"; search.enterKeyHint = "search"; search.placeholder = say("Search rules…"); search.setAttribute("aria-label", say("Search rules"));
    search.addEventListener("input", sift);
    search.addEventListener("keydown", function (event) { if (event.key === "Enter") search.blur(); });      // the keyboard of the device makes room for what was found
    finder.hidden = none.hidden = wipe.hidden = true;
    /** Shows the rules that have all the words that are searched for. */
    function sift() {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean), all = Array.from(keys.children);
      all.forEach(function (node) { node.hidden = !words.every(function (word) { return node.textContent.toLowerCase().includes(word); }); });
      wipe.hidden = !search.value;
      none.hidden = !words.length || all.some(function (node) { return !node.hidden; });
    }
    async function loadRules() {
      const data = await CP.get("/api/actions");
      if (!data.success) return;
      const all = JSON.stringify(data.rules);
      if (all === drawn) return;                            // a button that is made anew would lose the finger that is on it
      drawn = all;
      keys.replaceChildren(...data.rules.map(function (rule) {
        const node = act(rule.name, "/api/actions/" + rule.id + "/run");
        node.classList.toggle("rests", !rule.enabled);
        return node;
      }));
      finder.hidden = data.rules.length <= MANY;
      if (finder.hidden) search.value = "";
      sift();
      if (!data.rules.length) keys.append(CP.nothing(say("Rules from Actions & Events appear here as buttons.")));
    }

    // ── The Arcade game that runs ──────────────────────────────────────────
    const first = CP.box("keys"), others = CP.box("keys"), game = part("", "gamepad", first, others);
    game.hidden = true;
    let playing = "";
    CP.arcadeRuns = function (running) {
      const key = running ? running.key : "";
      if (key === playing) return;
      playing = key;
      const nodes = ARCADE[key] ? ARCADE[key]() : [[], []];
      if (key !== "versus") nodes[0].forEach(function (node) { node.classList.add("main"); });
      game.words.textContent = key === "versus" ? say("Chat versus you: your column") : running ? running.name : "";
      first.className = key === "versus" ? "keys columns" : "keys first";
      first.replaceChildren(...nodes[0]);
      others.replaceChildren(...nodes[1]);
      game.hidden = !nodes[0].length;
    };

    // ── Timer ──────────────────────────────────────────────────────────────
    const clock = el("b", "clock"), run = CP.button(say("Start"), function () { return CP.post("/api/timer/" + (CP.timer().running ? "pause" : "start")); }, "main");
    async function add(seconds) {
      const result = await CP.post("/api/timer/add", { seconds: seconds });
      if (seconds > 0 && result.timer && !result.timer.added) { CP.word(say("The timer is at its limit, so nothing was added."), true); return; }
      return result;
    }
    const step = function (label, seconds) { return CP.button(label, function () { return add(seconds); }); };
    const less = [step(say("−1 min"), -60), step(say("{0}{1} min", ["−", 5]), -300)];
    // Any number of minutes: two buttons instead of a minus sign, because the keys for numbers of many phones have none.
    const minutes = field(say("Minutes"), 5, "", "decimal"), asked = function () { return Math.round(Number(minutes.value.trim().replace(",", ".")) * 60) || 0; };
    const other = function (label, way, className, sign) {
      return CP.button(label, async function () {
        const result = await add(way * asked());
        if (!result || result.success === false) return result;      // refused, or the timer is at its limit: what was typed stays
        minutes.value = "";
        if (minutes.isConnected) CP.unsheet();
      }, className, sign);
    };
    const longer = other(say("Add"), 1, "main", "plus"), shorter = other(say("Remove"), -1, "", "minus");
    const weigh = function () { longer.disabled = asked() <= 0; shorter.disabled = longer.disabled || !CP.timeLeft(); };
    minutes.addEventListener("input", weigh);
    minutes.enterKeyHint = "done";
    minutes.addEventListener("keydown", function (event) { if (event.key !== "Enter" || event.isComposing) return; event.preventDefault(); if (!longer.disabled) longer.click(); });
    const free = CP.button(say("Other…"), function () { weigh(); CP.sheet(say("Add or remove time"), [CP.named(say("Minutes"), minutes), CP.box("keys", longer, shorter)]); minutes.focus(); });
    const timer = part(say("Timer"), "clock", clock, CP.box("keys", run, step(say("+1 min"), 60), step(say("+5 min"), 300), step(say("+10 min"), 600), step(say("{0}{1} min", ["+", 30]), 1800), ...less, free, CP.careful(say("Reset"), function () { return CP.post("/api/timer/reset"); }, "bad")));
    function tick() {
      const left = Math.ceil(CP.timeLeft());
      clock.textContent = CP.length(left, true);
      less.forEach(function (node) { node.disabled = !left; });
      timer.more.textContent = !CP.timer().server_time ? "" : CP.timer().running ? say("Running") : left ? say("Paused") : say("Finished");
    }
    CP.timerMoved = function () { run.querySelector(".label").textContent = CP.timer().running ? say("Pause") : say("Start"); timer.classList.toggle("runs", CP.timer().running); tick(); };
    CP.every(tick);
    TN.on("timer_ended", function () { CP.word(say("The subathon timer reached zero.")); area.mark(); });

    // ── Giveaway ───────────────────────────────────────────────────────────
    const PHASES = { idle: say("not running"), open: say("open"), closed: say("entries closed"), draw: say("drawing"), claim: say("waiting for the winners"), done: say("finished") };
    const STATUS = { drawn: say("is being drawn"), waiting: say("has to answer in chat"), confirmed: say("has won"), missed: say("did not answer"), replaced: say("drawn again") };
    const waits = function () { const node = el("p", "warn", say("TikTok is not connected, so nobody can take part. The clock waits until it is back.")); node.hidden = true; return node; };
    // Its buttons come and go with the phase, so another one may stand where the finger is about to land: what is pressed just after such a change does not count.
    let turned = 0, looks = "";
    const giving = function (what, fields) { return function () { return Date.now() - turned < 700 ? undefined : hear("giveaway", CP.post("/api/giveaway/" + what, fields), function (answer) { if (answer.state) takeGiveaway(answer.state); }); }; };
    const line = el("p", "hint"), held = waits(), winners = CP.box("winners");
    const draw = CP.careful(say("Draw the winners"), giving("draw"), "main"), clear = CP.button(say("Take it off the screen"), giving("clear"), "main"), open = CP.button(say("Open the giveaway"), giving("open")), close = CP.button(say("Close the entries"), giving("close")),
      more = CP.button(say("+1 min"), giving("more", { seconds: 60 })), pause = CP.button(say("Pause / go on"), giving("pause")), cancel = CP.careful(say("Cancel"), giving("cancel"), "bad");
    const giveaway = part(say("Giveaway"), "giftbox", line, held, winners, CP.box("keys", clear, open, close, draw, more, pause, cancel));
    let give = { phase: "idle", winners: [] }, told = 0;
    /** A winner, and what the streamer can do about them. Who is still being drawn is not told here before the wheel has: no name, no picture, no button. */
    function winnerRow(winner) {
      const secret = winner.status === "drawn", under = el("span", "under"), buttons = CP.box("keys");
      if (winner.here) buttons.append((winner.status === "missed" ? CP.careful : CP.button)(say("Is here"), giving("confirm", { username: winner.username }), "small main"));      // somebody else may have been drawn since, who would be out then
      if (winner.again && !secret && give.count > give.winners.length) buttons.append(CP.careful(say("Draw again"), giving("redraw", { username: winner.username }), "small"));      // with nobody left there is nothing to draw
      buttons.hidden = !buttons.childElementCount;
      const node = CP.box(["winner", winner.status].join(" "), secret ? TN.avatar("", "?", 40) : TN.avatar(winner.avatar_url, winner.nickname, 40), CP.box("words", el("b", "", secret ? "…" : winner.nickname), under), buttons);
      node.show = function (one) { under.textContent = [STATUS[one.status], one.status === "waiting" && one.left ? CP.length(leftOf(one.left, told, give.held)) : ""].filter(Boolean).join(" · "); };
      return node;
    }
    function paintGiveaway() {
      const phase = give.phase, clocked = phase === "open" && give.left !== null && give.left !== undefined;
      giveaway.more.textContent = PHASES[phase] || phase;
      line.textContent = phase === "idle" ? say("Prize, word and rules are set on the computer.")
        : [give.prize, say(TN.plural(give.count, "{0} entrant", "{0} entrants"), [TN.format(give.count)]), clocked ? CP.length(leftOf(give.left, told, give.paused || give.held)) : "", clocked && give.paused ? say("paused") : ""].filter(Boolean).join(" · ");
      held.hidden = !(give.held && ["open", "claim"].includes(phase));
      open.hidden = !["idle", "done"].includes(phase) && !(phase === "closed" && !give.count);
      open.classList.toggle("main", phase !== "done");
      close.hidden = phase !== "open";
      draw.hidden = !["open", "closed"].includes(phase) || !give.count;
      more.hidden = !clocked && phase !== "closed";         // entries that are closed open again with it
      pause.hidden = !clocked;
      clear.hidden = phase !== "done";
      cancel.hidden = ["idle", "done"].includes(phase);
      const seen = [clear, open, close, draw, more, pause].map(function (node) { return node.hidden; }).join();
      if (seen !== looks) { if (looks) turned = Date.now(); looks = seen; }
      rows(winners, give.winners || [], function (one) { return JSON.stringify([one.username, one.nickname, one.avatar_url, one.status, one.here, one.again, give.count > give.winners.length]); }, winnerRow);
    }
    function takeGiveaway(state) { give = state; told = now(); paintGiveaway(); }
    CP.every(function () { if (["open", "claim", "draw"].includes(give.phase)) paintGiveaway(); });

    // ── Everything else that is one press ──────────────────────────────────
    const sounds = part(say("Sounds and chat"), "megaphone", CP.box("keys", act(say("Stop speech"), "/api/audio/clear"), act(say("Skip sound"), "/api/audio/skip"), CP.careful(say("Clear chat"), function () { return CP.post("/api/chat/remove", { all: true }); })));

    // ── The wheel ──────────────────────────────────────────────────────────
    const result = el("p", "hint"), turns = el("p", "hint"), leftOver = el("p", "hint names");
    const waiting = function (what) { return function () { return hear("wheel", CP.post("/api/wheel/waiting/" + what), function (answer) { if (answer.waiting) takeSpins(answer.waiting); }); }; };
    const spinThem = CP.button(say("Spin them now"), waiting("spin")), spinKeys = CP.box("keys", spinThem, CP.careful(say("Clear"), waiting("clear"), "bad"));
    const wheel = part(say("Wheel of Fortune"), "wheel", CP.box("keys", act(say("Spin the wheel"), "/api/wheel/spin", undefined, "main")), result, turns, leftOver, spinKeys);
    function takeSpins(queue) {
      turns.textContent = queue.count ? say(TN.plural(queue.count, "{0} spin is waiting", "{0} spins are waiting"), [TN.format(queue.count)]) : "";
      leftOver.textContent = queue.left_over ? [say(TN.plural(queue.left_over, "{0} spin is left over from the last time.", "{0} spins are left over from the last time."), [TN.format(queue.left_over)]), (queue.names || []).join(", ")].filter(Boolean).join(" ") : "";
      turns.hidden = !queue.count;
      leftOver.hidden = spinThem.hidden = !queue.left_over;
      spinKeys.hidden = !queue.count && !queue.left_over;
    }
    function takeResult(label, by) { result.textContent = label ? say(by ? "Last result: {0} (spun by {1})" : "Last result: {0}", [label, by]) : ""; result.hidden = !label; }

    // ── Goals ──────────────────────────────────────────────────────────────
    const goalRows = CP.box("lines"), goals = part(say("Goals"), "levelup", goalRows);
    let wanted = [];
    function goalRow(goal) {
      const value = el("b"), change = function (mode) { return function () { return hear("goals", CP.post("/api/goals/" + goal.id + "/change", { mode: mode, amount: 1 }), function (answer) { if (answer.goal) takeGoals(wanted.map(function (one) { return one.id === answer.goal.id ? answer.goal : one; })); }); }; };
      const minus = CP.icon("minus", goal.name + ": " + say("One less"), change("subtract")), node = CP.box("row", el("span", "", goal.name), value, minus, CP.icon("plus", goal.name + ": " + say("One more"), change("add")));
      node.show = function (one) { value.textContent = TN.format(one.current_value) + " / " + TN.format(one.target_value); minus.disabled = !one.current_value; };
      return node;
    }
    function takeGoals(all) {
      wanted = all;
      rows(goalRows, all.filter(function (goal) { return goal.active; }), function (goal) { return goal.id + " " + goal.name; }, goalRow);
      goals.hidden = goalRows.hidden;
    }

    // ── The small games ────────────────────────────────────────────────────
    const SMALL = [["pointsdrop", say("Points drop"), say("End now")], ["poll", say("Poll"), say("Stop")], ["penalty", say("Penalty Battle"), say("Stop")], ["coinmatch", say("Coin Match"), say("Stop")], ["battle", say("Gift Battle"), say("Stop")]];
    const small = {}, still = waits(), smallBox = CP.box("small"), wins = el("b", "", "0 / 0");
    SMALL.forEach(function (entry) {
      const key = entry[0], one = small[key] = { state: {}, told: 0, word: "", under: el("span", "under"), text: el("p", "hint"), bars: CP.box("tallies"), best: CP.box("podium"), shown: null, turned: 0 };
      const press = function (what) {
        return function () {
          if (Date.now() - one.turned < 1000) return undefined;      // it was the other button a moment ago: starting again would wipe the result that has just come
          return hear(key, CP.post("/api/games/" + key + "/" + what), function (answer) { if (answer.state) takeGame(key, answer.state); });
        };
      };
      one.start = CP.button(say("Start"), press("start"), "small");
      one.stop = CP.careful(entry[2], press("stop"), "small main");
      one.stop.hidden = true;
      one.shown = CP.box("outcome", one.text, one.bars, one.best);
      one.shown.hidden = true;
      smallBox.append(CP.box("one", CP.box("row", CP.box("words", el("span", "", entry[1]), one.under), one.start, one.stop), one.shown));
    });
    const win = function (amount) { return function () { return hear("wingoal", CP.post("/api/games/wingoal/add", { amount: amount }), function (answer) { if (answer.state) takeGame("wingoal", answer.state); }); }; };
    smallBox.append(CP.box("one", CP.box("row", el("span", "", say("Win Goal")), wins, CP.icon("minus", say("One less"), win(-1)), CP.icon("plus", say("One more"), win(1)))));

    /** What there is to see of a game: a word on how it stands, a line, bars that share a whole, and the best ones. */
    const OUTCOME = {
      pointsdrop: function (state) {
        const names = (state.winners || []).map(function (one) { return one.nickname; }).join(", ");
        return { word: state.running ? say("{0} left", [TN.format(state.left)]) : "", text: names && !state.running ? say("Caught last time: {0}", [names]) : names };
      },
      poll: function (state) {
        const shown = state.running || state.total;
        return { word: state.running ? say("voting") : typeof state.winner === "number" ? say("decided") : state.total ? say("closed") : "", text: shown ? state.question : "",
          bars: shown && (state.options || []).map(function (option, index) {
            const votes = (state.counts || [])[index] || 0;
            return { name: index + 1 + "  " + option, count: votes, words: say(TN.plural(votes, "{0} vote", "{0} votes"), [TN.format(votes)]), won: !state.running && state.winner === index };
          }) };
      },
      penalty: function (state) {
        const keeper = state.keeper ? say("In goal: {0}", [state.keeper.nickname]) : state.running ? say("Nobody in goal") : "";
        return { word: state.running ? say("running") : "", text: [state.running || state.goals || state.saves ? say("Goals scored: {0} · Saves: {1}", [TN.format(state.goals), TN.format(state.saves)]) : "", keeper].filter(Boolean).join(" · "),
          best: (state.ranking || []).map(function (one) { return [one, one.goals + " / " + one.shots]; }) };
      },
      coinmatch: function (state) {
        return { word: state.running ? say("running") : state.winner ? say("won by {0}", [state.winner.nickname]) : "", best: (state.ranking || []).map(function (one) { return [one, say(TN.plural(one.coins, "{0} coin", "{0} coins"), [TN.format(one.coins)])]; }) };
      },
      battle: function (state) {
        return { word: state.running ? say("running") : state.winner ? say("{0} won", [state[state.winner + "_label"]]) : "",
          bars: (state.running || state.left || state.right) && ["left", "right"].map(function (side) { return { name: state[side + "_label"], count: state[side] || 0, words: TN.format(state[side]), won: !state.running && state.winner === side }; }) };
      },
    };
    function barRow(one) {
      const number = el("b"), fill = el("i"), node = CP.box("tally", CP.box("top", el("span", "", one.name), number), CP.box("line", fill));
      node.show = function (next) {
        fill.style.width = next.share + "%";
        number.textContent = next.words + " · " + next.share + "%";
        node.classList.toggle("won", next.won);
      };
      return node;
    }
    function bestRow(one, index) {
      const value = el("b"), node = CP.box("ranked", el("span", "rank", String(index + 1)), TN.avatar(one[0].avatar_url, one[0].nickname, 28), el("span", "name", one[0].nickname), value);
      node.show = function (next) { value.textContent = next[1]; };
      return node;
    }
    /** How the game stands, and what is left of its time. One that lasts until it is ended has none. */
    function under(one) {
      const state = one.state, clocked = state.running && state.remaining > 0;
      one.under.textContent = [one.word, clocked ? CP.length(leftOf(state.remaining, one.told, state.held)) : ""].filter(Boolean).join(" · ");
      one.under.hidden = !one.under.textContent;
    }
    function takeGame(key, state) {
      if (key === "wingoal") wins.textContent = TN.format(state.wins) + " / " + TN.format(state.target);
      const one = small[key];
      if (!one) return;
      const out = OUTCOME[key](state), whole = (out.bars || []).reduce(function (sum, bar) { return sum + bar.count; }, 0);
      Object.assign(one, { state: state, told: now(), word: state.held ? say("paused") : out.word });
      if (one.start.hidden !== Boolean(state.running)) { one.turned = Date.now(); one.start.hidden = Boolean(state.running); one.stop.hidden = !state.running; }
      one.text.textContent = out.text || "";
      one.text.hidden = !out.text;
      rows(one.bars, (out.bars || []).map(function (bar) { return Object.assign({ share: whole ? Math.round(bar.count / whole * 100) : 0 }, bar); }), function (bar, index) { return index + " " + bar.name; }, barRow);
      rows(one.best, (out.best || []).slice(0, 3), function (best, index) { return JSON.stringify([index, best[0].username, best[0].nickname, best[0].avatar_url]); }, bestRow);
      one.shown.hidden = one.text.hidden && one.bars.hidden && one.best.hidden;
      still.hidden = !Object.keys(small).some(function (name) { return small[name].state.held; });
      under(one);
    }
    CP.every(function () { Object.keys(small).forEach(function (key) { if (small[key].state.running) under(small[key]); }); });
    const games = part(say("Games"), "trophy", still, smallBox);

    area.box.append(rules, game, sounds, timer, giveaway, wheel, goals, games);

    // ── News ───────────────────────────────────────────────────────────────
    let entered = 0;                                        // how often somebody came in: these news say only how many there are
    TN.sync(function () {
      const before = Object.assign({}, came), counted = entered;
      loadRules();
      CP.timerMoved();
      return Promise.all([
        hear("giveaway", CP.get("/api/giveaway"), function (answer) { if (entered !== counted) answer.state.count = give.count; takeGiveaway(answer.state); }),
        hear("wheel", CP.get("/api/wheel"), function (answer) { takeSpins(answer.waiting); }),
        hear("result", CP.get("/api/events?limit=60"), function (answer) { const spun = answer.events.find(function (event) { return event.type === "wheel"; }); if (spun) takeResult(spun.data.label, spun.nickname || spun.username); }),
        hear("goals", CP.get("/api/goals"), function (answer) { takeGoals(answer.goals); }),
        CP.get("/api/games").then(function (answer) { if (answer.success) Object.keys(answer.games).forEach(function (key) { if (came[key] === before[key]) takeGame(key, answer.games[key]); }); }),
      ]);
    });
    TN.on("giveaway_updated", function (data) { news("giveaway"); takeGiveaway(data.state); });
    TN.on("giveaway_entered", function (data) { entered += 1; give.count = data.count; paintGiveaway(); });
    TN.on("wheel_waiting", function (data) { news("wheel"); takeSpins(data); });
    TN.on("live_event", function (event) { if (event.type === "wheel") { news("result"); takeResult(event.label, event.nickname); } });
    TN.on("goals_updated", function (data) { news("goals"); takeGoals(data.goals); });
    TN.on("game_updated", function (data) { news(data.game); takeGame(data.game, data.state); });
    TN.on("setup_loaded", loadRules);                       // under the same numbers there may be other rules now
    area.seen = loadRules;
    setInterval(function () { if (area.open && !document.hidden) loadRules(); }, 15000);
    paintGiveaway(); takeSpins({}); takeResult(""); takeGoals([]);
  });
})();
