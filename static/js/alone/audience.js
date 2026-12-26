/* Viewers who play along: whose they are, how it stands with them, and what they do. Nobody has to have any: without them the game is the calm one.

     ALONE.viewers.joined()          "tiktok", "twitch", or "" while the player plays for themself. One of them at a time: Twitch allows no picture in which viewers of both play
     ALONE.viewers.there()           they can play along at this moment: the stream runs, and the game hears it
     ALONE.viewers.play(who, on)     let the viewers of this platform play along, or nobody
     ALONE.viewers.tiktok()          { on, name, state, error, there, key, guest_gifts } as tiknova/audience.py says it; null where TikTok cannot be read (a phone)
     ALONE.viewers.set(what)         the name, the key or the gifts for guests; the answer has { success, error }
     ALONE.viewers.gifts()           resolves with every gift TikTok has, as far as it is known: [{ name, image_url, coins }], the cheapest first
     ALONE.viewers.forget()          nothing of any viewer stays here
     ALONE.viewers.changed           menu.js puts a function here: something is different now

   What a viewer does goes into the rules (static/js/played.js), as it does in TikNova. TikTok is heard by the program (tiknova/audience.py), Twitch by
   the page itself (twitch.js). Somebody has paid for a gift: the program numbers them, and says each one again until this page has it. */
(function () {
  "use strict";
  const twitch = ALONE.twitch, faces = new Map(), catalogue = new Map(), FACES_MOST = 3000;
  const viewers = ALONE.viewers = { changed: null };
  let game = null, tiktok = null, known = 0, was = null; const had = new Set();      // known: every gift up to this number has been played; had: those after it
  const post = function (address, data) { return fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data || {}) }).then(function (answer) { return answer.json(); }).catch(function () { return { success: false }; }); };

  viewers.tiktok = function () { return tiktok; };
  viewers.joined = function () { return tiktok && tiktok.on ? "tiktok" : twitch.on() ? "twitch" : ""; };
  viewers.there = function () { const who = viewers.joined(); return who === "tiktok" ? !!tiktok.there : who === "twitch" && twitch.there(); };
  viewers.avatar = function (name, link) { return faces.get(name) || twitch.face(name) || link || ""; };
  viewers.gift = function (name) { const one = catalogue.get(PLAYED.giftKey(name)); return one && one.image_url || ""; };

  /** What Twitch has beside bits, in the list the viewers read. */
  viewers.rows = function (rules) { return [[TN.say("Follow"), rules.support.follow]].concat(twitch.now().can ? [[TN.say("Sub"), rules.support.subscribe]] : [], [[TN.say("Raid"), rules.twitch.support.raid]]); };

  const take = function (event) {
    if (!game || ALONE.left()) return;
    if (event.avatar_url) { faces.delete(event.username); faces.set(event.username, event.avatar_url); if (faces.size > FACES_MOST) faces.delete(faces.keys().next().value); }
    if (event.type === "chat") game.chat(event); else if (event.type === "like") game.like(event); else if (event.type !== "gift") game.support(event);
    else { if (event.gift_image && !viewers.gift(event.gift)) catalogue.set(PLAYED.giftKey(event.gift), { name: event.gift, image_url: event.gift_image, coins: 0 }); game.gift(event); }
  };
  /** One of the program's, which may say a gift twice. */
  const told = function (event) {
    if (viewers.joined() !== "tiktok" || !game || ALONE.left()) return;
    if (event.number) { if (event.number <= known || had.has(event.number)) return; had.add(event.number); while (had.delete(known + 1)) known += 1; }
    take(event);
  };
  viewers.known = function () { return known; };
  viewers.missed = function (gifts) { (gifts || []).forEach(told); };

  /** Somebody else plays along now, or nobody, or the stream has begun: the picture shows it at once. Nothing of the viewers from before is left in it. */
  const look = function () {
    const joined = viewers.joined(), now = joined + (viewers.there() ? "!" : ""); if (!game || ALONE.left()) return;
    if (was !== null && was !== now) { if (was.replace("!", "") !== joined) { game.forget(); faces.clear(); } if (joined === "tiktok" && viewers.there()) learn(); game.configure({}); }
    was = now; if (viewers.changed) viewers.changed();
  };
  const learn = viewers.gifts = function () {
    return fetch("/api/gifts").then(function (answer) { return answer.json(); }).then(function (answer) { answer.gifts.forEach(function (one) { catalogue.set(PLAYED.giftKey(one.name), one); }); return answer.gifts; }).catch(function () { return []; });
  };
  viewers.set = async function (what) { const answer = await post("/api/audience/tiktok", what); if (answer.tiktok) { tiktok = answer.tiktok; look(); } return answer; };
  viewers.play = async function (who, on) {
    if (who === "twitch") { if (on && tiktok && tiktok.on) await viewers.set({ on: false }); twitch.play(on); look(); return { success: true }; }
    if (on) twitch.play(false);
    return viewers.set({ on: on });
  };
  viewers.forget = async function () { game.forget(); faces.clear(); return tiktok ? post("/api/audience/forget") : { success: true }; };

  twitch.changed = look; twitch.take = function (event) { if (viewers.joined() === "twitch") take(event); };
  twitch.gone = function (names) { if (game) game.forget(names); };
  twitch.joins = function () { if (tiktok && tiktok.on) viewers.set({ on: false }); };      // the player has just allowed it, so that is what they want now

  /** This page will play, and the program has said how it stands. */
  let owed = [];
  viewers.begin = function (answer, world) {
    tiktok = answer.tiktok || null; known = answer.known || 0; owed = answer.gifts || [];
    TN.on("audience_status", function (now) { tiktok = now; look(); });
    TN.on("stream_event", told);
    TN.on("stream_forget", function (what) { if (game && viewers.joined() === "tiktok") game.forget(what.names); });
    twitch.begin(world);
  };
  /** And now the rules are there. */
  viewers.plays = function (rules) {
    game = rules; look(); if (viewers.joined() === "tiktok") learn().then(function () { if (!ALONE.left()) game.configure({}); });
    setTimeout(function () { viewers.missed(owed); owed = []; }, 50);      // by then the window has heard that it plays
  };
})();
