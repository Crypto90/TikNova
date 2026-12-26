/* The pages "Play with viewers" of the start screen: whose viewers play along, how Twitch allows it, and which gift does what. How it stands is known by
   static/js/alone/audience.js, what a gift does by the rules (played.js); TikNova has the same settings under 3D Games.

     ALONE.crowd.any()         whether there is a platform the game can hear on this device: on a phone that is Twitch alone
     ALONE.crowd.note()        what stands under the line of the start screen that leads here
     ALONE.crowd.said()        in a few words: who plays along
     ALONE.crowd.pages(kit)    the pages, built out of the parts of menu.js */
(function () {
  "use strict";
  const say = TN.say, viewers = ALONE.viewers, twitch = ALONE.twitch, crowd = ALONE.crowd = {};
  const NAME = "abcdefghijklmnopqrstuvwxyz0123456789._", GIFT = "abcdefghijklmnopqrstuvwxyz ", SECRET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-", SHOWN = 60;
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
    /** An answer of the program: what it refuses is said above the page. */
    const heard = function (answer) { kit.news(answer.success ? "" : answer.error ? sorry(answer.error) : say("That did not work. Try again."), true); return answer; };
    const allow = function () { twitch.allow(); kit.turn("twitch"); };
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
            ]));
          }
          if (can.twitch) {
            const it = twitch.now, now = it(), again = now.state === "again";
            two.append(kit.box("Twitch", !now.known || again ? [again || now.error ? status(function () { return twitchSays(it()); }) : null, kit.wide("twitch-allow", say("Connect with Twitch"), say("With a code, and without a password"), null, "", allow), again ? act("twitch-leave", say("Disconnect"), leave) : null] : [
              kit.flip({ key: "twitch-on", word: say("My Twitch viewers play along"), on: function () { return it().on; }, set: function (on) { viewers.play("twitch", on); } }),
              status(function () { return twitchSays(it()); }),
              (function () { const line = kit.row({}, "", say("Your channel")), name = el("small", "", now.user ? now.user.name : ""); name.dataset.notranslate = ""; line.appendChild(name); return line; })(),
              now.can ? kit.flip({ key: "points", word: say("Channel points"), note: say("Every effect becomes a reward in your channel. You can change its price on Twitch."), under: true, on: function () { return it().points; }, set: function (on) { twitch.points(on); } })
                : el("p", "remark", say("Bits, subs and channel points come with the Affiliate programme of Twitch. Until then your viewers play along with chat, follows and raids.")),
              act("twitch-leave", say("Disconnect"), leave),
            ]));
          }
          kit.body.append(two, kit.box("", [
            viewers.joined() ? kit.leads("does", say("What your viewers do"), function () { return ""; }) : null,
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
      does: { title: function () { return say("What your viewers do"); }, note: function () { return viewers.joined() === "twitch" ? say("Whoever cheers exactly so many bits sets this off. The list is shown in the game, so your viewers know it.") : say("Each gift does one thing. The list is shown in the game, so your viewers know it."); },
        sells: function () { return [viewers.joined(), kit.state().legend]; }, first: function () { return "does-" + kit.rules.helps[0]; },
        make: function () {
          const what = kit.effects(), two = el("div", "two", ""), state = kit.state, legend = state().legend, live = viewers.joined(); two.style.marginTop = 0;
          const line = function (effect) {
            const one = kit.row({ tag: "button" }, what[effect][1], what[effect][0]), its = legend.find(function (row) { return row.effect === effect; }), by = el("small", "", its ? its.gift : say("No gift")); one.type = "button"; one.dataset.key = "does-" + effect;
            if (its) by.dataset.notranslate = ""; if (its && its.image) { const picture = document.createElement("img"); picture.alt = ""; picture.src = its.image; by.prepend(picture); }
            one.appendChild(by); one.addEventListener("click", function () { kit.turn("gift", effect); }); return one;
          };
          const flip = function (name, word, note) { return kit.flip({ key: name, word: word, note: note, under: true, on: function () { return state()[name]; }, set: function (on) { const what_ = {}; what_[name] = on; kit.set(what_); } }); };
          two.append(kit.box(say("This helps"), kit.rules.helps.map(line)), kit.box(say("This makes trouble"), kit.rules.troubles.map(line)));
          kit.body.append(two, kit.box(say("And besides"), [
            flip("others", say("Every other gift helps, by its worth")), flip("escalate", say("Gift power: the more gifts, the wilder it gets")),
            flip("votes", say("The chat votes"), say("When a round is won, your viewers choose the next place from up to three.")),
            live === "tiktok" ? kit.few({ key: "taps", word: say("Likes for a viewer's own helper"), all: [[0, say("Off")], [50, "50"], [100, "100"], [250, "250"], [500, "500"]], now: function () { return state().taps; }, set: function (taps) { kit.set({ taps: taps }); } }) : null,
            flip("surprise_live", say("Surprises while viewers play along, too"), say("For a quiet chat: something happens by itself now and then.")),
          ]), el("p", "remark", live === "twitch" ? say("The first message of a viewer puts their name into the game. A follow sends a helper for a short while, a sub makes your brushes stronger, and a raid or subs for others bring a whole team.")
            : say("The first message of a viewer puts their name into the game. Likes charge what you set off with Space, and a follow or a share sends a helper for a short while.")));
        } },
      gift: { title: function (effect) { return kit.effects()[effect][0]; }, note: function () { return viewers.joined() === "twitch" ? say("How many bits set this off?") : say("Which gift sets this off? Choose one, or write its name as TikTok shows it."); }, first: function () { return "none"; },
        make: function (effect) {
          const bits = viewers.joined() === "twitch", name = (bits ? "bits_" : "gift_") + effect, now = kit.state().legend.find(function (row) { return row.effect === effect; });
          const set = function (value) {
            const what = {}; what[name] = value; const answer = ALONE.choose(what);
            if (answer.success) { kit.back(); return; }
            kit.news(bits ? say("{0} already does something else: {1}.", [value + " Bits", kit.effects()[answer.twin][0]]) : say("{0} already does something else: {1}. A gift can do one thing only.", [value, kit.effects()[answer.twin][0]]), true);
          };
          const grid = el("div", "gifts", ""), wanted = { text: "" }; let all = [];
          const draw = function () {
            const some = all.filter(function (one) { return one.name.toLowerCase().includes(wanted.text); }).slice(0, SHOWN);
            grid.replaceChildren.apply(grid, some.map(function (one) { const b = kit.button("", "gift:" + one.name, function () { set(one.name); }); b.dataset.notranslate = ""; if (one.image_url) { const picture = document.createElement("img"); picture.alt = ""; picture.loading = "lazy"; picture.src = one.image_url; b.appendChild(picture); } b.append(el("b", "", one.name), el("span", "tn-tabular", one.coins ? TN.format(one.coins) : "")); return b; }));
          };
          if (now) kit.body.append(kit.wide("none", say("No gift"), say("This effect is switched off then."), null, "", function () { set(bits ? 0 : ""); }));
          kit.writes({ key: name, label: kit.effects()[effect][0], sample: now ? now.gift : bits ? "100" : "Rose", keys: bits ? "1234567890" : GIFT, most: bits ? 6 : 60, form: bits ? function (text) { return text.replace(/\D/g, ""); } : String, whole: function () { return false; }, word: say("Take this"),
            typed: function (text) { wanted.text = text.trim().toLowerCase(); draw(); }, run: function (text) { set(bits ? Number(text) : text.trim()); } });
          if (bits) return;
          kit.body.append(grid); viewers.gifts().then(function (gifts) { all = gifts; draw(); });
        } },
    };
    function leave() { kit.turn("sure", { title: say("Disconnect Twitch?"), text: say("The game forgets your channel and its viewers, and takes its rewards for channel points away. You can connect it again at any time."), word: say("Disconnect"), run: function () { kit.news(say("One moment…")); viewers.play("twitch", false).then(twitch.leave).then(function () { viewers.forget(); kit.back(); kit.news(""); }); } }); }
    return PAGES;
  };
})();
