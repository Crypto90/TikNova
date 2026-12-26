/* The rules of the 3D games the streamer plays (VacuumAdventure, Station Shine): rounds, records, the tour, the vote for the next
   place, which gift does what, the charged breath, gift power. No page, no server and no clock of its own: what happens goes in,
   and what it means comes out, so the same rules run in a window on a computer, on a phone and on a TV.

   They are the same rules as hosted.Played in tiknova/hosted.py. tests/test_played.py plays the same rounds with both and compares every
   answer, every message and every state: whoever changes one of them changes the other, until TikNova uses these here as well.

   const game = PLAYED.open(PLAYED.GAMES.home, host)
     host.clock()                          seconds, as Date.now() / 1000 gives them
     host.random()                         0 to 1, as Math.random does
     host.store.get(name), .set(name, value)   plain values that are kept; get gives null for what was never kept. A copy each time
     host.emit(name, data)                 what the window and the settings are told: "home_event", "home_updated", "arcade_gift"
     host.decks, host.skins                the places there are, in the order of the tour, and what the robot can wear
     host.known(), host.playable()         all places, also those that came later, and the ones that are open here (else: decks)
     host.about(deck), host.face(deck)     what the page does not know of a place that is newer than itself; how it looks in a list
     host.asks()                           may the chat be asked where to go next: is there one, and is it not busy with another question
     host.connected()                      is the chat there right now: a vote waits for it
     host.avatar(username, link), host.currency(), host.earn(person, coins)
     host.gift(name)                       what is known of a gift: { name: as TikTok writes it now, coins: 0 if nobody knows its price, image_url }, or nothing
     host.alone                            true: the game can be played without viewers. While no chat is there, things happen by themselves now and then
                                           (settings "surprises", "surprise_feast", "surprise_peak" and "surprise_off", a list of what must not come), and cleaning charges the
                                           breath. A round can be started in a size of its own: post("play", { deck, size }). TikNova has none of this
     host.rows()                           and there: what else the viewers can do on Twitch, for the list they read: [[in words, the effect]]
     host.joined()                         and there: whose viewers play along, "tiktok", "twitch" or "" for nobody's. What a gift sets off on TikTok is
                                           set in "gift_<effect>", by its name; on Twitch in "bits_<effect>", by how many bits are cheered. Twitch has
                                           no likes, so cleaning goes on to charge the breath there. "surprise_live": things happen by themselves with viewers, too

   game.post(action, data)                 what the window says and the player does: seat, leave, report, won, begin, pulse, try, new, play, then, reset
   game.configure(changes)                 the settings; game.now() and game.places() read
   game.gift(event), .like(event), .chat(event), .support(event)      as TikNova has them. From Twitch: a gift is { gift: "100 Bits", … } or names what it sets
                                           off, { effect }; a support can also be a "raid" or "gifted" (subs for others)
   game.forget(names)                      these viewers are gone from the stream at once, however the names are spelled; without names: all of them
   game.tick()                             four times a second
   Every answer is { success: true, … } or { success: false, error: "…" }. */
(function () {
  "use strict";
  const PLAYED = window.PLAYED = {};
  const PAUSE_SECONDS = 24;                                       // a won round is celebrated before the next one starts
  const VOTE_SECONDS = 34;                                        // and so long if the chat votes meanwhile: it sees the stream some seconds late and has to type
  const CHOICES = 3, VOTERS_MOST = 20000;
  const FACES = 5;                                                // so many of those who voted for a place are shown beside it
  const LATE_SECONDS = 20;                                        // a number that comes so long after the vote was meant for it: it does not count any more, but it is not read aloud either
  const HOLD_SECONDS = 120;                                       // how long a vote waits for a lost connection to the chat: the streamer wants to play on
  const SEAT_SECONDS = 6;                                         // a window that has not reported for this long has been closed
  const FIRST_COST = 40, PULSE_MINUTES = 0.75;                    // likes that charge the pulse, and how long this chat needs for one
  const TAP_SECONDS = 5, TAP_LEAST = 1.5, TAP_SHARE = 0.8;        // tap power: the likes of the last seconds, against what this chat taps in a minute
  const TAPPERS_MOST = 3000;
  const HEAT_MINUTES = 5, HEAT_LEAST = 120, HEAT_SHARE = 0.6;     // gift power: a gift counts against what this chat gives in a few minutes, or against this many coins if that is more
  const HEAT_COOLS = 0.009, HEAT_AFTER = 0.3;                     // how much of it is lost in a second (half of that while the viewers tap), and what is left after the peak
  const PEOPLE_MOST = 600, HEARD_MOST = 3000, PICTURE_MOST = 600000;
  const GIFTS_KEPT = 40, GIFT_SECONDS = 1.5, GIFT_AGE = 1800;     // gifts that come while a round is celebrated: so many wait, one after the other, and not longer than this
  const SILENT = 5, BEAT = 5;                                     // no look at the clock for longer than this: the app was closed, or the computer slept; how often the last look is written down
  const SAVE_SECONDS = 10;
  // Alone: how far apart what happens by itself is, in seconds of play, and how often it is trouble if the last thing was a help. After trouble a help always comes:
  // so of three things one is trouble, of five two, of two one. "all" of the troubles, or only the gentle ones
  const SURPRISES = { off: null, seldom: { every: [120, 180], trouble: 1 / 2 }, sometimes: { every: [60, 90], trouble: 2 / 3, all: true }, often: { every: [30, 50], trouble: 1, all: true } };
  const QUIET_SECONDS = 45, QUIET_SHARE = 0.12, WARN_SECONDS = 3;  // nothing at the beginning of a round, nothing any more when it is almost clean, and trouble is announced
  const BREATH_SHARE = 0.22;                                      // so much of a place has to be cleaned to charge the breath
  const REPORT_SECONDS = 3;                                       // the window reports every two seconds while the round runs: after a longer silence it stands still
  const QUALITIES = ["high", "low"], SIZES = ["small", "medium", "large"];
  const SWITCHES = { enabled: false, sound: true, volume: 70, ambience: true, music_volume: 70 };
  const MAPS = ["people", "guests", "taps", "votes"];             // by name of the viewer, in the order they came: an object would put a viewer called "123" first
  const BITS = " Bits";                                           // what Twitch calls its coins, in every language
  const SIGNS = " .,!?()[]*'\"\u201c\u201d\u201e\u2018\u2019\u00ab\u00bb\u2026\u3002\u3001\ufe0f\u20e3";      // what stands around an answer: "B)", "42!", the frame of a 3 typed as a picture (rounds.SIGNS)

  // ── Numbers and words as the server reads them ──
  /** A whole number inside its limits, or the one that stands for anything that is no number. */
  const whole = function (value, other, low, high) {
    let number = typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : typeof value === "string" && /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(value) ? Number(value) : NaN;
    number = Number.isFinite(number) ? Math.trunc(number) + 0 : other;
    if (low !== undefined) number = Math.max(low, number);
    if (high !== undefined) number = Math.min(high, number);
    return number;
  };
  /** Rounded to so many places. What lies exactly in the middle goes to the even one, as on the server: both have to say the same. */
  const round = function (value, places) {
    const near = Number(value.toFixed(places)), half = value * Math.pow(2, places + 1);
    if (!Number.isInteger(half) || Number.isInteger(half / 2)) return near;
    const scale = Math.pow(10, places), below = Math.floor(value * scale);
    return value * scale - below === 0.5 ? (below % 2 ? below + 1 : below) / scale : near;
  };
  const yes = function (value) { return Array.isArray(value) ? value.length > 0 : value && typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value); };
  const text = function (value) { return typeof value === "string" ? value : typeof value === "number" && value ? String(value) : ""; };
  const short = function (value, most) { return Array.from(value).slice(0, most).join(""); };
  const strip = function (word, signs) {
    const all = Array.from(word); let from = 0, to = all.length;
    while (from < to && signs.includes(all[from])) from += 1;
    while (to > from && signs.includes(all[to - 1])) to -= 1;
    return all.slice(from, to).join("");
  };
  /** Which of the choices a message means, counted from 0: "2", "#2", "2!" or a 2 typed as a picture, in any script. -1: it is no number. */
  const number = function (message) {
    const said = Array.from(strip(text(message).normalize("NFKC"), SIGNS).replace(/^[# ]+/, ""));
    if (said.length !== 1 || !/^\p{Nd}$/u.test(said[0])) return -1;
    const code = said[0].codePointAt(0); let zero = code;
    while (/^\p{Nd}$/u.test(String.fromCodePoint(zero - 1))) zero -= 1;      // the ten digits of a script stand in a row that begins with its 0, and some rows follow one another without a gap
    return (code - zero) % 10 - 1;
  };
  const sum = function (list, of) { return list.reduce(function (all, one) { return all + of(one); }, 0); };
  const RENAMED = new Map([["hand hearts", "hand heart"]]);        // as in tiknova/gifts.py: TikTok gives a gift another name now and then, and what a streamer has set with the old one goes on working
  /** A gift's name as it is kept. TikTok writes a few with two spaces or with one at the end. */
  const giftName = function (name) { return short(text(name).trim().replace(/\s+/g, " "), 60).trim(); };
  /** What a gift is compared by: capital letters and spaces too many do not count, and an old name is as good as the new one. */
  const giftKey = PLAYED.giftKey = function (name) { const known = giftName(name).toLowerCase(); return RENAMED.get(known) || known; };

  /** The settings that say what sets off what, as a game has them at first: a gift for each effect and, for the game on its own, bits on Twitch. */
  PLAYED.asks = function (what, alone) {
    const all = {};
    what.helps.concat(what.troubles).forEach(function (effect) { all["gift_" + effect] = what.gifts[effect]; if (alone) all["bits_" + effect] = what.twitch.bits[effect]; });
    return Object.assign(all, { others: true, taps: 100 });
  };

  PLAYED.open = function (what, host) {
    const key = what.key, effects = what.helps.concat(what.troubles), decks = host.decks || [], skins = host.skins || [], store = host.store;
    const known = host.known || function () { return decks; }, playable = host.playable || function () { return decks; };
    const about = host.about || function () { return {}; }, face = host.face || function () { return {}; };
    const defaults = Object.assign({}, SWITCHES, what.peak ? { escalate: true } : {}, { size: "medium", quality: "high", autopilot: false, hud: true, coins: 50 }, PLAYED.asks(what, host.alone),
      decks.length ? { deck: "tour", vote: true } : {}, skins.length ? { skin: skins[0], paint: "", light: "" } : {},
      host.alone ? { enabled: true, coins: 0, surprises: "seldom", surprise_feast: false, surprise_peak: false, surprise_off: [], surprise_live: false } : {});
    const joined = function () { return host.joined ? host.joined() : ""; };
    /** The gift that sets this off, as the viewers read it, or nothing. */
    const asked = function (now, effect) { if (joined() !== "twitch") return text(now["gift_" + effect]).trim(); const bits = whole(now["bits_" + effect], 0, 0); return bits ? bits + BITS : ""; };
    const gifted = function (name) { const one = host.gift(name) || {}; return { name: one.name || giftName(name), coins: one.coins || 0, image: one.image_url || "" }; };
    const seat = { page: "", at: 0 };
    let recent = [], paid = [], kept = null;                      // [when, how many]: the likes of the last minute, the coins of the last minutes; the game itself
    const tapped = new Map();                                     // who has tapped since the window was last told
    const voters = new Map();                                     // who has voted for the next place, as the window shows them
    const marks = { dirty: false, saved: 0, priced: 0, charged: 0, told: 0, open: false, event: 0, power: 0, heat: 0, cooled: 0, shown: 0, voted: false, late: 0, lateUntil: 0, held: 0, runs: 0 };
    const watch = { at: null, gap: 0, before: null, written: 0 };

    // ── What is kept ──
    const settings = function () { return Object.assign({}, defaults, store.get(key)); };
    const set = function (changes) { store.set(key, Object.assign({}, store.get(key), changes)); };
    const chance = function (list) { return list[Math.floor(host.random() * list.length)]; };
    const mixed = function (list) {
      const all = list.slice();
      for (let n = all.length - 1; n > 0; n--) { const other = Math.floor(host.random() * (n + 1)), one = all[n]; all[n] = all[other]; all[other] = one; }
      return all;
    };
    /** The place the streamer wants to stay in, or nothing: then it is a tour. */
    const stays = function () { const deck = decks.length ? settings().deck : ""; return playable().includes(deck) ? deck : ""; };
    /** The place that was set for the next round, or nothing: then the chat, the tour or the place they stay in decides. */
    const wanted = function (game) { return decks.length && playable().includes(game.next) ? game.next : ""; };
    /** Where the tour goes: by chance to a place nobody has played in since it began. When all of them have had their turn, it begins again. */
    const tour = function (game) {
      if (!decks.length) return "";
      const open = playable();
      let rest = open.filter(function (deck) { return deck !== game.deck && !(game.toured || []).includes(deck); });
      if (!rest.length) { game.toured = []; rest = open.filter(function (deck) { return deck !== game.deck; }); }
      return chance(rest.length ? rest : open);
    };
    /** Whether anybody has done anything in this round. One that nobody has touched is simply the place that stands ready. */
    const begun = function (game) { return game.phase !== "play" || Boolean(game.elapsed || game.snapshot || game.people.size); };
    const sized = function () { const size = settings().size; return SIZES.includes(size) ? size : "medium"; };
    /** What a new round starts with. "size" is how the game was set when it began. */
    const fresh = function (count, deck, voted) {
      return { round: count, deck: deck, size: sized(), voted: Boolean(voted), vote: [], votes: new Map(), live: false, still: 0, seed: 1 + Math.floor(host.random() * 2147483647), phase: "play", ends_at: 0,
        total: 0, dirt: 0, elapsed: 0, people: new Map(), named: [], taps: new Map(), snapshot: "" };
    };
    const first = function () {
      return Object.assign(fresh(1, stays() || (decks.length ? playable()[0] : "")), { next: "", toured: [], guests: new Map(), meter: 0, cost: FIRST_COST, ready: false, records: {}, been: [], won: 0, last: null });
    };
    const load = function () {
      if (kept) return kept;
      kept = first();
      const stored = store.get(key + "_game") || {};
      MAPS.forEach(function (name) { if (stored[name]) stored[name] = new Map(Array.isArray(stored[name]) ? stored[name] : Object.entries(stored[name])); });      // TikNova keeps them as objects
      return Object.assign(kept, stored);
    };
    const save = function () {
      const game = Object.assign({}, load());
      MAPS.forEach(function (name) { if (game[name]) game[name] = Array.from(game[name]); });
      store.set(key + "_game", game); Object.assign(marks, { dirty: false, saved: host.clock() });
    };
    /** What the player has switched off one by one. */
    const unwanted = function (now) { return Array.isArray(now.surprise_off) ? now.surprise_off.filter(function (one) { return effects.includes(one); }) : []; };
    /** Whether this round is played alone and in peace: nothing happens by itself, and nothing has. Its times are kept apart from the others. */
    const calm = function (game) { return Boolean(host.alone) && !SURPRISES[settings().surprises] && !(game.alone && game.alone.seed === game.seed && game.alone.stirred); };
    /** The fastest round in the place that is played, for every size it was cleaned in: { size: seconds }. Each of them is a star. */
    const times = function (game) { return (game[calm(game) ? "calm" : "records"] || {})[game.deck || ""] || {}; };
    const starred = function (game, size) { return ["records", "calm"].some(function (kept_) { return size in ((game[kept_] || {})[game.deck || ""] || {}); }); };
    const sizeOf = function (game) { return game.size === undefined ? sized() : game.size; };
    const isOpen = function () { return Boolean(seat.page) && host.clock() - seat.at <= SEAT_SECONDS; };

    // ── People ──
    const personOf = function (game, event) {
      let person = game.people.get(event.username);
      if (!person) {
        if (game.people.size >= PEOPLE_MOST) {                    // a very long round: the one who did least makes room
          let least = null;
          game.people.forEach(function (one) { if (!least || one.cleaned + one.dirtied < least.cleaned + least.dirtied) least = one; });
          game.people.delete(least.username);
        }
        person = { username: event.username, nickname: event.username, avatar: "", cleaned: 0, dirtied: 0 };
        game.people.set(event.username, person);
      }
      person.nickname = event.nickname || person.nickname; person.avatar = event.avatar_remote || person.avatar;
      return person;
    };
    const card = function (person) { return { username: person.username, nickname: person.nickname, avatar_url: host.avatar(person.username, person.avatar || null), cleaned: person.cleaned, dirtied: person.dirtied }; };
    const best = function (game, did, most) {
      return Array.from(game.people.values()).sort(function (a, b) { return b[did] - a[did]; }).slice(0, most).filter(function (person) { return person[did] > 0; }).map(card);
    };
    const helpers = function (game) { return Array.from(game.people.values()).filter(function (person) { return person.cleaned; }).length; };

    // ── The chat votes for the next place ──
    const counted = function (game) { const votes = Array.from((game.votes || new Map()).values()); return (game.vote || []).map(function (_deck, n) { return votes.filter(function (one) { return one === n; }).length; }); };
    /** Who voted last for each of the choices, the newest one first: so many as the window has room for. */
    const faces = function (game) {
      const all = (game.vote || []).map(function () { return []; });
      Array.from(game.votes || new Map()).reverse().forEach(function (one) {
        const name = one[0], those = all[one[1]];
        if (those && those.length < FACES) those.push(voters.get(name) || { username: name, nickname: name, avatar_url: host.avatar(name, null) });      // the app was started again since
      });
      return all;
    };
    /** What the chat can still choose from: nothing any more as soon as the streamer chooses a place or switches the vote off. */
    const choices = function (game) { return wanted(game) || stays() || !settings().vote ? [] : game.vote || []; };
    /** The places the chat can choose from when a round is won: up to three, drawn from the six nobody has played in for longest. None if
        the next place is set or the streamer stays in one, has switched the vote or the whole game off for viewers or has only one place, and none while nobody can be asked. */
    const ballot = function (game) {
      const open = decks.length ? playable() : [], now = settings();
      if (open.length < 2 || wanted(game) || stays() || !(now.enabled && now.vote) || !host.asks()) return [];
      const been = new Map((game.been || []).concat(game.deck).map(function (deck, at) { return [deck, at]; })), since = function (deck) { return been.has(deck) ? been.get(deck) : -1; };
      const others = mixed(open.length > 2 ? open.filter(function (deck) { return deck !== game.deck; }) : open);
      return mixed(others.sort(function (a, b) { return since(a) - since(b); }).slice(0, 2 * CHOICES)).slice(0, CHOICES);
    };
    /** One vote for each viewer; the last one counts. */
    const vote = function (game, event) {
      const n = number(event.message);
      if (n < 0 || n >= choices(game).length || !host.asks()) return false;
      const name = event.username;
      if ((game.votes.has(name) || game.votes.size < VOTERS_MOST) && game.votes.get(name) !== n) {
        game.votes.delete(name); game.votes.set(name, n);         // whoever has changed their mind is the last one now
        voters.set(name, { username: name, nickname: event.nickname || name, avatar_url: host.avatar(name, event.avatar_remote || null) });
        marks.dirty = marks.voted = true;                         // the next step tells the window
      }
      return true;
    };
    /** The place most viewers want; of two with as many votes the one that stands first. Nothing if nobody has voted. */
    const elected = function (game) {
      const votes = counted(game), open = choices(game), most = Math.max.apply(null, votes.concat(0)), deck = open.length && most ? open[votes.indexOf(most)] : "";
      return playable().includes(deck) ? deck : "";
    };

    // ── What the window and the settings are told ──
    const legend = function (now) {
      return effects.filter(function (effect) { return asked(now, effect); }).map(function (effect) {
        const bits = joined() === "twitch", one = bits ? null : gifted(asked(now, effect));      // the name viewers find in TikTok now, also if it was set with the old one
        return { effect: effect, side: what.helps.includes(effect) ? "help" : "trouble", gift: bits ? asked(now, effect) : one.name, image: bits ? "" : one.image };
      });
    };
    /** The game as its window sees it. The floor itself is only sent to the window that plays. */
    const state = function (full) {
      const now = settings(), game = load(), at = host.clock(), deck = known().includes(game.deck) ? game.deck : decks[0] || "", fastest = times(game), won = game.phase === "won", votes = counted(game), seen = faces(game);      // a round that was saved before there were decks is played in the first one
      const told = Object.assign({ enabled: yes(now.enabled), open: isOpen(), round: game.round, seed: game.seed, phase: game.phase, deck: deck }, about(deck), {
        begun: begun(game), next: wanted(game), stay: stays(), after: stays() ? "same" : decks.length && now.vote ? "vote" : "tour",
        left: won ? round(Math.max(0, game.ends_at - (game.still || at)), 1) : 0, held: won && Boolean(game.still), total: game.total, dirt: game.dirt, elapsed: round(game.elapsed, 1),
        record: fastest[sizeOf(game)] || 0, stars: SIZES.filter(function (size) { return starred(game, size); }), won: game.won, voted: Boolean(game.voted),
        vote: (yes(now.enabled) ? choices(game) : []).map(function (choice, n) { return Object.assign({ deck: choice, votes: votes[n], faces: seen[n] }, face(choice)); }),
        meter: round(Math.min(1, game.meter), 3), ready: Boolean(game.ready), legend: legend(now), top: best(game, "cleaned", 3), worst: best(game, "dirtied", 1), helpers: helpers(game), last: game.last, named: game.named.length,
        size: sized(), quality: QUALITIES.includes(now.quality) ? now.quality : "high", autopilot: yes(now.autopilot), hud: yes(now.hud), escalate: yes(now.escalate), heat: round(marks.heat, 2),
        coins: whole(now.coins, 50, 0), taps: whole(now.taps, 100, 0), currency: host.currency(), server_time: at,
        sound: { on: yes(now.sound), volume: whole(now.volume, 70, 0, 100), music: yes(now.ambience), music_volume: whole(now.music_volume, 70, 0, 100) },
      }, skins.length ? { skin: skins.includes(now.skin) ? now.skin : skins[0], paint: text(now.paint), light: text(now.light) } : {},
        host.alone ? { surprises: now.surprises in SURPRISES ? now.surprises : "seldom", surprise_feast: yes(now.surprise_feast), surprise_peak: yes(now.surprise_peak), surprise_off: unwanted(now), surprise_live: yes(now.surprise_live), calm: calm(game), joined: joined(), there: Boolean(host.connected()), others: yes(now.others), votes: yes(now.vote), rows: joined() === "twitch" ? host.rows() : [] } : {});
      if (full) told.snapshot = game.snapshot;
      return told;
    };
    const records = function () { const game = load(); return Object.assign({ records: game.records || {} }, host.alone ? { calm: game.calm || {} } : {}); };
    const announce = function (event) { host.emit(key + "_updated", Object.assign({ state: state(), event: event }, event === "won" || event === "round" ? records() : event === "config" ? { config: settings() } : {})); };
    const say = function (effect, data) { host.emit(key + "_event", Object.assign({ id: 0, effect: effect }, data)); };
    /** Pass one effect to the window the game runs in. False if no window has the game open. */
    const send = function (effect, who, count, more) {
      if (!isOpen()) return false;
      marks.event += 1;
      if (host.alone && effects.concat(what.peak).includes(effect)) own(load()).stirred = true;
      host.emit(key + "_event", Object.assign({ id: marks.event, effect: effect, times: Math.max(1, Math.min(whole(count, 1), what.most[effect] || 1)), who: who ? card(who) : null }, more));
      return true;
    };

    // ── What the stream does ──
    const playing = function (now, game) { return yes(now.enabled) && game.phase === "play" && isOpen(); };
    /** Every gift, helping or not, drives gift power up: by what it is worth against what this chat usually gives, so it takes about
        the same excitement in a small stream and in a big one. When it is full, the big moment comes. */
    const warm = function (game, event) {
      const now = host.clock(), coins = Math.max(1, event.diamonds_total);
      paid = paid.filter(function (one) { return now - one[0] <= HEAT_MINUTES * 60; });
      const goal = Math.max(HEAT_LEAST, HEAT_SHARE * sum(paid, function (one) { return one[1]; }));
      paid.push([now, coins]);
      marks.heat = Math.min(1, marks.heat + Math.min(0.6, Math.max(0.02 * HEAT_LEAST / goal, coins / goal)));      // one gift alone never fills it: it takes at least two
      if (marks.heat >= 1) { send(what.peak, personOf(game, event)); marks.heat = HEAT_AFTER; }
    };
    /** Thank for a gift that comes while a round is celebrated, and keep it for the next one, with what it does (null: it is worth less than any help). */
    const keep = function (game, event, effect, times) {
      const gifts = game.gifts = game.gifts || [], held = { effect: effect, times: times, kept_at: host.clock() };
      ["username", "nickname", "avatar_remote", "avatar_url", "gift", "gift_image", "count", "diamonds_total"].forEach(function (name) { held[name] = event[name] === undefined ? null : event[name]; });
      gifts.push(held);
      if (gifts.length > GIFTS_KEPT) gifts.splice(gifts.reduce(function (least, gift, n) { return gift.diamonds_total < gifts[least].diamonds_total ? n : least; }, 0), 1);
      host.emit("arcade_gift", { game: key, username: event.username, nickname: event.nickname || event.username, avatar_url: event.avatar_url || "", gift: event.gift, count: event.count });
      save();                                                     // somebody paid for it
    };
    /** The next kept gift, one after the other, so everybody sees their own. */
    const waiting = function (game, now) {
      const wait = (game.next_gift || 0) - now;
      if (!game.gifts || !game.gifts.length || (wait > 0 && wait <= GIFT_SECONDS)) return null;
      game.gifts = game.gifts.filter(function (gift) { return now - gift.kept_at <= GIFT_AGE; });
      if (!game.gifts.length) return null;
      game.next_gift = now + GIFT_SECONDS;
      return game.gifts.shift();
    };
    /** What a gift does that is not in the list: the strongest help whose gift costs no more than this one was worth (the whole combo), as often as
        its price goes into it. Nothing if it is worth less than every help. A help whose gift nobody knows the price of is passed over. */
    const byWorth = function (now, coins) {
      for (const effect of what.helps.slice().reverse()) {
        const price = joined() === "twitch" ? whole(now["bits_" + effect], 0, 0) : gifted(asked(now, effect)).coins;
        if (price > 0 && price <= coins) return [effect, Math.min(Math.floor(coins / price), what.most[effect])];
      }
      return [null, 0];
    };
    /** The gift does what the streamer set for it; one that is not in the list helps by what it is worth. */
    const gift = function (event) {
      const now = settings(), game = load();
      if (!yes(now.enabled) || !isOpen()) return;
      let effect, times = event.count;
      if (event.effect === null || effects.includes(event.effect)) { effect = event.effect; if (event.times !== undefined) times = event.times; }      // a reward on Twitch, or it waited: it does what it did when it was sent, whatever has been set since
      else {
        effect = giftKey(event.gift) && effects.find(function (one) { return giftKey(asked(now, one)) === giftKey(event.gift); });
        if (!effect) { if (!yes(now.others)) return; [effect, times] = byWorth(now, event.diamonds_total); }
      }
      if (game.phase !== "play") { keep(game, event, effect, times); return; }
      if (effect) send(effect, personOf(game, event), times);
      else send(what.support.follow, personOf(game, event), 1, { support: "gift" });      // worth less than the cheapest help: nobody who pays gets less than somebody who follows
      marks.dirty = true;
      if (what.peak && yes(now.escalate)) warm(game, event);
    };
    /** A follow, a share or a subscription sets off what the game says it does, a little shorter than a gift would. */
    const support = function (event) {
      const game = load(), effect = what.support[event.type] || host.alone && what.twitch.support[event.type];
      if (!playing(settings(), game) || !effect) return;
      send(effect, personOf(game, event), whole(event.count, 1, 1), { support: event.type });
      marks.dirty = true;
    };
    /** Likes charge the pulse the streamer fires. Tapping also powers the game while it goes on, the window shows who taps, and every
        so many likes of one viewer (the "taps" setting) send that viewer's own helper. */
    const like = function (event) {
      const now = settings(), game = load(), name = event.username;
      if (!playing(now, game)) return;
      recent.push([host.clock(), event.count]);
      if (name) {
        if (!tapped.has(name)) tapped.set(name, { who: { username: name, nickname: event.nickname || name, avatar_url: host.avatar(name, event.avatar_remote || null) }, count: 0 });
        tapped.get(name).count += event.count;
        if (!game.taps) game.taps = new Map();
        const before = game.taps.get(name) || 0, every = whole(now.taps, 100, 0);
        if (game.taps.has(name) || game.taps.size < TAPPERS_MOST) game.taps.set(name, before + event.count);
        if (every && what.support.tap && Math.floor((before + event.count) / every) > Math.floor(before / every)) send(what.support.tap, personOf(game, event), 1, { support: "tap" });
      }
      if (game.ready) return;
      game.meter = Math.min(1, game.meter + event.count / Math.max(1, game.cost));
      if (game.meter >= 1) game.ready = true;
      marks.dirty = true; marks.charged = 0;                      // the next step tells the window
    };
    /** The first message of a viewer in a round puts their name into the game. While a round that was won is celebrated, a number is a
        vote for the next place. True: it was a word of the game, so it is neither read aloud nor answered. */
    const chat = function (event) {
      const now = settings(), game = load();
      if (game.phase === "won") return yes(now.enabled) && isOpen() && vote(game, event);
      if (playing(now, game) && !game.named.includes(event.username) && send("name", personOf(game, event))) { game.named = game.named.concat(event.username).slice(-HEARD_MOST); marks.dirty = true; }
      const n = number(event.message);
      return host.clock() < marks.lateUntil && n >= 0 && n < marks.late;      // viewers see the stream some seconds late, and the card with it
    };

    /** The streamer has ignored or removed these viewers: their vote, their picture and their place among the best helpers go from the
        stream at once. Without names everybody goes, with everything that is known of them: the stream they came from is let go. */
    const forget = function (names) {
      const game = load(), gone = names && new Set(names.map(function (name) { return name.toLowerCase(); })), goes = function (name) { return !gone || gone.has(name.toLowerCase()); };
      [game.people, game.votes || new Map(), voters, tapped].concat(gone ? [] : [game.guests || new Map(), game.taps || new Map()]).forEach(function (those) { Array.from(those.keys()).filter(goes).forEach(function (name) { those.delete(name); }); });
      ["winners", "worst"].forEach(function (what) { if (game.last && game.last[what]) game.last[what] = game.last[what].filter(function (person) { return !goes(person.username); }); });
      if (!gone) { game.named = []; game.gifts = []; recent = []; paid = []; marks.heat = 0; }
      marks.voted = true;                                         // the next step tells the window how the vote stands now
      save(); announce("changed");
    };

    // ── Time ──
    /** A look at the clock. running: the time to vote runs, so the next start has to know when this one ended. */
    const look = function (at, running) {
      if (watch.at === null) { if (watch.before === null) watch.before = Number((store.get("last_look") || {}).at) || 0; watch.at = watch.before || at; }
      watch.gap = at - watch.at; watch.at = at;
      if (running && Math.abs(at - watch.written) >= BEAT) { watch.written = at; store.set("last_look", { at: at }); }
    };
    /** Stop the clock of the vote or let it run again. The seconds by which its end moves on, or null if nothing has changed. */
    const move = function (game) {
      const there = Boolean(host.connected()), before = Boolean(game.live), still = game.still || 0;
      if (there && !before) game.live = true;
      if (before && !there) { if (still) return null; game.still = watch.at - watch.gap; return 0; }      // the connection went after the last look, or while the app was closed
      if (still) { game.still = 0; return watch.at - still; }
      if (Math.abs(watch.gap) > SILENT) return watch.gap;
      return before || !there ? null : 0;
    };
    /** The time to vote stands still while no viewer can answer: the chat is not connected, the app was closed, the computer slept. */
    const hold = function (game, now) {
      const voting = game.phase === "won" && Boolean((game.vote || []).length);
      look(now, voting && (Boolean(game.still) || now < game.ends_at));
      if (!voting || !(game.still || now - watch.gap < game.ends_at)) return;
      let moved = move(game);
      marks.held = game.still ? marks.held || now : 0;
      if (marks.held && (now - marks.held >= HOLD_SECONDS || !choices(game).length)) { moved = now - game.still; Object.assign(game, { live: false, still: 0 }); marks.held = 0; }      // the stream is over, it seems, or there is nothing left to vote for: on with the game
      if (moved !== null) { game.ends_at += moved; save(); announce("clock"); }
    };
    /** Tap power: how hard the viewers are tapping right now, and who. */
    const tapping = function (game, now) {
      const within = function (seconds) { return sum(recent, function (one) { return now - one[0] <= seconds ? one[1] : 0; }) / seconds; };
      const lately = within(TAP_SECONDS), power = lately ? round(Math.min(1, lately / Math.max(TAP_LEAST, TAP_SHARE * within(60))), 2) : 0;
      if (!tapped.size && Math.abs(power - marks.power) < 0.02) return;
      const most = Array.from(tapped.values()).sort(function (a, b) { return b.count - a.count; }).slice(0, 5);
      say("tap", { power: power, taps: most.map(function (one) { const all = game.taps || new Map(); return { who: one.who, count: one.count, total: all.has(one.who.username) ? all.get(one.who.username) : one.count }; }) });
      marks.power = power; tapped.clear();
    };
    /** Gift power cools down by itself, and the window hears how high it is. */
    const cooling = function (now, on, open) {
      const cool = HEAT_COOLS * (marks.power > 0.3 ? 0.5 : 1) * Math.min(5, Math.max(0, now - (marks.cooled || now)));
      marks.cooled = now; marks.heat = on ? Math.max(0, marks.heat - cool) : 0;
      if (open && (Math.abs(marks.heat - marks.shown) >= 0.02 || (!marks.heat && marks.shown))) { marks.shown = marks.heat; say("heat", { heat: round(marks.heat, 3) }); }
    };
    const tick = function () {
      const on = settings(), game = load(), now = host.clock();
      hold(game, now);
      if (!yes(on.enabled)) return;
      const open = isOpen();
      if (open !== marks.open) { marks.open = open; announce(open ? "open" : "closed"); }      // the window was opened or closed
      if (open && marks.charged === 0) { marks.charged = now; say("charge", { meter: round(Math.min(1, game.meter), 3), ready: Boolean(game.ready) }); }
      if (marks.voted) { marks.voted = false; if ((game.vote || []).length) say("vote", { votes: counted(game), faces: faces(game) }); }      // not if the next round has begun since: the card still shows how it ended
      if (open && game.phase === "play") { const next = waiting(game, now); if (next) gift(next); tapping(game, now); }      // a gift that came while the last round was celebrated
      if (host.alone && open && game.phase === "play") surprising(game, now, on);
      if (what.peak) cooling(now, yes(on.escalate), open);
      if (now - marks.priced >= 4) {                              // how many likes charge the pulse follows the pace of this chat
        marks.priced = now; recent = recent.filter(function (one) { return now - one[0] <= 60; });
        game.cost = Math.max(FIRST_COST, round(sum(recent, function (one) { return one[1]; }) * PULSE_MINUTES, 0));
      }
      if (marks.dirty && now - marks.saved >= SAVE_SECONDS) save();
    };

    // ── Alone: now and then something happens by itself ──
    /** What is remembered of it in this round: when the next thing comes, in seconds of play, and what it will be. "was" goes on into the next round. */
    const own = function (game) {
      if (!game.alone || game.alone.seed !== game.seed) game.alone = { seed: game.seed, how: "", next: 0, soon: "", was: (game.alone || {}).was || "", stirred: false, once: [] };
      return game.alone;
    };
    const heavy = function (list) {                               // [[what, how often], …]: one of them, by chance
      let at = host.random() * sum(list, function (one) { return one[1]; });
      return (list.find(function (one) { at -= one[1]; return at < 0; }) || list[list.length - 1])[0];
    };
    const surprising = function (game, now, on) {
      const how = SURPRISES[on.surprises], mine = own(game);
      if (!how) { mine.how = on.surprises; mine.soon = ""; return; }
      if (host.connected() && !yes(on.surprise_live) || !game.total || !marks.runs || now - marks.runs > REPORT_SECONDS) return;      // the chat takes care of it, or the round stands still: then so does the time to the next thing
      const at = game.elapsed + now - marks.runs, later = function () { return at + how.every[0] + host.random() * (how.every[1] - how.every[0]); };
      if (mine.how !== on.surprises || mine.next > at + how.every[1] + WARN_SECONDS) Object.assign(mine, { how: on.surprises, soon: "", next: Math.max(QUIET_SECONDS, later()) });      // a new round, another choice, or a window that began again from the start
      if (at < mine.next) return;
      if (mine.soon) { send(mine.soon); Object.assign(mine, { soon: "", was: mine.soon, next: later() }); marks.dirty = true; return; }
      if (game.dirt < QUIET_SHARE * game.total) return;           // the end of a round belongs to the player
      const alone = what.alone, off = unwanted(on), wished = function (one) { return !off.includes(one[0]); }, free = function (one) { return !mine.once.includes(one[0]); };
      const helps = alone.helps.filter(wished).concat(what.peak && yes(on.surprise_peak) ? [[what.peak, 1]] : []), left = helps.filter(free);
      const kinds = alone.gentle.concat(how.all ? alone.rough : [], yes(on.surprise_feast) ? alone.feast : []).filter(function (one) { return !off.includes(one); });
      if (kinds.length && (!helps.length || !what.troubles.includes(mine.was) && host.random() < how.trouble)) {      // whoever switches all the help off gets nothing but trouble
        const others = kinds.filter(function (one) { return one !== mine.last; });
        mine.soon = mine.last = chance(others.length ? others : kinds); mine.next = at + WARN_SECONDS;
        say("soon", { what: mine.soon });
        return;
      }
      if (!left.length) { Object.assign(mine, { was: "", next: later() }); return; }      // nothing to choose from, or the only help comes once in a round and has been
      const help = heavy(left);
      if (help === what.peak || help === alone.once) mine.once.push(help);
      send(help); Object.assign(mine, { was: help, next: later() }); marks.dirty = true;
    };
    /** Without viewers who tap, cleaning charges the breath. */
    const breathe = function (game, cleaned) {
      if (game.ready || !(cleaned > 0) || !game.total) return;
      game.meter = Math.min(1, game.meter + cleaned / (BREATH_SHARE * game.total));
      if (game.meter >= 1) game.ready = true;
      marks.charged = 0;
    };

    // ── What the window that plays says ──
    const seated = function (data) { return data.page && data.page === seat.page ? "" : "This window does not play the game."; };
    /** What every viewer's helpers have cleaned and what their trouble has cost, as the window counted it. A window counts from nothing
        when it is loaded again, so the count of every window is kept apart and all of them are added up. */
    const credit = function (game, credits) {
      if (!credits || typeof credits !== "object" || Array.isArray(credits)) return;
      Object.entries(credits).slice(0, PEOPLE_MOST).forEach(function (one) {
        const name = one[0], numbers = one[1];
        if (!Array.isArray(numbers) || numbers.length !== 2) return;
        const cleaned = whole(numbers[0], 0, 0), dirtied = whole(numbers[1], 0, 0), guest = game.guests && game.guests.get(name);      // a gift of the round before can still be at work in this one
        const person = game.people.get(name) || (guest && (cleaned || dirtied) ? personOf(game, guest) : null);
        if (!person) return;
        if (!person.windows) person.windows = { "": [person.cleaned, person.dirtied] };
        person.windows[seat.page] = [cleaned, dirtied];
        const all = Object.values(person.windows);
        person.cleaned = sum(all, function (count) { return count[0]; }); person.dirtied = sum(all, function (count) { return count[1]; });
      });
    };
    /** The next round: in this place, or else where the streamer has set it, where the chat wants to go, where the streamer stays, or on with the tour. */
    const next = function (game, place) {
      const last = game.deck || "", set_ = wanted(game), chosen = place ? "" : elected(game);
      let count = game.round;
      Object.assign(marks, { late: (game.vote || []).length, lateUntil: host.clock() + LATE_SECONDS, held: 0 });
      if (begun(game) || !place) {                                // a place that stood ready and was swapped for another one has not been played in
        count += 1; game.been = (game.been || []).concat(last).slice(-200); game.toured = (game.toured || []).filter(function (deck) { return deck !== last; }).concat(last);
      }
      const deck = place || set_ || chosen || stays() || tour(game);
      if (game.people.size) game.guests = new Map(Array.from(game.people, function (one) { return [one[0], { username: one[0], nickname: one[1].nickname, avatar_remote: one[1].avatar }]; }));
      if (stays() && stays() !== deck) set({ deck: deck });       // who stays in one place stays in the new one from now on
      Object.assign(game, fresh(count, deck, chosen), { next: deck === set_ ? "" : set_ });
      save(); announce("round");
    };
    /** Why nothing can be set off right now, or "". */
    const ready = function () {
      if (!yes(settings().enabled)) return "The game is switched off.";
      if (!isOpen()) return "The game is not open. Open it with one of the Play buttons.";
      return load().phase === "play" ? "" : "The round is won. The next one starts in a moment.";
    };
    const NOT_OPEN = "This level is not open on this computer.";
    /** Every action gives nothing, or in plain words why it cannot be done. */
    const actions = {
      /** A page asks to play. The first one gets the seat; it keeps it while it reports. */
      seat: function (data) {
        const page = short(text(data.page), 40);
        if (!page) return "A page has to say who it is.";
        if (isOpen() && seat.page !== page) return { granted: false };
        Object.assign(seat, { page: page, at: host.clock() }); marks.charged = 0;
        const game = load(), closed = Boolean(game.deck) && !playable().includes(game.deck), stay = stays();      // closed: it was open when the round began
        if (closed || (stay && stay !== game.deck && !begun(game))) {      // nobody has played here yet: the place the streamer wants to stay in counts at once
          Object.assign(game, fresh(game.round, stay || wanted(game) || tour(game)));
          if (game.deck === game.next) game.next = "";
          save(); announce("round");                              // a window that still shows the place from before builds this one
        } else if (game.phase === "play" && !game.snapshot) game.size = sized();      // without a picture of the dirt the window begins from the start, whoever has written or given something meanwhile
        else if (game.phase === "play" && sizeOf(game) !== sized()) game.size = "";      // one half of it is small, the other one large: such a round is no record
        return { granted: true };
      },
      /** The window is closed (or loaded again): its seat is free at once. */
      leave: function (data) { if (data.page && data.page === seat.page) Object.assign(seat, { page: "", at: 0 }); },
      /** Every two seconds the window says how much is left, how long it has taken and who did what. */
      report: function (data) {
        const problem = seated(data), game = problem ? null : load();
        if (problem) return problem;
        seat.at = host.clock();
        if (game.phase === "play" && "dirt" in data && (data.seed === undefined || data.seed === game.seed)) {      // a window that only says "I am here" (the game is paused) changes nothing, and neither does one that has not heard of the new round yet
          const before = game.total ? game.dirt : 0;
          Object.assign(game, { total: whole(data.total, game.total, 0), dirt: whole(data.dirt, game.dirt, 0), elapsed: Math.max(0, Number(data.elapsed) || 0) });
          marks.runs = host.clock();
          if (host.alone && !(host.connected() && joined() !== "twitch")) breathe(game, before - game.dirt);
          credit(game, data.credits);
          if (typeof data.snapshot === "string" && data.snapshot.length <= PICTURE_MOST) game.snapshot = data.snapshot;
          marks.dirty = true;
        } else marks.runs = 0;
        if (host.clock() - marks.told >= 2) { marks.told = host.clock(); announce("beat"); }
      },
      /** The window says that everything is clean: the best helpers earn coins. Every place has a record for each size, and a chat that votes says where it goes next. */
      won: function (data) {
        const problem = seated(data), game = problem ? null : load();
        if (problem) return problem;
        if (game.phase !== "play" || (data.seed !== undefined && data.seed !== game.seed)) return "This round is over already.";
        credit(game, data.credits);
        const winners = best(game, "cleaned", 3), coins = whole(settings().coins, 50, 0);
        winners.forEach(function (person, n) { person.coins = Math.floor(coins / Math.pow(2, n)); if (person.coins) host.earn(Object.assign({ avatar: game.people.get(person.username).avatar || null }, person), person.coins); });
        const seconds = Math.max(1, round(Number(data.seconds) || game.elapsed || 1, 0)), size = sizeOf(game), before = times(game)[size] || 0, record = Boolean(size) && (!before || seconds < before);
        if (record) { const table = calm(game) ? "calm" : "records"; game[table] = game[table] || {}; game[table][game.deck] = Object.assign({}, game[table][game.deck]); game[table][game.deck][size] = seconds; }
        game.won += 1;
        game.last = { round: game.round, seconds: seconds, record: record, before: before, winners: winners, worst: best(game, "dirtied", 1), helpers: helpers(game), total: game.total };
        const asked = ballot(game);
        voters.clear();
        Object.assign(game, { phase: "won", dirt: 0, ends_at: host.clock() + (asked.length ? VOTE_SECONDS : PAUSE_SECONDS), snapshot: "", vote: asked, votes: new Map() }, asked.length ? { live: Boolean(host.connected()), still: 0 } : {});
        save(); announce("won");
      },
      /** The window starts the next round when the celebration is over. */
      begin: function (data) {
        const problem = seated(data), game = problem ? null : load();
        if (problem) return problem;
        if (game.phase !== "won" || game.still) return "The round is still running.";
        next(game);
      },
      /** Fire the pulse that was charged. */
      pulse: function () {
        const problem = ready(), game = problem ? null : load();
        if (problem) return problem;
        if (!game.ready) return "The pulse is not charged yet. Likes charge it.";
        Object.assign(game, { ready: false, meter: 0 }); Object.assign(marks, { dirty: true, charged: 0 });
        send("pulse");
      },
      /** One of the effects without a gift: as nobody in particular, or in the name of a made-up viewer. */
      try: function (data) {
        const problem = ready(), effect = text(data.effect), name = short(text(data.username).trim(), 60);
        if (problem) return problem;
        if (!effect || !effects.concat(what.peak || []).includes(effect)) return "There is no such effect.";
        send(effect, name ? personOf(load(), { username: name, nickname: short(text(data.nickname) || name, 80) }) : null);
      },
      /** On to the next round at once; the one that was running does not count. */
      new: function () { next(load()); },
      /** Play in this place now. A round that is running, here or elsewhere, does not count. */
      play: function (data) {
        const game = load(), deck = text(data.deck), other = Boolean(host.alone) && SIZES.includes(data.size) && data.size !== sized();
        if (!playable().includes(deck)) return NOT_OPEN;
        if (other) set({ size: data.size });
        if (deck !== game.deck || begun(game) || other) next(game, deck);
        else if (stays() && stays() !== deck) { set({ deck: deck }); announce("config"); }      // it stands ready, but the streamer had wanted to stay in another place
      },
      /** What comes after the round that runs: this place, or a random one every round ("tour"), or nothing in particular any more. */
      then: function (data) {
        const deck = text(data.deck);
        if (deck && deck !== "tour" && !playable().includes(deck)) return NOT_OPEN;
        if (deck === "tour") set({ deck: "tour" });
        load().next = deck === "tour" ? "" : deck;
        save(); announce("config");
      },
      /** From the beginning: round one, no records and no stars. Gifts that somebody was thanked for and that were not played yet stay. */
      reset: function () {
        const begins = first(), owed = load().gifts || [];
        kept = Object.assign(begins, { gifts: owed }); recent = []; paid = []; marks.heat = 0;
        save(); announce("round");
      },
    };

    // ── From outside ──
    const done = function (data) { return Object.assign({ success: true }, data); }, failed = function (error, more) { return Object.assign({ success: false, error: error }, more); };
    const post = function (action, data) {
      if (!Object.prototype.hasOwnProperty.call(actions, action)) return failed("Unknown action.");
      const answer = actions[action](data || {});
      if (typeof answer === "string") return failed(answer);
      if (action === "report") return done({ phase: load().phase });
      if (action === "leave") return done();
      if (action === "seat") return done({ granted: answer.granted, state: state(answer.granted), config: settings() });
      return done({ state: state(["begin", "new", "reset"].includes(action)), config: settings() });
    };
    /** Change the settings. A gift that already does something else in the game is refused: nobody could tell which of the two a viewer meant. */
    const configure = function (data) {
      const now = settings(), changes = {}, has = function (name) { return data[name] !== undefined; };
      ["enabled", "sound", "ambience", "autopilot", "hud", "others"].concat(what.peak ? "escalate" : [], decks.length ? "vote" : []).forEach(function (name) { if (has(name)) changes[name] = yes(data[name]); });
      ["volume", "music_volume"].forEach(function (name) { if (has(name)) changes[name] = whole(data[name], 70, 0, 100); });
      ["coins", "taps"].forEach(function (name) { if (has(name)) changes[name] = whole(data[name], now[name], 0, 100000); });
      if (SIZES.includes(data.size)) changes.size = data.size;
      if (QUALITIES.includes(data.quality)) changes.quality = data.quality;
      if (decks.length && ["tour"].concat(playable()).includes(data.deck)) changes.deck = data.deck;      // where the rounds after this one are played: always there, or a new place every round
      if (skins.includes(data.skin)) changes.skin = data.skin;
      if (skins.length) ["paint", "light"].forEach(function (name) { if (typeof data[name] === "string" && /^(#[0-9a-f]{6})?$/i.test(data[name])) changes[name] = data[name].toLowerCase(); });
      if (host.alone) {
        if (typeof data.surprises === "string" && Object.keys(SURPRISES).includes(data.surprises)) changes.surprises = data.surprises;
        ["surprise_feast", "surprise_peak", "surprise_live"].forEach(function (name) { if (has(name)) changes[name] = yes(data[name]); });
        if (Array.isArray(data.surprise_off)) changes.surprise_off = unwanted(data);
      }
      if (host.alone && has("votes")) changes.vote = yes(data.votes);      // "vote" is taken in the state: that is what the chat can choose from
      const changed = effects.filter(function (effect) { return has("gift_" + effect); }), after = {}, bits = {};
      effects.forEach(function (effect) { after[effect] = changed.includes(effect) ? short(text(data["gift_" + effect]).trim(), 60) : text(now["gift_" + effect]).trim(); });
      for (const effect of changed) {
        const twin = after[effect] && effects.find(function (other) { return other !== effect && giftKey(after[other]) === giftKey(after[effect]); });
        if (twin) return failed("A gift can do one thing. " + after[effect] + " already does something else in this game: " + what.names[twin] + ".", { effect: effect, twin: twin });
        changes["gift_" + effect] = after[effect];
      }
      if (host.alone) for (const effect of effects) { bits[effect] = whole(has("bits_" + effect) ? data["bits_" + effect] : now["bits_" + effect], 0, 0, 1000000); if (has("bits_" + effect)) changes["bits_" + effect] = bits[effect]; }
      if (host.alone) for (const effect of effects) {
        const twin = has("bits_" + effect) && bits[effect] && effects.find(function (other) { return other !== effect && bits[other] === bits[effect]; });
        if (twin) return failed("A gift can do one thing. " + bits[effect] + BITS + " already does something else in this game: " + what.names[twin] + ".", { effect: effect, twin: twin });
      }
      set(changes); announce("config");
      return done({ state: state(), config: settings() });
    };
    return {
      post: post, configure: configure, gift: gift, like: like, chat: chat, support: support, forget: forget, tick: tick, save: save,
      now: function () { return done(Object.assign({ state: state(), config: settings() }, records())); },
      places: function () { return done(Object.assign({ places: playable().map(function (deck) { return Object.assign({ deck: deck }, face(deck)); }) }, records())); },      // for the list in the game's own window
    };
  };

  // ── The two games ──
  // helps and troubles: the effects; gifts: what sets them off at first; most: what one gift sent many times can do at once;
  // peak: what happens when gift power is full;
  // alone: what happens by itself without viewers: the helps and how often each comes, which of them at most once in a round, the troubles
  // that are gentle, those that stop the player for a moment, and what makes everything dirty again (only if the player wants it);
  // twitch: so many bits set it off at first, and what else happens there (raid, gifted: subs that somebody gives to others)
  PLAYED.GAMES = {
    home: {
      key: "home", name: "VacuumAdventure", helps: ["helper", "turbo", "crew", "bubbles"], troubles: ["popcorn", "spill", "sock", "dark", "pillows", "party"], peak: "tornado",
      names: { helper: "Helper robot", turbo: "Turbo suction", crew: "Robot team", bubbles: "Bubble wave",
        popcorn: "Rain of dirt", spill: "Something tips over", sock: "Caught in the brushes", dark: "Out of sight", pillows: "Things fly about", party: "Everything dirty again" },
      gifts: { helper: "Rose", turbo: "Finger Heart", crew: "Doughnut", bubbles: "Galaxy", popcorn: "TikTok", spill: "Ice Cream Cone", sock: "GG", dark: "Perfume", pillows: "Hand Heart", party: "Lion" },
      most: { helper: 8, turbo: 4, crew: 2, bubbles: 2, popcorn: 5, spill: 4, sock: 2, dark: 2, pillows: 2, party: 1, name: 1, pulse: 1 },
      support: { follow: "helper", share: "helper", subscribe: "turbo", tap: "helper" },
      alone: { helps: [["helper", 4], ["turbo", 3], ["crew", 2], ["bubbles", 1]], once: "bubbles", gentle: ["popcorn", "spill", "pillows"], rough: ["sock", "dark"], feast: ["party"] },
      twitch: { bits: { helper: 10, turbo: 50, crew: 200, bubbles: 500, popcorn: 25, spill: 75, sock: 100, dark: 150, pillows: 250, party: 1000 }, support: { raid: "crew", gifted: "crew" } },
    },
    shine: {
      key: "shine", name: "Station Shine", helps: ["drone", "turbo", "crew", "wave"], troubles: ["dust", "slime", "jam", "blackout", "storm", "airlock"], peak: "zero",
      names: { drone: "Service drone", turbo: "Power brushes", crew: "Cleaning crew", wave: "Shine wave",
        dust: "Meteor dust", slime: "Slime blob", jam: "Jammed brushes", blackout: "Power cut", storm: "Dust storm", airlock: "Airlock blast" },
      gifts: { drone: "Rose", turbo: "Finger Heart", crew: "Doughnut", wave: "Galaxy", dust: "TikTok", slime: "Ice Cream Cone", jam: "GG", blackout: "Perfume", storm: "Hand Heart", airlock: "Lion" },
      most: { drone: 10, turbo: 4, crew: 3, wave: 2, dust: 5, slime: 4, jam: 2, blackout: 2, storm: 2, airlock: 1, name: 1, pulse: 1 },
      support: { follow: "drone", share: "drone", subscribe: "turbo", tap: "drone" },
      alone: { helps: [["drone", 4], ["turbo", 3], ["crew", 2], ["wave", 1]], once: "wave", gentle: ["dust", "slime", "storm"], rough: ["jam", "blackout"], feast: ["airlock"] },
      twitch: { bits: { drone: 10, turbo: 50, crew: 200, wave: 500, dust: 25, slime: 75, jam: 100, blackout: 150, storm: 250, airlock: 1000 }, support: { raid: "crew", gifted: "crew" } },
    },
  };
})();
