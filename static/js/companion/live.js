/* The Companion, area Live: how the stream is doing, read from an arm's length, and the viewers behind the numbers. It also fills the
   strip at the top, which stays in sight whatever else is open. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, $ = CP.$, kept = CP.kept;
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
    [["likes", "thumb", say("Likes")], ["diamonds", "coin", say("Coins")], ["followers", "heart", say("New followers")], ["gifts", "giftbox", say("Gifts")], ["messages", "chat", say("Messages")], ["shares", "share", say("Shares")], ["subscribers", "star", say("New subscribers")]].forEach(function (entry) {
      tile[entry[0]] = el("b", "", "0");
      const inside = [TN.art(entry[1], 30), CP.box("", tile[entry[0]], el("span", "under", entry[2]))], opens = CP.given[entry[0]], node = opens ? el("button", "tile opens") : CP.box("tile", ...inside);
      if (opens) { node.type = "button"; node.append(...inside, CP.sign("down", 16)); node.addEventListener("click", opens); }      // a list stands behind this number
      tiles.append(node);
    });
    const clock = el("b", "clock", "00:00:00"), clockWord = el("span", "under"), clockCard = CP.box("card timer", TN.art("clock", 34), CP.box("", clock, clockWord));
    const match = CP.match(), goalBox = CP.box("goals"), clocks = CP.clockStrip = CP.box("chips");      // the World Clock fills it (clock.js)
    clocks.hidden = true;
    area.box.append(state, why, match, hero, clocks, tiles, clockCard, goalBox, viewersPart(area));

    function paint() {
      const stats = status.stats, live = status.state === "connected" || status.state === "paused";
      document.body.dataset.air = status.state;
      $("air-word").textContent = WORDS[status.state] || WORDS.idle;
      name.textContent = status.username ? "@" + status.username : say("No TikTok name yet");
      why.textContent = status.error && !live ? TN.sayDone(status.error) : status.username ? "" : say("Enter your TikTok name on the computer, on the Live page.");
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

  // ── The viewers of this stream ───────────────────────────────────────────
  // Who did most, or who is here: one list, the same as behind the numbers in the dashboard. A touch shows everything about one of them.
  function viewersPart(area) {
    const RANKS = [["here", "eye", say("Here now")], ["coins", "coin", say("Gift coins")], ["likes", "thumb", say("Likes")], ["messages", "chat", say("Messages")], ["shares", "share", say("Shares")], ["time", "clock", say("Time here")]];
    const DID = { chat: say("wrote"), emote: say("wrote"), gift: say("sent a gift"), like: say("liked"), follow: say("followed"), share: say("shared the stream"), subscribe: say("subscribed"), join: say("joined") };
    const FEW = 10, ALL = 100, PAUSE = 10000, REST = 30000;      // viewers at first, and with a touch; how soon the list may be asked for again, and when at the latest: the time people are here goes on without any news
    let by = RANKS.some(function (one) { return one[0] === kept.rank; }) ? kept.rank : "coins", most = FEW, asked = -REST, news = true, turn = 0, unfolded = false, answer = null;
    const rows = new Map(), list = CP.box("people"), gone = CP.box("people"), about = el("p", "hint"), nobody = CP.nothing(say("Nobody yet. The list fills up while you are live."));
    const more = CP.button(say("Load more"), function () { most = ALL; return rank(); }, "small", "down");
    const fold = CP.button(say("Recently here"), function () { unfolded = !unfolded; paint(); }, "small", "down"), number = el("b");
    fold.append(number);
    const ranks = CP.choice(RANKS.map(function (one) { return [one[0], one[2]]; }), by, function (next) {
      if (next === by) return;
      by = kept.rank = next; most = FEW;
      CP.keep();
      rank().then(function (result) { if (result && result.success === false) CP.problem(result.error); });
    });
    const part = CP.part(say("Viewers of this stream"), "trophy", ranks, about, list, more, fold, gone, nobody);
    about.hidden = more.hidden = fold.hidden = gone.hidden = nobody.hidden = true;

    const long = function (seconds) { const minutes = Math.floor((seconds || 0) / 60); return minutes < 60 ? say("{0} min", [minutes]) : Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + " h"; };
    const did = function (who) {
      if (who.ago === null || who.ago === undefined) return say("in TikTok's own viewer list");
      return (DID[who.sign] || say("was active")) + " · " + (who.ago < 60 ? say("just now") : say("{0} min ago", [Math.floor(who.ago / 60)]));
    };
    const write = function (node, text) { if (node.textContent !== text) node.textContent = text; };
    /** The row of a viewer. It is made once: what changes in it is written into it, so nothing is replaced under a finger. */
    function row(who, place, under) {
      let one = rows.get(who.username);
      if (!one) {
        one = { place: el("i"), face: el("span", "face"), name: el("b"), fresh: el("span", "newcomer", say("new")), under: el("span", "under"), value: el("b", "value") };
        one.node = el("button", "viewer");
        one.node.type = "button";
        one.name.dir = "auto";
        one.node.append(one.place, one.face, CP.box("words", CP.box("called", one.name, one.fresh), one.under), one.value);
        one.node.addEventListener("click", function () { person(one.who); });
        rows.set(who.username, one);
      }
      if (!one.who || one.who.avatar_url !== who.avatar_url) one.face.replaceChildren(TN.avatar(who.avatar_url, who.nickname, 36));
      one.who = who;
      write(one.place, place);
      one.place.hidden = !place;
      write(one.name, who.nickname);
      one.fresh.hidden = !who.new;
      write(one.under, under);
      one.under.hidden = !under;
      write(one.value, answer.by === "here" || answer.by === "time" ? long(who.time) : TN.short(who[answer.by]));      // of the list that is shown: another one may be on its way
      return one.node;
    }
    function put(box, nodes) { if (box.children.length !== nodes.length || nodes.some(function (node, index) { return box.children[index] !== node; })) box.replaceChildren(...nodes); }
    function paint() {
      if (!answer) return;
      const here = answer.by === "here", all = answer.viewers || [], viewers = all.slice(0, most), late = here ? answer.recent || [] : [], recent = late.slice(0, most), everybody = new Set(viewers.concat(recent).map(function (who) { return who.username; }));
      rows.forEach(function (_one, username) { if (!everybody.has(username)) rows.delete(username); });
      put(list, viewers.map(function (who, index) { return row(who, here ? "" : String(index + 1), here ? did(who) : ""); }));
      put(gone, unfolded ? recent.map(function (who) { return row(who, "", say("last seen {0} min ago", [Math.max(1, Math.floor(who.ago / 60))])); }) : []);
      about.hidden = !here || answer.known < 2;
      if (!about.hidden) write(about, answer.total > answer.known ? say("{0} are watching, {1} of them are known by name. The others watch silently.", [TN.format(answer.total), TN.format(answer.known)]) : say("{0} are here and known by name.", [TN.format(answer.known)]));
      more.hidden = most === ALL || (all.length <= most && !(unfolded && late.length > most));
      fold.hidden = !recent.length;
      fold.setAttribute("aria-expanded", String(unfolded));
      fold.classList.toggle("open", unfolded);
      write(number, recent.length + (late.length > most || late.length === ALL ? "+" : ""));
      gone.hidden = !unfolded || !recent.length;
      nobody.hidden = viewers.length + recent.length > 0;
    }
    async function rank() {
      const mine = ++turn;
      asked = Date.now();
      news = false;
      const next = await CP.get("/api/stats/top?by=" + by + "&limit=" + (most === ALL ? ALL : most + 1));      // one more than is shown: it tells whether there are more
      if (mine !== turn) return null;                       // another choice meanwhile
      if (next.success === false) { news = true; return next; }
      answer = next;
      paint();
      return null;
    }

    /** One viewer: everything they did in this stream, and whether they are ignored. */
    let sheet = null;                                       // what the sheet shows, while it is open
    function person(who) {
      const hold = CP.box("keys"), name = el("b", "", "@" + who.username), what = el("span", "under", who.new ? say("new") : say("regular"));
      sheet = { node: hold, who: who };
      paintPerson();
      CP.sheet(who.nickname, [CP.box("whose", TN.avatar(who.avatar_url, who.nickname, 48), CP.box("words", name, what)),
        CP.box("tiles", ...RANKS.slice(1).map(function (one) { return CP.box("tile", TN.art(one[1], 30), CP.box("", el("b", "", one[0] === "time" ? long(who.time) : TN.format(who[one[0]])), el("span", "under", one[2]))); })), hold]);
    }
    function paintPerson() { sheet.node.replaceChildren(CP.ignored.button(sheet.who.username, sheet.who.nickname, "")); }
    CP.ignored.watch(function (first) {                     // here or on another device: the list is another one now
      if (sheet && sheet.node.isConnected) paintPerson();
      if (!first) { news = true; asked = -REST; }
    });

    area.seen = function () { if (Date.now() - asked >= PAUSE) rank(); };
    CP.every(function () { const since = Date.now() - asked; if (area.open && TN.socket.connected && since >= (news ? PAUSE : REST)) rank(); });
    TN.on("stats", function () { news = true; });
    TN.on("leaderboard_changed", function () { news = true; });      // somebody was ignored, or is not any more
    TN.sync(function () { news = true; });
    return part;
  }
})();
