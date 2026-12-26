/* The Companion, area Live: the match that runs, ours on the left, read from an arm's length. The computer says how it stands whenever something
   changes (tiknova/matches.py), and in between the seconds are counted here. Without a match there is nothing, not even a gap. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const ENDS = { won: say("You won"), lost: say("You lost"), draw: say("A draw") };
  const SIZES = [0, 60, 44, 36];                             // the pictures of a side, by how many stand beside each other
  const write = function (node, text) { if (node.textContent !== text) node.textContent = text; };
  /** How wide a number is, in heights of its letters: what stands between its digits is half as wide as they are. */
  const wide = function (text) { return Array.from(text).reduce(function (sum, sign) { return sum + (/[.,'’\s]/.test(sign) ? .34 : .66); }, 0); };

  CP.match = function () {
    let match = null, at = 0, heard = 0, asks = 0, looked = -5000;      // how it stands, when the computer said so, and how often it has; the next look because of somebody ignored, and the last one
    const views = [side("ours"), side("theirs")], clock = el("b", "left"), bonus = el("span", "bonus"), line = CP.box("forces"), others = CP.box("rest");
    const sides = CP.box("sides", views[0].faces, CP.box("middle", clock, bonus), views[1].faces), scores = CP.box("scores", views[0].points, views[1].points);
    const box = CP.box("card match", sides, CP.box("players", views[0].names, views[1].names), scores, line, others);
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", say("Match"));
    line.setAttribute("aria-hidden", "true");
    box.hidden = true;

    function side(which) {
      const view = { faces: CP.box("faces"), names: el("b", "names-of"), points: el("b", "points"), drawn: "" };
      view.faces.classList.add(which);
      view.names.classList.add(which);
      return view;
    }
    /** Whoever has no name is the opponent: nobody has told it, or the streamer ignores them (tiknova/companion.py). */
    const known = function (who) { return who.name ? who : { name: say("Opponent"), avatar_url: "" }; };
    const score = function (one) { return one.points === null ? "–" : TN.format(one.points); };
    const names = function (people) { return people.map(function (who) { return el("bdi", "", who.name); }); };

    function paint() {
      box.hidden = !match;
      if (!match) return;
      const rest = match.sides.slice(2), played = match.sides.some(function (one) { return one.points; });
      const most = Math.max(match.sides[0].people.length, match.sides[1].people.length), size = SIZES[Math.min(most, 3)];
      views.forEach(function (view, index) {
        const one = match.sides[index], people = one.people.map(index ? known : function (who, place) { return place ? known(who) : who; }), drawn = JSON.stringify([size, people]);
        write(view.points, score(one));
        if (view.drawn === drawn) return;                    // a picture that is loaded anew flickers
        view.drawn = drawn;
        view.faces.replaceChildren(...people.map(function (who) { return TN.avatar(who.avatar_url, who.name, size); }));
        view.names.replaceChildren(...names(people));        // one below the other: a long name does not push the next one out of sight
      });
      scores.style.setProperty("--wide", wide(views[0].points.textContent + views[1].points.textContent).toFixed(2));
      if (line.children.length !== match.sides.length) line.replaceChildren(...match.sides.map(function () { return el("i"); }));
      match.sides.forEach(function (one, index) { line.children[index].style.flexGrow = played ? one.points || 0 : 1; });
      others.hidden = !rest.length;                          // everybody against everybody: the best of the others stands on the right, the rest here
      others.replaceChildren(...rest.map(function (one) {
        const inside = el("span", "");
        names(one.people.map(known)).forEach(function (name, index) { inside.append(...(index ? [" & ", name] : [name])); });
        return CP.box("chip", inside, el("b", "", score(one)));
      }));
      box.dataset.end = match.over ? match.result || "over" : "";
      const words = match.over || match.left === null;
      clock.classList.toggle("word", words);
      sides.classList.toggle("above", words || most > 2);    // between the pictures there is room for a clock, not for "Unentschieden"
      tick();
    }
    function tick() {
      if (!match) return;
      const gone = (performance.now() - at) / 1000, more = match.over ? null : match.bonus, left = function (seconds) { return CP.length(Math.ceil(Math.max(0, seconds - gone))); };
      write(clock, match.over ? ENDS[match.result] || say("The match is over") : match.left === null ? say("Match") : left(Math.min(match.left, match.most + gone)));
      write(bonus, !more ? "" : more.in !== undefined ? say("x{0} in {1}", [more.times, left(more.in)]) : say("x{0} for {1}", [more.times, left(more.for)]));
      bonus.hidden = !more;
      bonus.classList.toggle("now", Boolean(more && more.in === undefined));
    }
    function take(now) { match = now && now.sides ? now : null; at = performance.now(); paint(); }      // not the time of day: a phone may put that right in the middle of a match

    /** How it stands now: one that runs already, and what was missed. */
    async function look() {
      const before = heard, answer = await CP.get("/api/stats");
      if (answer.success && before === heard) take(answer.match);      // what was said meanwhile is newer
    }
    TN.on("match", function (now) { heard += 1; take(now); });
    TN.sync(look);
    TN.on("leaderboard_changed", function () {               // perhaps the computer has ignored somebody who plays. It says so in a busy stream every few seconds
      if (match && !asks) asks = setTimeout(function () { asks = 0; looked = performance.now(); look(); }, Math.max(1000, looked + 5000 - performance.now()));
    });
    document.addEventListener("visibilitychange", function () { if (match && !document.hidden) look(); });      // the seconds stood still while the phone was asleep
    CP.every(tick);
    return box;
  };
})();
