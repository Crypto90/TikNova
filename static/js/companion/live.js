/* The Companion, area Live: how the stream is doing, read from an arm's length. It also fills the strip at the top, which
   stays in sight whatever else is open. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, $ = CP.$;
  const WORDS = { connected: say("Connected"), paused: say("Paused"), connecting: say("Connecting…"), offline: say("Offline"), error: say("Problem"), idle: say("Not connected") };
  let status = { state: "idle", username: "", error: "", stats: {} }, timer = { running: false, remaining: 0, ends_at: 0 }, goals = [];

  // ── The strip ────────────────────────────────────────────────────────────
  function figure(key, art, label) {
    const node = CP.box("figure f-" + key, TN.art(art, 20), el("b", "", "0"));
    node.title = label;
    node.setAttribute("aria-label", label);
    $("figures").append(node);
    return node;
  }
  const strip = { viewers: figure("viewers", "eye", say("Viewers")), likes: figure("likes", "thumb", say("Likes")), coins: figure("coins", "coin", say("Coins")), timer: figure("timer", "clock", say("Timer")) };
  const onAir = function () { return (status.state === "connected" || status.state === "paused") && status.stats.began ? CP.now() - status.stats.began : -1; };
  CP.timeLeft = function () { return timer.running ? Math.max(0, timer.ends_at - CP.now()) : Math.max(0, timer.remaining); };
  CP.timer = function () { return timer; };

  CP.area("live", say("Live"), "bars", function (area) {
    area.box.classList.add("scroll");
    const state = CP.box("state"), name = el("b", "who"), why = el("p", "why"), again = CP.button(say("Connect"), function () { return CP.post("/api/tiktok/connect"); }, "main");
    state.append(name, again);
    const viewers = el("b", "huge", "0"), most = el("span", "under"), air = el("b", "", "–"), hero = CP.box("hero", CP.box("watching", TN.art("eye", 44), CP.box("", viewers, el("span", "under", say("Viewers"))), most), CP.box("on-air", el("span", "under", say("Time on air")), air));
    const tiles = CP.box("tiles"), tile = {};
    [["likes", "thumb", say("Likes")], ["diamonds", "coin", say("Coins")], ["followers", "heart", say("New followers")], ["gifts", "giftbox", say("Gifts")], ["shares", "share", say("Shares")], ["subscribers", "star", say("New subscribers")]].forEach(function (entry) {
      tile[entry[0]] = el("b", "", "0");
      tiles.append(CP.box("tile", TN.art(entry[1], 30), CP.box("", tile[entry[0]], el("span", "under", entry[2]))));
    });
    const clock = el("b", "clock", "00:00:00"), clockWord = el("span", "under"), clockCard = CP.box("card timer", TN.art("clock", 34), CP.box("", clock, clockWord));
    const goalBox = CP.box("goals");
    area.box.append(state, why, hero, tiles, clockCard, goalBox);

    function paint() {
      const stats = status.stats, live = status.state === "connected" || status.state === "paused";
      document.body.dataset.air = status.state;
      $("air-word").textContent = WORDS[status.state] || WORDS.idle;
      name.textContent = status.username ? "@" + status.username : say("No TikTok name yet");
      why.textContent = status.error && !live ? say(status.error) : status.username ? "" : say("Enter your TikTok name on the computer, on the Live page.");
      why.hidden = !why.textContent;
      again.hidden = !status.username || live || status.state === "connecting" || status.state === "offline";
      viewers.textContent = TN.short(stats.viewers);
      most.textContent = stats.peak_viewers ? say("Most so far: {0}", [TN.short(stats.peak_viewers)]) : "";
      Object.keys(tile).forEach(function (key) { tile[key].textContent = TN.short(stats[key]); });
      strip.viewers.lastChild.textContent = TN.short(stats.viewers);
      strip.likes.lastChild.textContent = TN.short(stats.likes);
      strip.coins.lastChild.textContent = TN.short(stats.diamonds);
      tick();
    }
    function tick() {
      const time = onAir(), left = Math.ceil(CP.timeLeft());
      air.textContent = time < 0 ? "–" : CP.length(time);
      $("air-time").textContent = time < 0 ? "" : CP.length(time);
      clock.textContent = CP.length(left, true);
      strip.timer.lastChild.textContent = CP.length(left);
      clockWord.textContent = timer.running ? say("Timer is running") : left ? say("Timer is paused") : say("Timer");
      clockCard.classList.toggle("runs", timer.running);
      strip.timer.classList.toggle("none", !timer.running);
    }
    function paintGoals() {
      const active = goals.filter(function (goal) { return goal.active; });
      goalBox.hidden = !active.length;
      goalBox.replaceChildren(CP.head(say("Goals")), ...active.map(function (goal) {
        const part = goal.target_value ? Math.min(1, goal.current_value / goal.target_value) : 0, fill = el("i"), line = CP.box("line", fill);
        fill.style.width = part * 100 + "%";
        return CP.box("goal" + (part >= 1 ? " full" : ""), CP.box("top", el("span", "", goal.name), el("b", "", TN.short(goal.current_value) + " / " + TN.short(goal.target_value))), line);
      }));
    }
    const load = async function () {
      const answer = await CP.get("/api/status");
      if (answer.success) { status = answer; paint(); }
    };
    TN.sync(async function () {
      const [, time, wanted] = await Promise.all([load(), CP.get("/api/timer"), CP.get("/api/goals")]);
      if (time.success) { timer = time.timer; CP.setClock(timer.server_time); CP.timerMoved(); }
      if (wanted.success) { goals = wanted.goals; paintGoals(); }
      tick();
    });
    TN.on("stats", function (stats) { Object.assign(status.stats, stats); paint(); });
    TN.on("tiktok_status", load);                           // it says what changed, the page wants to know how it stands
    TN.on("timer_updated", function (next) { timer = next; CP.setClock(next.server_time); tick(); CP.timerMoved(); });
    TN.on("goals_updated", function (data) { goals = data.goals; paintGoals(); });
    CP.every(tick);
    paint();
  });
  CP.timerMoved = function () {};                           // controls.js puts its own in here
})();
