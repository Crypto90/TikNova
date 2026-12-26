/* Which gift on TikTok, or how many bits on Twitch, set off which effect: the presets that set all of it with one press, the player's own ones, and
   another gift for one effect. Nothing is drawn here; the pages are in static/js/alone/crowd.js. The sums are those of TikNova (static/js/gift_sets.js).
   They know gifts by their names. Bits go through them as if the number were a name, so there is one way to do it for both platforms.

     ALONE.presets.of(who)           for the game this page plays on "tiktok" or "twitch". It gives
       .asks(effect)                 the gift or the number of bits that sets it off now, "" for nothing
       .sets(), .mine()              the presets as this platform sees them, the player's own ones at the end; the own ones alone
       .follows()                    { set, changed: steps } the preset the game follows, or null: a mixture of the player's own
       .before()                     what the game had before a preset was pressed, or null
       .choose(id), .exchange(effect, value), .setting(name, value)      change the game, and the other one as well if that is wanted
       .save(), .keep(id), .rename(id, name), .remove(id)      the player's own presets. save() gives the new one, or null if there are too many
       .worth()                      [{ step, coins }] from how much on what is not in the list sets off which help, the cheapest first
       .price(value), .taken(effect, value)      what it costs, or null; the other effect this sets off already, or ""
     ALONE.presets.together(on)      whether a change counts for both games; without `on` it only says so
     ALONE.presets.sign()            is another text as soon as anything here is different

   What is kept is called gift_presets, as in TikNova: { own: [{ id, name, taps, help1 … trouble6, bits_help1 … bits_trouble6 }], before: { home, shine },
   all, pressed: { home: { tiktok: id } } }. An own preset has the gifts and the bits; on the page of one platform only its part is set and changed. */
(function () {
  "use strict";
  const say = TN.say, SETS = GIFT_SETS, KEPT = "gift_presets", MOST = 30, LONGEST = 60, GAMES = ["home", "shine"], presets = ALONE.presets = {};
  /** The bits of the presets, in the order of GIFT_SETS.STEPS: the helps, then the troubles. "busy" is what a game starts with (PLAYED.GAMES). */
  const BITS = { busy: [10, 50, 200, 500, 25, 75, 100, 150, 250, 1000], even: [25, 100, 250, 600, 50, 75, 150, 300, 500, 2500], earn: [50, 200, 500, 1000, 100, 150, 300, 600, 1500, 5000], big: [100, 500, 1000, 2500, 200, 300, 750, 1500, 5000, 10000] };
  const ON_TWITCH = { even: say("Joining in starts at {0} bits, big effects cost clearly more.", [BITS.even[0]]), earn: say("Every effect has its price. For streams in which many bits are given."), big: say("Few but big moments. For special evenings.") };
  const THEIRS = SETS.SETS.map(function (set) { const all = Object.assign({}, set, { name: say(set.name), text: say(set.text), tag: set.tag ? say(set.tag) : "" }); SETS.STEPS.forEach(function (step, n) { all["bits_" + step] = BITS[set.id][n]; }); return all; });

  // ── What is kept ──
  const kept = function () { const all = ALONE.kept(KEPT) || {}; return { own: Array.isArray(all.own) ? all.own : [], before: all.before || {}, all: all.all !== false, pressed: all.pressed || {} }; };
  const keep = function (what) { ALONE.keep(KEPT, Object.assign(kept(), what)); };
  presets.together = function (on) { if (on !== undefined) keep({ all: !!on }); return kept().all; };
  presets.sign = function () { const now = configOf(ALONE.world()); return JSON.stringify([kept(), Object.keys(now).filter(function (name) { return /^(gift_|bits_|taps$|others$)/.test(name); }).map(function (name) { return now[name]; })]); };

  /** The settings of a game. That of the page is asked, the other one stands still: what is kept of it, over what it starts with. */
  const configOf = function (game) { return game === ALONE.world() ? ALONE.now().config : Object.assign(PLAYED.asks(PLAYED.GAMES[game], true), ALONE.kept(game)); };
  const put = function (game, what) { if (game === ALONE.world()) ALONE.choose(what); else ALONE.keep(game, Object.assign({}, ALONE.kept(game), what)); };

  // ── The two platforms ──
  const each = function (run) { const all = {}; SETS.STEPS.forEach(function (step) { all[step] = run(step); }); return all; };
  const bits = function (value) { const many = Math.floor(Number(value)); return many > 0 ? String(many) : ""; };
  const SIDES = {
    tiktok: {
      view: function (_game, config) { return config; }, sends: function (changes) { return changes; }, seen: function (set) { return set; },
      part: function (set) { return Object.assign(each(function (step) { return set[step] || ""; }), { taps: set.taps }); },
      price: function (name) { const gift = ALONE.viewers.gift(name); return gift && gift.coins || null; },
    },
    twitch: {                                                      // nobody can tap there, so there are no likes
      view: function (game, config) { const all = {}; Object.values(SETS.GAMES[game]).forEach(function (effect) { all["gift_" + effect] = bits(config["bits_" + effect]); }); return all; },
      sends: function (changes) { const all = {}; Object.keys(changes).forEach(function (name) { all[name.replace("gift_", "bits_")] = Number(changes[name]) || 0; }); return all; },
      seen: function (set) { return Object.assign({ id: set.id, name: set.name, tag: set.tag, own: set.own, text: ON_TWITCH[set.id] || set.text }, each(function (step) { return bits(set["bits_" + step]); })); },
      part: function (set) { const all = {}; SETS.STEPS.forEach(function (step) { all["bits_" + step] = Number(set[step]) || 0; }); return all; },
      price: Number,
    },
  };

  presets.of = function (who) {
    const game = ALONE.world(), side = SIDES[who], it = {}, steps = SETS.steps(game);
    const view = function (one) { return side.view(one, configOf(one)); }, from = function (one) { return SETS.from(one, view(one)); };
    const both = function () { return [game].concat(kept().all ? GAMES.filter(function (other) { return other !== game; }) : []); };
    const last = function (one) { return (kept().pressed[one] || {})[who]; };
    const pressed = function (games, id) { const all = kept().pressed; games.forEach(function (one) { all[one] = Object.assign({}, all[one]); all[one][who] = id; }); keep({ pressed: all }); };
    /** What this game has now, as a preset for both platforms. */
    const whole = function () { return Object.keys(SIDES).reduce(function (all, name) { return Object.assign(all, SIDES[name].part(SETS.from(game, SIDES[name].view(game, configOf(game))))); }, {}); };
    const before = function (one) {
      const set = kept().before[one], seen = set && side.seen(Object.assign({ id: "before", name: say("What you had before"), text: say("Your own mixture, from before you pressed a preset.") }, set));
      return seen && steps.some(function (step) { return seen[step]; }) && !SETS.same(one, seen, from(one)) ? seen : null;
    };
    const freeName = function () { const own = kept().own; for (let n = 1; ; n++) { const name = say("My preset {0}", [n]); if (!own.some(function (one) { return one.name === name; })) return name; } };
    const change = function (id, what) { keep({ own: kept().own.map(function (one) { return one.id === id ? Object.assign({}, one, what) : one; }) }); };

    it.asks = function (effect) { return view(game)["gift_" + effect] || ""; };
    it.price = side.price;
    it.mine = function () { return kept().own.map(function (set) { return side.seen(Object.assign({}, set, { text: say("Put together by you."), own: true })); }); };
    it.sets = function () { return THEIRS.map(side.seen).concat(it.mine()); };
    it.follows = function () { return SETS.current(game, view(game), it.sets(), last(game)); };
    it.before = function () { return before(game); };
    it.empty = function () { const now = from(game); return steps.every(function (step) { return !now[step]; }); };
    it.worth = function () { return configOf(game).others ? SETS.worth(game, view(game), side.price) : []; };
    it.taken = function (effect, value) { return value && Object.values(SETS.GAMES[game]).find(function (other) { return other !== effect && SETS.key(it.asks(other)) === SETS.key(value); }) || ""; };

    /** A game that had a mixture of the player's own keeps it as "What you had before". Pressed, that one gives every game back what it had itself. */
    it.choose = function (id) {
      const plan = both().map(function (one) { return [one, id === "before" ? before(one) : it.sets().find(function (set) { return set.id === id; })]; }).filter(function (one) { return one[1]; }), old = kept().before;
      plan.forEach(function (one) {
        const now = from(one[0]);
        if (steps.some(function (step) { return now[step]; }) && !it.sets().some(function (set) { return SETS.same(one[0], set, now); })) old[one[0]] = Object.assign({}, old[one[0]], side.part(now));
      });
      keep({ before: old }); pressed(plan.map(function (one) { return one[0]; }), id);
      plan.forEach(function (one) { put(one[0], side.sends(SETS.changes(one[0], one[1], view(one[0])))); });
    };
    /** Another gift for one effect: whatever had it before gets the one that is free now. The same step changes in the other game. */
    it.exchange = function (effect, value) {
      const step = {}; step[SETS.stepOf(game, effect)] = String(value || "");
      const changes = SETS.changes(game, step, view(game)); put(game, side.sends(changes));
      both().slice(1).forEach(function (other) { put(other, side.sends(SETS.changes(other, SETS.stepsOf(game, changes), view(other)))); });
    };
    it.setting = function (name, value) { const what = {}; what[name] = value; both().forEach(function (one) { put(one, what); }); };

    it.save = function () {
      const own = kept().own; if (own.length >= MOST) return null;
      const made = Object.assign({ id: Math.random().toString(16).slice(2, 10) + own.length, name: freeName() }, whole());
      keep({ own: own.concat(made) }); pressed([game], made.id);      // it is lit from now on, also when its gifts are those of another preset
      return made;
    };
    it.keep = function (id) { change(id, side.part(from(game))); };
    it.rename = function (id, name) { const good = Array.from(String(name).trim().replace(/\s+/g, " ")).slice(0, LONGEST).join("").trim(); if (good) change(id, { name: good }); return !!good; };
    it.remove = function (id) { keep({ own: kept().own.filter(function (one) { return one.id !== id; }) }); };
    return it;
  };
})();
