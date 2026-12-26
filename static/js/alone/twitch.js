/* Twitch: what the viewers of the player's own channel do. The page listens by itself, on a computer as on a phone; nothing in between is needed.

     ALONE.twitch.ready()            whether this version of the game is known to Twitch at all (CLIENT below)
     ALONE.twitch.allow()            ask Twitch for a code, and wait until the player has entered it there. The page shows .now().code
     ALONE.twitch.play(on)           listen, or stop. ALONE.twitch.leave() forgets the channel, here and at Twitch
     ALONE.twitch.points(on)         every effect of the game becomes a reward for channel points, or none
     ALONE.twitch.now()              { state, error, user, on, there, live, code, points, can }
                                     state: "none" nobody has allowed it · "code" it waits for the player · "connecting" · "connected" · "again" the player has to allow it once more ·
                                     "error" it goes on trying. there: connected, and the channel is live. can: its viewers have bits, subs and points (affiliates and partners)
     ALONE.twitch.changed            static/js/alone/audience.js puts a function here, and .take(event), .gone(names)

   What Twitch says comes over a line it keeps open (EventSub). The game reads, and writes nothing in the chat. The right to read is a pair of
   keys: one for a few hours, and one that can be used once to get the next pair and that ends after thirty days without the game. Both are kept with the
   player's own data. Bits may do something in a game the streamer plays; nothing is staked with them, and nobody can win any.
   Another platform's viewers never play along at the same time: Twitch does not allow a picture in which both are mixed. */
(function () {
  "use strict";
  const CLIENT = "3j9uy1d5itkmpbjqf7wxgkal0l44lq";                 // the public number of the game at Twitch, from dev.twitch.tv (type "Public": there is no secret to it). Without it there is no Twitch in the game
  const RIGHTS = "user:read:chat bits:read channel:read:subscriptions moderator:read:followers channel:manage:redemptions";
  const GRANT = "urn:ietf:params:oauth:grant-type:device_code", REWARDS = "channel_points/custom_rewards", CLASH = "DUPLICATE_REWARD", HOUR = 3600;
  const POINTS = 20, PAUSE = 20, TITLE_MOST = 45, KEPT_MOST = 3000;      // a reward costs so many points for every bit the effect costs at first; seconds between two of a kind; letters of its name
  const twitch = ALONE.twitch = { client: CLIENT, id: "https://id.twitch.tv/oauth2/", api: "https://api.twitch.tv/helix/", line: "wss://eventsub.wss.twitch.tv/ws", second: 1000, changed: null, take: null, gone: null };      // second: a test lets time run faster
  let mine = {}, world = "home", state = "none", error = "", code = null, live = false, line = null, turn = 0, tries = 0, heard = 0, patience = 30, asked = 0, renewing = null, looking = null;
  const faces = new Map(), seen = [], followed = new Set();
  const say = TN.say, now = function () { return Date.now(); }, later = function (seconds) { return new Promise(function (run) { setTimeout(run, seconds * twitch.second); }); };
  const keep = function () { ALONE.keep("twitch", mine); };
  const stand = function (next, why) { state = next; error = why || ""; if (twitch.changed) twitch.changed(); };

  // ── Asking Twitch ──
  const form = async function (what, fields) {
    const answer = await fetch(twitch.id + what, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(Object.assign({ client_id: twitch.client }, fields)).toString() });
    return { status: answer.status, told: await answer.json().catch(function () { return {}; }) };
  };
  const took = function (told) { Object.assign(mine, { key: told.access_token, next: told.refresh_token, until: now() + (Number(told.expires_in) || 3600) * 1000 }); keep(); };
  /** The next pair of keys. The one that is used for it ends with that, so it happens once at a time, and what comes back is kept before anything else. */
  const renew = function () {
    if (!renewing) renewing = form("token", { grant_type: "refresh_token", refresh_token: mine.next }).then(function (answer) {
      if (answer.status === 200 && answer.told.access_token) { took(answer.told); return true; }
      if (answer.status === 400 || answer.status === 401) { Object.assign(mine, { key: "", next: "" }); keep(); shut(); stand("again"); return false; }
      throw new Error("Twitch: " + answer.status);
    }).finally(function () { renewing = null; });
    return renewing;
  };
  /** One question to Twitch, with a key that is still good. Throws when nobody can be reached; .status says what it has answered. */
  const ask = async function (method, what, query, data, again) {
    if (mine.until - now() < 60000 && !(await renew())) return { status: 401, told: {} };
    const words = new URLSearchParams(); Object.keys(query || {}).forEach(function (name) { [].concat(query[name]).forEach(function (one) { words.append(name, one); }); });
    const answer = await fetch(twitch.api + what + (query ? "?" + words : ""), { method: method, headers: Object.assign({ Authorization: "Bearer " + mine.key, "Client-Id": twitch.client }, data ? { "Content-Type": "application/json" } : {}), body: data ? JSON.stringify(data) : undefined });
    if (answer.status === 401 && !again) return (await renew()) ? ask(method, what, query, data, true) : { status: 401, told: {} };
    return { status: answer.status, told: answer.status === 204 ? {} : await answer.json().catch(function () { return {}; }) };
  };

  /** Twitch wants to be asked at every start and every hour whether the player still allows it: they can take it back there at any time. */
  const valid = async function () { const answer = await fetch(twitch.id + "validate", { headers: { Authorization: "OAuth " + mine.key } }); return answer.status !== 401 || renew(); };
  setInterval(function () { if (line && twitch.on() && now() - asked >= HOUR * twitch.second) { asked = now(); valid().catch(function () { asked = 0; }); } }, 5000);

  // ── The player allows it ──
  twitch.allow = async function () {
    shut(); const at = ++turn; code = null; stand("code");
    let answer; try { answer = await form("device", { scopes: RIGHTS }); } catch (problem) { answer = { status: 0, told: {} }; }
    if (at !== turn) return;
    if (answer.status !== 200) { stand("none", say("Twitch gave no answer. Try again later.")); return; }
    const told = answer.told, ends = now() + told.expires_in * twitch.second; code = { word: told.user_code }; stand("code");
    while (now() < ends) {
      await later(Math.max(1, told.interval || 5));
      if (at !== turn) return;
      let said; try { said = await form("token", { scopes: RIGHTS, device_code: told.device_code, grant_type: GRANT }); } catch (problem) { continue; }
      if (at !== turn) return;
      if (said.status === 200) { code = null; Object.assign(mine, { on: true }); took(said.told); tries = 0; if (twitch.joins) twitch.joins(); start(); return; }
      if (said.told.message !== "authorization_pending" && said.status < 500) break;
    }
    code = null; stand("none", say("The code is no longer valid. Ask for a new one."));
  };
  /** The player has changed their mind while the code was there. */
  twitch.unask = function () { if (state === "code") { turn += 1; code = null; stand(mine.next ? "off" : "none"); } };

  // ── Listening ──
  /** Let go of the line. What is still on its way does not count any more. */
  const shut = function () { turn += 1; live = false; if (line) { const old = line; line = null; old.close(); } };
  const wait = async function (at, why) {                          // it did not work, or it broke off: once more, and a little later each time
    tries += 1; stand(why ? "error" : "connecting", why);
    await later([1, 2, 5, 15, 30, 60][Math.min(tries - 1, 5)]); if (at === turn && mine.on) start();
  };
  async function start() {
    shut(); const at = turn; stand("connecting");
    try {
      if (mine.until - now() > 60000) await valid(); asked = now(); if (at !== turn) return;      // turn: the player has to allow it again, and the page says so
      const me = await ask("GET", "users"); if (at !== turn) return;
      const user = (me.told.data || [])[0]; if (!user) throw new Error("nobody");
      if (mine.user && mine.user.id !== user.id) Object.assign(mine, { points: false, rewards: {} });      // another channel than before
      mine.user = { id: user.id, login: user.login, name: user.display_name || user.login, kind: user.broadcaster_type || "" }; keep();
      listen(twitch.line, null, at);
    } catch (problem) { if (at === turn) wait(at, say("Twitch cannot be reached. The game keeps trying.")); }
  }
  /** Open a line. before: the one it takes the place of, which goes on speaking until this one is there. */
  function listen(address, before, at) {
    const next = new WebSocket(address); let there = false; if (!before) line = next; heard = now();
    next.onmessage = function (event) {
      if (at !== turn) return; heard = now(); let said; try { said = JSON.parse(event.data); } catch (problem) { return; }
      const kind = said.metadata && said.metadata.message_type, session = said.payload && said.payload.session;
      if (kind === "session_welcome") {
        there = true; patience = session.keepalive_timeout_seconds || 10; line = next;
        if (before) before.close(); else wish(session.id, at);
      } else if (kind === "session_reconnect") listen(session.reconnect_url, next, at);
      else if (kind === "revocation") { if (said.payload.subscription.status !== "version_removed") { shut(); Object.assign(mine, { key: "", next: "" }); keep(); stand("again"); } }
      else if (kind === "notification") {
        const number = said.metadata.message_id; if (seen.includes(number)) return; seen.push(number); if (seen.length > 200) seen.shift();      // Twitch may say something twice
        happened(said.payload.subscription.type, said.payload.event || {});
      }
    };
    next.onclose = function () { if (at === turn && line === next) { line = null; live = false; wait(at, tries ? say("Twitch cannot be reached. The game keeps trying.") : ""); } else if (at === turn && before && !there) { /* the line before still speaks, and closes by itself */ } };
  }
  /** What the game wants to hear. Without the chat there is no game; the rest may be missing, as subs are on a small channel. */
  const wish = async function (session, at) {
    const id = mine.user.id, me = { broadcaster_user_id: id }, both = { broadcaster_user_id: id, user_id: id };
    const all = [["channel.chat.message", "1", both], ["channel.chat.clear_user_messages", "1", both], ["channel.follow", "2", { broadcaster_user_id: id, moderator_user_id: id }], ["channel.raid", "1", { to_broadcaster_user_id: id }], ["stream.online", "1", me], ["stream.offline", "1", me]]
      .concat(mine.user.kind ? [["channel.bits.use", "1", me], ["channel.subscribe", "1", me], ["channel.subscription.gift", "1", me], ["channel.subscription.message", "1", me], ["channel.channel_points_custom_reward_redemption.add", "1", me]] : []);
    try {
      const answers = await Promise.all(all.map(function (one) { return ask("POST", "eventsub/subscriptions", null, { type: one[0], version: one[1], condition: one[2], transport: { method: "websocket", session_id: session } }); }));
      if (at !== turn) return;
      if (answers[0].status !== 202) throw new Error("chat: " + answers[0].status);
      answers.forEach(function (answer, n) { if (answer.status !== 202) console.info("[VacuumAdventure] Twitch does not tell", all[n][0], answer.status, answer.told.message || ""); });
      const streams = await ask("GET", "streams", { user_id: id }); if (at !== turn) return;
      live = (streams.told.data || []).length > 0; tries = 0; stand("connected");
      if (mine.points && mine.user.kind) offer(at).catch(function () { /* at the next start */ });
    } catch (problem) { if (at === turn) { const old = line; line = null; if (old) old.close(); wait(at, say("Twitch cannot be reached. The game keeps trying.")); } }
  };
  setInterval(function () { if (line && mine.on && now() - heard > (patience + 10) * twitch.second) { const old = line, at = turn; line = null; live = false; old.close(); wait(at, ""); } }, 5000);      // a line that is open and silent is a broken one

  // ── What happens there ──
  /** Pictures of viewers are asked for by the hundred. The promise waits for one of them, but not long: nobody waits for a gift because of a picture. */
  const wanted = new Map();
  const face = function (id, login) {
    if (!id || faces.has(login)) return Promise.resolve();
    if (!wanted.has(id)) { let come; const one = { login: login, there: new Promise(function (run) { come = run; }) }; one.come = come; wanted.set(id, one); }
    if (!looking) looking = later(0.4).then(fetched).catch(function () { /* they have none, then */ }).finally(function () { looking = null; });
    return Promise.race([wanted.get(id).there, later(1.2)]);
  };
  const fetched = async function () {
    while (wanted.size) {
      const some = Array.from(wanted).slice(0, 100); some.forEach(function (one) { wanted.delete(one[0]); });
      try { const answer = await ask("GET", "users", { id: some.map(function (one) { return one[0]; }) }); (answer.told.data || []).forEach(function (user) { faces.set(user.login, user.profile_image_url || ""); }); } finally { some.forEach(function (one) { one[1].come(); }); }
      while (faces.size > KEPT_MOST) faces.delete(faces.keys().next().value);
    }
  };
  const happened = function (kind, event) {
    const at = turn, from = kind === "channel.raid" ? "from_broadcaster_user_" : kind === "channel.chat.message" ? "chatter_user_" : "user_", id = event[from + "id"], login = event[from + "login"] || "", name = event[from + "name"] || login;
    const tell = function (what) { const event_ = Object.assign({ username: login || "anonymous", nickname: name || say("Somebody"), avatar_url: faces.get(login) || "" }, what); if (at === turn && twitch.take) twitch.take(event_); };
    const soon = function (what) { face(id, login).then(function () { tell(what); }); };
    if (kind === "channel.chat.message") {
      if (event.source_broadcaster_user_id && event.source_broadcaster_user_id !== mine.user.id) return;      // written in another channel that shares its chat with this one: those people see another picture
      face(id, login); tell({ type: "chat", message: event.message && event.message.text || "" });
    } else if (kind === "channel.chat.clear_user_messages") { if (twitch.gone) twitch.gone([event.target_user_login]); }      // sent away by a moderator
    else if (kind === "channel.follow") { if (!followed.has(login)) { followed.add(login); soon({ type: "follow" }); } }
    else if (kind === "channel.raid") soon({ type: "raid", count: 1 });
    else if (kind === "channel.bits.use") soon({ type: "gift", gift: event.bits + " Bits", count: 1, diamonds_total: Number(event.bits) || 0 });
    else if (kind === "channel.subscribe") { if (!event.is_gift) soon({ type: "subscribe" }); }      // the one who gives it away is the one who helps
    else if (kind === "channel.subscription.message") soon({ type: "subscribe" });
    else if (kind === "channel.subscription.gift") soon({ type: "gifted", count: Number(event.total) || 1 });
    else if (kind === "stream.online" || kind === "stream.offline") { live = kind === "stream.online"; followed.clear(); if (twitch.changed) twitch.changed(); }
    else if (kind === "channel.channel_points_custom_reward_redemption.add") {
      const own = mine.rewards[world] || {}, effect = Object.keys(own).find(function (one) { return own[one] === event.reward.id; });
      if (!effect) return;                                         // one of the streamer's own
      soon({ type: "gift", effect: effect, gift: event.reward.title, count: 1, diamonds_total: 0 });
      ask("PATCH", REWARDS + "/redemptions", { id: event.id, broadcaster_id: mine.user.id, reward_id: event.reward.id }, { status: "FULFILLED" }).catch(function () { /* it stays in the streamer's list, that is all */ });
    }
  };

  // ── Channel points ──
  /** The rewards of the game that is played stand in the channel, those of the other one do not. Points for something that was wished for while the game was closed are given back. */
  const offer = async function (at) {
    const id = mine.user.id, rules = PLAYED.GAMES[world], me = { broadcaster_id: id };
    const answer = await ask("GET", REWARDS, { broadcaster_id: id, only_manageable_rewards: true }); if (at !== turn || answer.status !== 200) return;
    const there = new Map((answer.told.data || []).map(function (one) { return [one.id, one]; })); mine.rewards = mine.rewards || {}; const own = mine.rewards[world] = mine.rewards[world] || {};
    for (const effect of rules.helps.concat(rules.troubles)) {
      if (at !== turn) return;
      const one = there.get(own[effect]);
      if (one) {
        if (!one.is_enabled) await ask("PATCH", REWARDS, { broadcaster_id: id, id: one.id }, { is_enabled: true });
        const open = await ask("GET", REWARDS + "/redemptions", { broadcaster_id: id, reward_id: one.id, status: "UNFULFILLED", first: 50 }), late = (open.told.data || []).map(function (wish_) { return wish_.id; });
        if (late.length) await ask("PATCH", REWARDS + "/redemptions", { id: late, broadcaster_id: id, reward_id: one.id }, { status: "CANCELED" });
        continue;
      }
      const name = Array.from(say(rules.names[effect])), make = function (title) { return ask("POST", REWARDS, me, { title: title, cost: rules.twitch.bits[effect] * POINTS, background_color: rules.helps.includes(effect) ? "#2F8F6B" : "#B8463C", is_global_cooldown_enabled: true, global_cooldown_seconds: PAUSE }); };
      let made = await make(name.slice(0, TITLE_MOST).join("")); if (made.status === 400 && String(made.told.message).includes(CLASH)) made = await make(name.slice(0, TITLE_MOST - 5).join("") + " (VA)");      // the streamer has one of this name already
      if (made.status === 200) { own[effect] = made.told.data[0].id; keep(); }
    }
    for (const one of there.values()) if (!Object.values(own).includes(one.id) && one.is_enabled) await ask("PATCH", REWARDS, { broadcaster_id: id, id: one.id }, { is_enabled: false });
  };
  const withdraw = async function (gone) {                         // gone: for good. Otherwise nobody can wish for anything while the game is closed
    const id = mine.user && mine.user.id, all = [].concat.apply([], Object.values(mine.rewards || {}).map(function (own) { return Object.values(own); }));
    await Promise.all(all.map(function (one) { return (gone ? ask("DELETE", REWARDS, { broadcaster_id: id, id: one }) : ask("PATCH", REWARDS, { broadcaster_id: id, id: one }, { is_enabled: false })).catch(function () { /* the next start puts it right */ }); }));
    if (gone) { mine.rewards = {}; keep(); }
  };
  twitch.points = async function (on) { mine.points = !!on; keep(); if (twitch.changed) twitch.changed(); if (on) await offer(turn).catch(function () { /* at the next start */ }); else await withdraw(true); };

  // ── From outside ──
  twitch.ready = function () { return !!twitch.client; };
  twitch.on = function () { return !!(twitch.client && mine.on && mine.next); };
  twitch.there = function () { return twitch.on() && state === "connected" && live; };
  twitch.face = function (login) { return faces.get(login) || ""; };
  twitch.now = function () { return { state: state, error: error, user: mine.user || null, on: twitch.on(), there: twitch.there(), live: live, code: code, points: !!mine.points, can: !!(mine.user && mine.user.kind), known: !!mine.next }; };
  twitch.begin = function (which) { world = which; mine = ALONE.kept("twitch") || {}; if (!twitch.client) return; state = mine.user && !mine.next ? "again" : mine.next ? "off" : "none"; if (twitch.on()) start(); };
  twitch.play = function (on) { if (mine.on === !!on || !mine.next) return; mine.on = !!on; keep(); tries = 0; if (on) start(); else { if (mine.points) withdraw(false); shut(); stand("off"); } };
  /** The game ends: what viewers could wish for with their points is taken down first, but nobody waits long for that. */
  twitch.close = function () { const points = twitch.on() && mine.points && state === "connected"; const done = points ? Promise.race([withdraw(false), later(2)]) : Promise.resolve(); return done.then(shut); };
  /** Nothing of the channel stays here, and the game can read nothing there any more. */
  twitch.leave = async function () {
    if (mine.next) { if (mine.user) await Promise.race([withdraw(true), later(5)]); await form("revoke", { token: mine.key }).catch(function () { /* it ends by itself */ }); }
    shut(); mine = {}; keep(); faces.clear(); followed.clear(); stand("none");
  };
})();
