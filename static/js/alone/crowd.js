/* The pages "Play with viewers" of the start screen: whose viewers play along, how Twitch allows it, and which gift does what. How it stands is known by
   static/js/alone/audience.js, what a gift does by the rules (played.js), and the presets by static/js/alone/presets.js. TikNova has the same settings
   under 3D Games.

     ALONE.crowd.any()         whether there is a platform the game can hear on this device: on a phone that is Twitch alone
     ALONE.crowd.note()        what stands under the line of the start screen that leads here
     ALONE.crowd.said()        in a few words: who plays along
     ALONE.crowd.pages(kit)    the pages, built out of the parts of menu.js */
(function () {
  "use strict";
  const say = TN.say, viewers = ALONE.viewers, twitch = ALONE.twitch, presets = ALONE.presets, crowd = ALONE.crowd = {};
  const NAME = "abcdefghijklmnopqrstuvwxyz0123456789._", GIFT = "abcdefghijklmnopqrstuvwxyz ", SECRET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-", SHOWN = 60;
  const CHEERS = [10, 25, 50, 75, 100, 150, 200, 250, 300, 500, 600, 750, 1000, 1500, 2500, 5000, 10000], CHEER_MOST = 1000000;
  const PEOPLE = ["Mia", "Max", "Luna", "Jonas", "Yuki"];          // made up: they show how it looks
  const hears = function () { return { tiktok: !!viewers.tiktok(), twitch: twitch.ready() }; };
  /** What TikTok's side says. The sentences are the program's (tiknova/tiktok.py, audience.py). */
  const sorry = function (text) { const wait = /^Too many connection attempts\. Trying again in (\d+) min\.$/.exec(text); return wait ? say("Too many connection attempts. Trying again in {0} min.", [wait[1]]) : say(text); };
  const tiktokSays = function (it) {
    return !it.on ? say("Off") : it.error ? sorry(it.error) : it.state === "connected" ? say("Connected. Your viewers play along now.") : it.state === "paused" ? say("You have paused your stream.")
      : it.state === "offline" ? say("You are not live yet. The game joins in by itself as soon as you are.") : say("Connecting…");
  };
  const twitchSays = function (it) {
    return it.error || (it.state === "again" ? say("Twitch asks you to allow the game once more. That is so after thirty days without it.") : !it.on ? say("Off") : it.state === "connected" ? it.live ? say("Connected. Your viewers play along now.") : say("You are not live yet. The game joins in by itself as soon as you are.") : say("Connecting…"));
  };
  crowd.said = function () { const who = viewers.joined(); return !who ? say("Off") : (who === "tiktok" ? "TikTok" : "Twitch") + (viewers.there() ? " · " + say("Connected") : ""); };
  crowd.any = function () { return !document.documentElement.dataset.phone || twitch.ready(); };
  crowd.note = function () { const can = hears(); return viewers.joined() ? crowd.said() : [can.tiktok && "TikTok LIVE", can.twitch && "Twitch"].filter(Boolean).join(" · "); };

  /** For somebody who sets up their stream: a few made-up viewers do what real ones do. */
  const show = function (kit) {
    const rules = kit.rules, name = function (n) { return { username: PEOPLE[n], nickname: PEOPLE[n], avatar_remote: null, avatar_url: "" }; };
    const gift = function (n, effect, coins) { return function () { ALONE.play_along("gift", Object.assign(name(n), { gift: "", effect: effect, count: 1, diamonds_total: coins })); }; };
    kit.hide();
    [[1, function () { PEOPLE.forEach(function (_one, n) { ALONE.play_along("chat", Object.assign(name(n), { message: "Hi" })); }); }], [2.5, gift(0, rules.helps[0], 5)], [6, gift(1, rules.troubles[0], 20)], [11, gift(2, rules.helps[2], 60)], [17, gift(3, rules.troubles[1], 30)], [22, gift(4, rules.helps[1], 30)]]
      .concat([3, 5, 7, 9, 12, 14, 16, 18].map(function (at, n) { return [at, function () { if (viewers.joined() === "tiktok") ALONE.play_along("like", Object.assign(name(n % PEOPLE.length), { count: 8 + n * 3 })); }]; }))
      .forEach(function (one) { setTimeout(function () { if (!ALONE.left()) one[1](); }, one[0] * 1000); });
  };

  crowd.pages = function (kit) {
    const el = kit.el;
    const status = function (words) { const line = el("p", "remark how", ""); kit.update(function () { const text = words(); if (line.textContent !== text) line.textContent = text; }); return line; };
    const act = function (key, word, run, note) { const one = kit.row({ tag: "button" }, "", word, note, true); one.type = "button"; one.dataset.key = key; one.addEventListener("click", run); return one; };
    /** To what the viewers of a platform set off. It can be chosen before they play along. */
    const does = function (who) {
      const one = kit.row({ tag: "button" }, "", say("What your viewers do")), now = el("small", "", ""); one.type = "button"; one.dataset.key = "does:" + who; one.appendChild(now); one.addEventListener("click", function () { kit.turn("does", who); });
      kit.update(function () { const follows = presets.of(who).follows(); now.textContent = follows ? follows.set.name : say("Your own mixture"); }); return one;
    };
    /** An answer of the program: what it refuses is said above the page. */
    const heard = function (answer) { kit.news(answer.success ? "" : answer.error ? sorry(answer.error) : say("That did not work. Try again."), true); return answer; };
    const allow = function () { twitch.allow(); kit.turn("twitch"); };
    // ── Which gift, and how many bits ──
    /** What is known of a gift: one nobody knows has the name that was asked for, and no price. */
    const known = function (name) { return viewers.gift(name) || { name: name, coins: 0, image_url: "" }; };
    const picture = function (one) { if (!one.image_url) return TN.art("giftbox", 40); const img = document.createElement("img"); img.alt = ""; img.loading = "lazy"; img.src = one.image_url; return TN.standIn(img); };
    const coins = function (many) { return many ? say(TN.plural(many, "{0} coin", "{0} coins"), [TN.format(many)]) : say("Price unknown"); };
    /** What sets an effect off, at the end of its line. */
    const face = function (value, tiktok) {
      const box = el("small", "asks", ""); if (!value) { box.append(tiktok ? say("No gift") : say("Off")); return box; }
      if (!tiktok) { const many = el("b", "tn-tabular", TN.format(Number(value)) + " Bits"); many.dataset.notranslate = ""; box.append(many); return box; }
      const one = known(value), name = el("b", "", one.name); name.dataset.notranslate = ""; box.append(picture(one), name, el("i", "tn-tabular", coins(one.coins))); return box;
    };
    /** A preset: its name, for whom it is, and what it costs. */
    const tile = function (set, its, tiktok, chosen) {
      const one = kit.button("set", "set:" + set.id, function () { its.choose(set.id); kit.again("set:" + set.id); }), name = el("b", "", set.name), all = GIFT_SETS.STEPS.map(function (step) { return set[step]; }).filter(Boolean);
      const prices = all.map(its.price).filter(Boolean).sort(function (a, b) { return a - b; }), least = prices[0], most = prices[prices.length - 1], range = el("u", "tn-tabular", "");
      one.setAttribute("aria-pressed", String(chosen)); if (set.own) name.dataset.notranslate = ""; if (set.tag) name.append(el("em", "", set.tag));
      one.append(name, el("span", "", set.text));
      if (tiktok) {
        const row = el("div", "faces", ""), dear = all.map(known).sort(function (a, b) { return a.coins - b.coins; }); dear.filter(function (_gift, n) { return n % 2 === 0 || n === dear.length - 1; }).forEach(function (gift) { row.appendChild(picture(gift)); }); one.append(row); range.appendChild(TN.art("coin", 20));
      }
      range.append((!prices.length ? "–" : least === most ? TN.format(least) : say("{0} to {1}", [TN.format(least), TN.format(most)])) + (tiktok || !prices.length ? "" : " Bits")); one.append(range); return one;
    };
    const store = function (its) { const made = its.save(); if (made) kit.again("set:" + made.id); kit.news(made ? say("Saved as “{0}”. You can give it another name under “Your own presets”.", [made.name]) : say("There can be up to 30 presets. Delete one first."), !made); };
    /** What can be done when the gifts are not those of a preset, or not all of them. */
    const noted = function (its, follows) {
      const taps = ALONE.now().config.taps, changed = follows && (follows.changed.length || taps && follows.set.taps !== undefined && follows.set.taps !== taps), own = changed && follows.set.own; if (follows ? !changed : its.empty()) return null;
      const box = el("div", "noted", ""), words = el("p", "", ""), small = function (key, word, run) { const one = kit.button("", key, run); one.textContent = word; box.appendChild(one); };
      if (follows) words.append.apply(words, TN.sayWith("{0} is changed.", [el("b", "", follows.set.name)])); else words.textContent = say("This is your own mixture."); box.appendChild(words);
      if (own) small("keep", say("Save the change"), function () { its.keep(follows.set.id); kit.again("set:" + follows.set.id); });
      small("save", say("Save as your own preset"), function () { store(its); });
      if (follows) small("undo", say("Undo the change"), function () { its.choose(follows.set.id); kit.again("set:" + follows.set.id); });
      return box;
    };
    /** From how much on what is not in the list sets off which help, with the prices of those that are. */
    const worths = function (worth, what, tiktok) {
      const line = el("p", "remark worth", "");
      worth.forEach(function (one) { const part = el("span", "", say("from {0}", [TN.format(one.coins)]) + " "); part.append(el("b", "", what[GIFT_SETS.GAMES[kit.rules.key][one.step]][0])); line.append(part, " "); });
      if (worth[0].coins > 1) line.append(tiktok ? say("A cheaper gift sends a helper for a short while.") : say("Fewer bits send a helper for a short while.")); return line;
    };
    /** Something to choose that may do something else already: then it has the sign of that, and the two change places. */
    const pickable = function (key, name, at, its, now, value, take) {
      const other = its.taken(at.effect, value), one = kit.button("", key, function () { if (GIFT_SETS.key(value) === GIFT_SETS.key(now)) kit.back(); else take(value); }); one.setAttribute("aria-pressed", String(GIFT_SETS.key(value) === GIFT_SETS.key(now)));
      if (other) { const sign = TN.art(kit.effects()[other][1], 26); sign.classList.add("used"); one.appendChild(sign); one.setAttribute("aria-label", say("{0} changes places with {1}", [name, kit.effects()[other][0]])); }
      return one;
    };
    const gift = function (one, at, its, now, take) { const b = pickable("gift:" + one.name, one.name, at, its, now, one.name, take); b.dataset.notranslate = ""; b.append(picture(one), el("b", "", one.name), el("span", "tn-tabular", one.coins ? TN.format(one.coins) : "–")); return b; };
    /** The gifts as pictures: those that cost about as much, and by their price. Nobody has to write anything. */
    const gifts = function (at, its, now, take) {
      const bands = el("div", "bands", ""), grid = el("div", "gifts", ""), near = its.price(now) || its.price(GIFT_SETS.SETS[1][GIFT_SETS.stepOf(kit.rules.key, at.effect)]) || 1, all = viewers.gifts();
      kit.rules.helps.concat(kit.rules.troubles).map(its.asks).forEach(function (name) { if (name && !viewers.gift(name)) all.push(known(name)); });      // what is set can be seen, also when TikTok's list lacks it
      GIFT_SETS.BANDS.forEach(function (band, n) {
        const one = kit.button("", "band:" + n, function () { at.band = n; at.many = SHOWN; kit.again("band:" + n); }); if (!band.fit) one.appendChild(TN.art("coin", 20));
        one.append(band.fit ? say("Fitting") : band.to === Infinity ? say("from {0}", [TN.format(band.from)]) : say("{0} to {1}", [TN.format(band.from), TN.format(band.to)])); one.setAttribute("aria-pressed", String(at.band === n)); bands.appendChild(one);
      });
      const find = kit.button("find", "find", function () { kit.turn("find", { who: at.who, effect: at.effect }); }); find.textContent = say("Search"); bands.appendChild(find);
      const list = GIFT_SETS.pick(all, { band: at.band, near: near, value: now }); list.slice(0, at.many).forEach(function (one) { grid.appendChild(gift(one, at, its, now, take)); });
      kit.body.append(bands, grid); if (!list.length) kit.body.append(el("p", "remark", say("No gift is known at this price.")));
      if (list.length > at.many) { const next = list[at.many].name; kit.body.append(kit.wide("more", say("Show {0} more", [TN.format(list.length - at.many)]), "", null, "", function () { at.many += SHOWN; kit.again("gift:" + next); })); }
    };
    /** Bits: the usual numbers, and with plus and minus any other one. */
    const numbers = function (at, its, now, take) {
      const grid = el("div", "gifts numbers", ""), all = CHEERS.concat(kit.rules.helps.concat(kit.rules.troubles).map(its.asks).filter(Boolean).map(Number)); if (!at.value) at.value = Number(now) || CHEERS[4];
      Array.from(new Set(all)).sort(function (a, b) { return a - b; }).forEach(function (many) { const one = pickable("bits:" + many, TN.format(many) + " Bits", at, its, now, String(many), take); one.append(el("b", "tn-tabular", TN.format(many))); grid.appendChild(one); });
      const line = kit.row({}, "", say("Another number")), box = el("div", "much", ""), many = el("u", "tn-tabular", ""), show = function () { many.textContent = TN.format(at.value); };
      const by = function (step) { const one = kit.button("", "by:" + step, function () { at.value = Math.max(1, Math.min(CHEER_MOST, at.value + step)); show(); }); one.textContent = (step < 0 ? "−" : "+") + TN.format(Math.abs(step)); return one; };
      const good = kit.button("take", "take", function () { take(String(at.value)); }); good.textContent = say("Take this"); show();
      box.append(by(-100), by(-10), by(-1), many, by(1), by(10), by(100), good); line.classList.add("oneof", "exact"); line.appendChild(box);
      kit.body.append(grid, kit.box("", [line]), el("p", "remark", say("A number with a sign is in use already. Choose it, and the two change places.")));
    };

    const PAGES = {
      crowd: { title: function () { return say("Play with viewers"); }, note: function () { return say("Go live with the game, and your viewers play along: their chat, likes and gifts help you or make trouble. Without viewers it stays the calm game it is."); },
        sells: function () { const it = twitch.now(); return [hears(), it.known, it.can, it.state === "again", viewers.joined()]; }, first: function () { return hears().tiktok ? "tiktok-on" : twitch.now().known ? "twitch-on" : "twitch-allow"; },
        make: function () {
          const two = el("div", "two", ""), can = hears(); two.style.marginTop = 0;
          if (can.tiktok) {
            const it = viewers.tiktok;
            two.append(kit.box("TikTok LIVE", [
              kit.flip({ key: "tiktok-on", word: say("My TikTok viewers play along"), on: function () { return it().on; }, set: function (on) { if (on && !it().name) kit.turn("tiktok"); else viewers.play("tiktok", on).then(heard); } }),
              status(function () { return tiktokSays(it()); }),
              kit.leads("tiktok", say("Your TikTok username"), function () { return it().name ? "@" + it().name : say("Not set yet"); }),
              kit.flip({ key: "guests", word: say("Count gifts for my guests as well"), on: function () { return it().guest_gifts; }, set: function (on) { viewers.set({ guest_gifts: on }); } }),
              kit.leads("signs", say("EulerStream API key"), function () { return it().key ? say("In use") : say("Not needed"); }),
              does("tiktok"),
            ]));
          }
          if (can.twitch) {
            const it = twitch.now, now = it(), again = now.state === "again";
            two.append(kit.box("Twitch", !now.known || again ? [again || now.error ? status(function () { return twitchSays(it()); }) : null, kit.wide("twitch-allow", say("Connect with Twitch"), say("With a code, and without a password"), null, "", allow), again ? act("twitch-leave", say("Disconnect"), leave) : null, does("twitch")] : [
              kit.flip({ key: "twitch-on", word: say("My Twitch viewers play along"), on: function () { return it().on; }, set: function (on) { viewers.play("twitch", on); } }),
              status(function () { return twitchSays(it()); }),
              (function () { const line = kit.row({}, "", say("Your channel")), name = el("small", "", now.user ? now.user.name : ""); name.dataset.notranslate = ""; line.appendChild(name); return line; })(),
              now.can ? kit.flip({ key: "points", word: say("Channel points"), note: say("Every effect becomes a reward in your channel. You can change its price on Twitch."), under: true, on: function () { return it().points; }, set: function (on) { twitch.points(on); } })
                : el("p", "remark", say("Bits, subs and channel points come with the Affiliate programme of Twitch. Until then your viewers play along with chat, follows and raids.")),
              does("twitch"),
              act("twitch-leave", say("Disconnect"), leave),
            ]));
          }
          kit.body.append(two, kit.box("", [
            viewers.joined() ? act("show", say("Show me how it looks"), function () { show(kit); }, say("Five made-up viewers play along for half a minute.")) : null,
            ALONE.streams ? kit.leads("streams", say("One game, two streams"), function () { return ALONE.streams.said(); }) : null,
            act("forget", say("Forget all viewers"), function () { kit.turn("sure", { title: say("Forget all viewers?"), text: say("The names and pictures of your viewers are deleted here, and what they have done in this round. Your levels, stars and settings stay."), word: say("Forget"), run: function () { viewers.forget().then(function () { kit.back(); kit.news(say("That is done.")); }); } }); }),
          ]));
          if (can.tiktok && can.twitch) kit.body.append(el("p", "remark", say("The viewers of one platform play along at a time: Twitch does not allow a stream in which those of another one are mixed in.")));
        } },
      tiktok: { title: function () { return say("Your TikTok username"); }, note: function () { return say("The name is all the game needs. It reads the public LIVE of this account, without a password, and it joins in by itself whenever you go live. The service EulerStream signs the connection and gets to know the name for that."); },
        make: function () {
          kit.writes({ key: "tiktok", label: say("Your TikTok username"), sample: "@" + say("username"), keys: NAME, most: 100, form: function (text) { return text.replace(/\s/g, ""); }, whole: function () { return false; }, word: say("Let them play along"), run: async function (text) {
            if (!viewers.tiktok().on) twitch.play(false);
            if (heard(await viewers.set({ name: text, on: true })).success) kit.back();
          } }, viewers.tiktok().name);
        } },
      signs: { title: function () { return say("EulerStream API key"); }, note: function () { return say("Reading a TikTok LIVE needs a signature from the EulerStream service. It works without a key, with a limit on how often you can connect per hour. If you connect often, a free key from eulerstream.com raises that limit."); },
        sells: function () { return viewers.tiktok().key; },
        make: function () {
          kit.writes({ key: "signs", label: say("EulerStream API key"), sample: "", keys: SECRET, most: 200, form: function (text) { return text.replace(/\s/g, ""); }, whole: function () { return false; }, word: say("Use this key"), run: async function (text) { if (heard(await viewers.set({ sign_api_key: text })).success) kit.back(); } });
          if (viewers.tiktok().key) kit.body.append(kit.box("", [act("unsign", say("Remove the key"), function () { viewers.set({ sign_api_key: "" }).then(function () { kit.back(); }); })]));
        } },
      twitch: { title: function () { return say("Connect with Twitch"); }, note: function () { return say("Twitch asks you once whether the game may read your chat, follows, bits and subs, and put its rewards for channel points into your channel. It writes nothing in your chat, and your password stays with Twitch."); },
        sells: function () { const it = twitch.now(); return [it.state, it.code, it.error]; }, first: function () { return twitch.now().code ? "browse" : "twitch-allow"; }, left: function () { twitch.unask(); },
        make: function () {
          const it = twitch.now(); if (it.known && it.state !== "again" && it.state !== "code") { setTimeout(function () { if (kit.at() === "twitch") kit.back(); }, 0); return; }      // it is done
          if (it.error) kit.body.append(el("p", "remark how", it.error));
          if (it.state !== "code") { kit.body.append(kit.wide("twitch-allow", say("Ask for a code"), "", null, "", function () { twitch.allow(); })); return; }
          if (!it.code) { kit.body.append(el("p", "remark", say("One moment…"))); return; }
          const code = el("p", "code", it.code.word); code.dataset.notranslate = "";
          kit.body.append(el("p", "remark", say("Open {0} on your phone or on this device, sign in and enter this code:", ["twitch.tv/activate"])), code,
            kit.wide("browse", say("Open Twitch here"), "", null, "", function () { kit.visit("twitch", "", it.code.word); }), el("p", "remark", say("As soon as you have allowed it, the game goes on by itself.")));
        } },
      does: { title: function () { return say("What your viewers do"); }, note: function (who) { return who === "twitch" ? say("Whoever cheers exactly so many bits sets this off. The list is shown in the game, so your viewers know it.") : say("Each gift does one thing. The list is shown in the game, so your viewers know it."); },
        sells: function () { return [presets.sign(), viewers.learned()]; }, first: function (who) { const follows = presets.of(who).follows(); return "set:" + (follows ? follows.set.id : "new"); },
        make: function (who) {
          const its = presets.of(who), what = kit.effects(), state = kit.state, follows = its.follows(), before = its.before(), tiktok = who === "tiktok";
          if (tiktok) viewers.look();
          const sets = el("div", "sets", ""); sets.setAttribute("role", "group"); sets.setAttribute("aria-label", say("Presets"));
          its.sets().concat(before || []).forEach(function (set) { sets.appendChild(tile(set, its, tiktok, !!follows && follows.set.id === set.id)); });
          const more = kit.button("set new", "set:new", function () { store(its); }); more.append(el("b", "", "+"), el("span", "", say("Your own preset"))); sets.appendChild(more);
          kit.body.append(sets); const said = noted(its, follows); if (said) kit.body.append(said);
          const line = function (effect) {
            const one = kit.row({ tag: "button" }, what[effect][1], what[effect][0]); one.type = "button"; one.dataset.key = "does-" + effect; one.classList.toggle("changed", !!follows && follows.changed.includes(GIFT_SETS.stepOf(kit.rules.key, effect)));
            one.appendChild(face(its.asks(effect), tiktok)); one.addEventListener("click", function () { kit.turn("gift", { who: who, effect: effect, band: 0, many: SHOWN }); }); return one;
          };
          const flip = function (name, word, note) { return kit.flip({ key: name, word: word, note: note, under: true, on: function () { return state()[name]; }, set: function (on) { const what_ = {}; what_[name] = on; kit.set(what_); } }); };
          const two = el("div", "two", ""), worth = its.worth(), taps = ALONE.now().config.taps, rare = GIFT_SETS.TAPS.includes(taps) ? [] : [taps];
          two.append(kit.box(say("This helps"), kit.rules.helps.map(line)), kit.box(say("This makes trouble"), kit.rules.troubles.map(line)));
          kit.body.append(two, kit.box(say("And besides"), [
            tiktok ? kit.few({ key: "taps", word: say("Likes for a viewer's own helper"), all: GIFT_SETS.TAPS.slice(0, -1).concat(rare).map(function (many) { return [many, TN.format(many)]; }).concat([[0, say("Off")]]), now: function () { return ALONE.now().config.taps; }, set: function (many) { its.setting("taps", many); kit.again("taps-" + many); } }) : null,
            kit.flip({ key: "others", word: tiktok ? say("All other gifts") : say("Any other number of bits"), note: say("They help by their worth, at your prices"), under: true, on: function () { return state().others; }, set: function (on) { its.setting("others", on); kit.again("others"); } }),
            worth.length ? worths(worth, what, tiktok) : null,
            flip("escalate", say("Gift power: the more gifts, the wilder it gets")),
            flip("votes", say("The chat votes"), say("When a round is won, your viewers choose the next place from up to three.")),
            flip("surprise_live", say("Surprises while viewers play along, too"), say("For a quiet chat: something happens by itself now and then.")),
          ]), kit.box("", [
            kit.flip({ key: "together", word: say("For all games"), note: "VacuumAdventure · Station Shine", on: function () { return presets.together(); }, set: function (on) { presets.together(on); kit.again("together"); } }),
            its.mine().length ? kit.leads("mine", say("Your own presets"), function () { return TN.format(its.mine().length); }) : null,
          ]), el("p", "remark", !tiktok ? say("The first message of a viewer puts their name into the game. A follow sends a helper for a short while, a sub makes your brushes stronger, and a raid or subs for others bring a whole team.")
            : say("The first message of a viewer puts their name into the game. Likes charge what you set off with Space, and a follow or a share sends a helper for a short while.")));
        } },
      gift: { title: function (at) { const name = kit.effects()[at.effect][0]; return at.who === "twitch" ? name : say("Gift for: {0}", [name]); }, note: function (at) { return at.who === "twitch" ? say("How many bits set this off?") : say("A gift with a sign is in use already. Choose it, and the two change places."); }, sells: function (at) { return at.who === "tiktok" && viewers.learned(); },
        first: function (at) { const now = presets.of(at.who).asks(at.effect); return !now ? "" : at.who === "twitch" ? "bits:" + now : "gift:" + known(now).name; },
        make: function (at) {
          const its = presets.of(at.who), now = its.asks(at.effect), take = function (value) { its.exchange(at.effect, value); kit.back(); };
          if (at.who === "twitch") numbers(at, its, now, take); else gifts(at, its, now, take);
          if (now) kit.body.append(kit.wide("none", say("Switch effect off"), "", null, "", function () { take(""); }));
        } },
      find: { title: function () { return say("Search for a gift"); }, note: function (at) { return say("Gift for: {0}", [kit.effects()[at.effect][0]]); },
        make: function (at) {
          const its = presets.of(at.who), now = its.asks(at.effect), grid = el("div", "gifts", ""), take = function (name) { its.exchange(at.effect, name); kit.back(); kit.back(); }, key = GIFT_SETS.key; let found = [], wanted = "";
          const draw = function () {
            found = wanted.trim() ? GIFT_SETS.pick(viewers.gifts(), { find: wanted }) : [];
            grid.replaceChildren.apply(grid, found.slice(0, SHOWN).map(function (one) { return gift(one, at, its, now, take); }));
            if (wanted.trim() && !found.some(function (one) { return key(one.name) === key(wanted); })) grid.append(kit.wide("use", say("Use “{0}”", [wanted.trim()]), "", null, "", function () { take(wanted.trim()); }));
          };
          kit.writes({ key: at.key = at.key || "find:" + performance.now(), label: say("Search for a gift"), sample: "Rose", keys: GIFT, most: 60, form: String, whole: function () { return false; }, word: say("Search"), typed: function (text) { wanted = text; draw(); },
            run: function () {                                      // the one that is left, or the one that is written out. A name nobody knows may be a slip of the hand: it needs its button
              const one = found.length === 1 ? found[0] : found.find(function (other) { return key(other.name) === key(wanted); }); if (one) take(one.name); else setTimeout(function () { grid.querySelector("button").focus(); }, 0);
            } });
          kit.body.append(grid); draw();
        } },
      mine: { title: function () { return say("Your own presets"); }, note: function () { return ""; }, sells: function () { return presets.sign(); },
        make: function () {
          const its = presets.of("tiktok"); if (!its.mine().length) { setTimeout(function () { if (kit.at() === "mine") kit.back(); }, 0); return; }
          its.mine().forEach(function (set) {
            const box = kit.box(set.name, [act("rename:" + set.id, say("Rename"), function () { kit.turn("rename", set.id); }),
              act("remove:" + set.id, say("Delete"), function () { kit.turn("sure", { title: say("Delete “{0}”?", [set.name]), text: say("The gifts in your games stay as they are."), word: say("Delete"), run: function () { its.remove(set.id); kit.back(); } }); })]);
            box.querySelector("h3").dataset.notranslate = ""; kit.body.append(box);
          });
        } },
      rename: { title: function () { return say("Rename"); }, note: function () { return ""; },
        make: function (id) {
          const its = presets.of("tiktok"), set = its.mine().find(function (one) { return one.id === id; });
          kit.writes({ key: "rename:" + id, label: say("Name"), sample: set.name, keys: GIFT + "1234567890", most: 60, form: String, whole: function () { return false; }, word: say("Rename"), run: function (text) { its.rename(id, text); kit.back(); } }, set.name);
        } },
    };
    function leave() { kit.turn("sure", { title: say("Disconnect Twitch?"), text: say("The game forgets your channel and its viewers, and takes its rewards for channel points away. You can connect it again at any time."), word: say("Disconnect"), run: function () { kit.news(say("One moment…")); viewers.play("twitch", false).then(twitch.leave).then(function () { viewers.forget(); kit.back(); kit.news(""); }); } }); }
    return PAGES;
  };
})();
