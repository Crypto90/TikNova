/* Which gift sets off which effect in a game the streamer plays: the presets, and the sums that put one into a game. Data and pure functions
   only, without a page and without a server: the dashboard uses them (static/js/dashboard/giftsets.js), and so can a game on its own.
   A game calls its effects as it likes; here an effect is a step: help1 is the weakest help, trouble6 the worst trouble. A preset names a gift
   for every step, so one preset fits every game. What it says goes through say(…); whoever shows it translates it. Prices are not kept here. */
"use strict";
window.GIFT_SETS = (function () {
  const say = function (text) { return text; };
  const RENAMED = { "hand hearts": "hand heart" };              // an old name is as good as the new one: the same list as in tiknova/gifts.py
  const HELPS = ["help1", "help2", "help3", "help4"], TROUBLES = ["trouble1", "trouble2", "trouble3", "trouble4", "trouble5", "trouble6"], STEPS = HELPS.concat(TROUBLES);
  const GAMES = {                                               // step -> effect. Lamplighter has five troubles: it leaves out the third step
    home: { help1: "helper", help2: "turbo", help3: "crew", help4: "bubbles", trouble1: "popcorn", trouble2: "spill", trouble3: "sock", trouble4: "dark", trouble5: "pillows", trouble6: "party" },
    shine: { help1: "drone", help2: "turbo", help3: "crew", help4: "wave", trouble1: "dust", trouble2: "slime", trouble3: "jam", trouble4: "blackout", trouble5: "storm", trouble6: "airlock" },
    lamp: { help1: "spark", help2: "boost", help3: "shower", help4: "supernova", trouble1: "cloud", trouble2: "frost", trouble4: "hole", trouble5: "eclipse", trouble6: "newmoon" },
  };
  // "Lots going on" is what every game starts with (GIFTS in home.py, shine.py and lamp.py), so it is the one that is lit for whoever never changed a gift.
  const SETS = [
    { id: "busy", name: say("Lots going on"), text: say("Cheap, so that something happens all the time. Good for small streams."), taps: 100,
      help1: "Rose", help2: "Finger Heart", help3: "Doughnut", help4: "Galaxy", trouble1: "TikTok", trouble2: "Ice Cream Cone", trouble3: "GG", trouble4: "Perfume", trouble5: "Hand Heart", trouble6: "Lion" },
    { id: "even", name: say("Balanced"), tag: say("Recommended"), text: say("Joining in starts at 1 coin, big effects cost clearly more. Good for most streams."), taps: 200,
      help1: "Rose", help2: "Doughnut", help3: "Paper Crane", help4: "Money Gun", trouble1: "TikTok", trouble2: "Perfume", trouble3: "Hand Heart", trouble4: "Boxing Gloves", trouble5: "Swan", trouble6: "Whale Diving" },
    { id: "earn", name: say("Earn more"), text: say("Every effect has its price. For streams in which many gifts are sent."), taps: 300,
      help1: "Finger Heart", help2: "Paper Crane", help3: "Corgi", help4: "Galaxy", trouble1: "Perfume", trouble2: "Hand Heart", trouble3: "Boxing Gloves", trouble4: "Swan", trouble5: "Whale Diving", trouble6: "Flying Jets" },
    { id: "big", name: say("Big gifts"), text: say("Few but big moments. For matches and special evenings."), taps: 500,
      help1: "Doughnut", help2: "Corgi", help3: "Galaxy", help4: "Motorcycle", trouble1: "Hand Heart", trouble2: "Boxing Gloves", trouble3: "Swan", trouble4: "Whale Diving", trouble5: "Flying Jets", trouble6: "Lion" },
  ];
  const TAPS = [100, 200, 300, 500, 0];                          // likes for a viewer's own helper: what can be chosen with a click, 0 is off
  const BANDS = [{ fit: true }, { from: 1, to: 9 }, { from: 10, to: 98 }, { from: 99, to: 299 }, { from: 300, to: 999 }, { from: 1000, to: 4999 }, { from: 5000, to: Infinity }];

  /** What a gift is compared by: capital letters and spaces too many do not count, and an old name is as good as the new one (as in tiknova/gifts.py). */
  const key = function (name) { const low = String(name || "").trim().replace(/\s+/g, " ").slice(0, 60).trim().toLowerCase(); return RENAMED[low] || low; };
  const steps = function (game) { return STEPS.filter(function (step) { return GAMES[game][step]; }); };
  const stepOf = function (game, effect) { return steps(game).find(function (step) { return GAMES[game][step] === effect; }); };
  const NAMED = new Set(SETS.flatMap(function (set) { return STEPS.map(function (step) { return key(set[step]); }); }));      // the gifts of the presets: most streamers know them

  /** The settings of a game, seen as a preset: only the steps the game has. */
  function from(game, config) {
    const set = {};
    steps(game).forEach(function (step) { set[step] = String(config["gift_" + GAMES[game][step]] || "").trim(); });
    if (config.taps !== undefined) set.taps = config.taps;
    return set;
  }
  /** The same, whole: what is kept as a preset has all ten steps, and likes. What the game does not have comes from `like`, the preset it follows, so a
      preset made there fits the other games. If that gift does something else here already, the step gets a free trouble that costs about as much as the
      steps beside it. `price` as in worth(). */
  function whole(game, config, like, price) {
    const set = from(game, config), other = like || SETS[1], cost = price || function () { return null; }, taken = function (name) { return STEPS.some(function (step) { return key(set[step]) === key(name); }); };
    if (set.taps === undefined) set.taps = other.taps;
    STEPS.filter(function (step) { return set[step] === undefined; }).forEach(function (step) {
      const at = STEPS.indexOf(step), near = [set[STEPS[at - 1]], set[STEPS[at + 1]]].map(cost).filter(Boolean), middle = near.reduce(function (sum, coins) { return sum + Math.log(coins) / near.length; }, 0);
      const free = SETS.flatMap(function (one) { return TROUBLES.map(function (trouble) { return one[trouble]; }); }).filter(function (name) { return !taken(name); }), far = function (name) { return Math.abs(Math.log(cost(name) || 1) - middle); };
      set[step] = !other[step] || !taken(other[step]) ? other[step] || "" : free.sort(function (a, b) { return far(a) - far(b); })[0] || "";
    });
    return set;
  }
  const same = function (game, one, other) { return steps(game).every(function (step) { return key(one[step]) === key(other[step]); }); };
  /** The preset a game follows, and the steps in which it differs. It is worked out from the gifts, so it is never out of date. When less than half
      of them fit it is a mixture of one's own: null. If two fit alike, `last` (an id) decides, the one that was pressed. Likes do not count. */
  function current(game, config, sets, last) {
    const now = from(game, config), all = steps(game);
    let best = null;
    sets.forEach(function (set) {
      const changed = all.filter(function (step) { return key(set[step]) !== key(now[step]); });
      if (!best || changed.length < best.changed.length || (changed.length === best.changed.length && set.id === last)) best = { set: set, changed: changed };
    });
    return best && best.changed.length <= all.length / 2 ? best : null;
  }
  /** What to send to a game so that it follows `wanted`: a whole preset or some of its steps. A gift can do one thing only, so whoever had one of
      these gifts before gets the one that became free: the two change places. Likes that were switched off stay off. */
  function changes(game, wanted, config) {
    const now = from(game, config), mine = steps(game).filter(function (step) { return wanted[step] !== undefined; }), after = Object.assign({}, now), send = {};
    mine.forEach(function (step) { after[step] = wanted[step]; });
    steps(game).filter(function (step) { return !mine.includes(step) && now[step]; }).forEach(function (step) {
      const rival = mine.find(function (one) { return key(after[one]) === key(now[step]); });
      if (!rival) return;
      after[step] = "";
      after[step] = [now[rival]].concat(mine.map(function (one) { return now[one]; })).find(function (name) { return !name || !steps(game).some(function (one) { return key(after[one]) === key(name); }); }) || "";
      mine.push(step);
    });
    mine.forEach(function (step) { send["gift_" + GAMES[game][step]] = after[step]; });
    if (wanted.taps !== undefined && config.taps) send.taps = wanted.taps;
    return send;
  }
  /** The steps behind what was sent to one game, to do the same in another one. */
  function stepsOf(game, sent) {
    const set = {};
    steps(game).forEach(function (step) { const name = sent["gift_" + GAMES[game][step]]; if (name !== undefined) set[step] = name; });
    return set;
  }
  /** From how many coins on a gift that is not in the list sets off which help, the cheapest first. The strongest help it pays for is the one
      (by_worth in tiknova/hosted.py), so one that costs more than a stronger one never has its turn. `price(name)` is null when nobody knows it. */
  function worth(game, config, price) {
    const now = from(game, config), found = [];
    HELPS.slice().reverse().forEach(function (step) {
      const coins = now[step] ? price(now[step]) : null;
      if (coins && !found.some(function (one) { return one.coins <= coins; })) found.unshift({ step: step, coins: coins });
    });
    return found;
  }
  /** The gifts of the picker in their order: `gifts` of the band (a place in BANDS), or those with `find` in their name. "Fitting" is what costs about
      as much as `near`, and the gift that is set; without `near` it is the gifts people know. These (of the presets, and `known`) come first, then the
      others by their price. */
  function pick(gifts, ask) {
    const band = BANDS[ask.band || 0], near = ask.near || 0, known = ask.known || new Set(), word = String(ask.find || "").trim().replace(/\s+/g, " ").toLowerCase(), chosen = key(ask.value);
    const rank = function (gift) { return NAMED.has(key(gift.name)) || known.has(key(gift.name)) ? 0 : 1; }, far = function (gift) { return Math.abs(Math.log(gift.coins / near)); };
    return gifts.filter(function (gift) {
      if (word) return gift.name.toLowerCase().includes(word);
      return band.fit ? key(gift.name) === chosen || (near ? gift.coins >= near * 0.45 && gift.coins <= near * 2.3 : rank(gift) === 0) : gift.coins >= band.from && gift.coins <= band.to;
    }).sort(function (a, b) {
      return rank(a) - rank(b) || (band.fit && near && !word && rank(a) ? far(a) - far(b) : 0) || a.coins - b.coins || a.name.localeCompare(b.name);
    });
  }
  return { SETS: SETS, GAMES: GAMES, STEPS: STEPS, TAPS: TAPS, BANDS: BANDS, key: key, steps: steps, stepOf: stepOf, from: from, whole: whole, same: same, current: current, changes: changes, stepsOf: stepsOf, worth: worth, pick: pick };
})();
