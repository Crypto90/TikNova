/* The Companion, area Games: a gift preset with one touch, for VacuumAdventure, Station Shine and Lamplighter. Presets are made, renamed and deleted on
   the computer, and the switch "For all games" stands there, too; here it says in words which games a touch changes. The computer puts the preset into
   the games and says which one they follow (tiknova/giftsets.py). What TikNova's own ones are called stands in static/js/gift_sets.js. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, FEW = 10, SOON = 250;      // presets at first; news of the computer come in threes, one for every game
  const GAMES = { home: "VacuumAdventure", shine: "Station Shine", lamp: "Lamplighter" };
  const write = function (node, text) { if (node.textContent !== text) node.textContent = text; };

  /** The part with the presets: node, and show(game) for the game whose presets it holds ("" for none). */
  CP.giftSets = function (area) {
    const known = {}, tiles = new Map();                     // what the computer said last for each game, and the button of every preset
    let game = "", turn = 0, timer = 0, whole = false, asking = "";      // asking: the game a question is on its way for, and nothing has happened since
    const about = el("p", "hint"), note = el("p", "hint"), grid = CP.box("presets"), more = CP.button(say("Load more"), function () { whole = true; paint(); }, "small", "down");
    const part = CP.part("", "giftbox", about, grid, more, note);
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", say("Presets"));
    part.classList.add("gift-sets");
    part.more.dir = "auto";
    part.hidden = true;

    const own = function (id) { return GIFT_SETS.SETS.find(function (one) { return one.id === id; }); };
    const nameOf = function (one) { return own(one.id) ? say(own(one.id).name) : one.id === "before" ? say("What you had before") : one.name; };
    /** The button of a preset. It is made once: what changes is written into it, so nothing is replaced under a finger. */
    function tile(one) {
      let made = tiles.get(one.id);
      if (!made) {
        made = { name: el("b"), range: el("span", "under"), node: el("button", "preset") };
        made.name.dir = "auto";
        made.node.type = "button";
        made.node.append(CP.box("words", made.name, CP.box("range", TN.art("coin", 16), made.range)), CP.sign("check", 18));
        CP.press(made.node, function () { return choose(one.id); });
        tiles.set(one.id, made);
      }
      const on = known[game].preset === one.id;
      write(made.name, nameOf(one));
      write(made.range, !one.most ? "–" : one.least === one.most ? TN.format(one.most) : say("{0} to {1}", [TN.format(one.least), TN.format(one.most)]));
      made.node.classList.toggle("on", on);
      made.node.setAttribute("aria-pressed", String(on));
      return made.node;
    }
    function paint() {
      const now = known[game];
      part.hidden = !now;
      if (!now) return;
      const follows = now.sets.find(function (one) { return one.id === now.preset; });
      write(part.words, say("Gifts in {0}", [GAMES[game]]));
      write(part.more, follows && now.sets.length > FEW ? nameOf(follows) : "");      // in a long list the one that is lit may be far below
      write(about, now.all ? say("One touch on a preset changes the gifts in VacuumAdventure, Station Shine and Lamplighter together.") : say("One touch on a preset changes only the gifts in {0}.", [GAMES[game]]));
      if (now.sets.indexOf(follows) >= FEW) whole = true;      // the one that counts is always in sight
      const shown = whole ? now.sets : now.sets.slice(0, FEW), nodes = shown.map(tile);
      tiles.forEach(function (_one, id) { if (!shown.some(function (one) { return one.id === id; })) tiles.delete(id); });
      if (grid.children.length !== nodes.length || nodes.some(function (node, index) { return grid.children[index] !== node; })) grid.replaceChildren(...nodes);
      more.hidden = shown.length === now.sets.length;
      write(note, now.mixture ? say("This is your own mixture.") : now.changed && follows ? say("{0} is changed.", [nameOf(follows)]) : "");
      note.hidden = !note.textContent;
    }
    function take(answer, mine) {
      if (!answer.success || mine !== turn) return;          // something newer was asked for meanwhile
      known[answer.game] = answer;
      if (answer.game === game) paint();
    }
    async function choose(id) {
      const mine = ++turn;
      asking = "";
      const result = await CP.post("/api/gifts/choose", { game: game, id: id });
      take(result, mine);
      if (result.success === false) soon();                  // perhaps it was deleted on the computer
      return result;
    }
    async function load() {
      if (!game || game === asking || !area.open || document.hidden) return;      // whoever comes back asks again
      const mine = ++turn;
      asking = game;
      const answer = await CP.get("/api/gifts/choice?game=" + game);
      if (mine === turn) asking = "";
      take(answer, mine);
    }
    /** Something was changed, here or on the computer: what is on its way may be from before. */
    function soon() { if (!timer) timer = setTimeout(function () { timer = 0; asking = ""; load(); }, SOON); }

    ["gift_choice", "gift_presets", "setup_loaded"].forEach(function (event) { TN.on(event, soon); });
    ["home", "shine", "lamp"].forEach(function (key) { TN.on(key + "_updated", function (data) { if (data.event === "config") soon(); }); });      // a single gift was exchanged
    TN.sync(function () { asking = ""; return load(); });
    /** The area knows its game only after its own first answer, so whoever opens the page here asks now. */
    function show(next) {
      if (next === game) return;
      game = next;
      paint();
      load();
    }
    return { node: part, load: load, show: show };
  };
})();
