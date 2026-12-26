/* The levels of VacuumAdventure that are sold, on a device without Python: what tiknova/levels.py does on a computer, sentence for sentence.

   The same codes, the same membership, the same signed packs and the same list from the same shop. Everything is checked here, with the public
   halves of the project's keys, so what is there can be played without a connection. The shop is asked when somebody looks at the levels or
   redeems a code, and once a day if something was bought; before that nobody is spoken to.

     const levels = await LEVELS.open(INFO, shell);
     levels.known()                  { shop, known, open, faces, about }: what the page is told (_open_levels in tiknova/alone.py)
     levels.act(action, data)        redeem { code }, choose { level }, lost { email }, refresh, release, look: { success, error, got }
     levels.scripts(level)           what a level that is open brings along, or null
     levels.offer(what)              the address on Ko-fi that belongs to "one", "five", "all" or "member", or ""
     levels.keepUp()                 now and then: once a day it looks after what was bought

   INFO: { decks, free, engine, game, shop, proofKey, supporterKey, packKey, media, member, memberPrice, standalone, kofi, offers } (scripts/phone.py takes them from
   tiknova/levels_info.py). shell is what the device does for it:
     clock()                         seconds
     language()                      of the page
     read(name), keep(name, text)    a text that stays; null if there is none
     post(address, fields)           a promise of { status, type, text }; it is refused when nobody can be reached. ask(address, fields) the same as GET
     pull(address, fields, most)     a file, put aside: { status, type, size, sha256 }, or with text where the answer is none. No more than most bytes
     names()                         what is in that file: [[name, size], …]
     unpack(level, text)             put it in the place of the level, with this text beside it (pack.json). Was there one before?
     drop()                          all levels that were unpacked
     packs                           { level: text } as they are there at the start
     tell()                          something is different now

   Whoever changes something in one of the two changes the other: tests/test_phone.py does the same with both, against the same made-up shop. */
(function () {
  "use strict";
  const LEVELS = window.LEVELS = {};
  const FRESH = { owner: "", seed: "", proofs: [], credits: 0, member: false, key: "", checked: 0, shop: {}, looked: 0 };
  const MOST_PACK = 80 * 1024 * 1024, MOST_FILES = 1000, NEW_FOR = 7 * 86400, LOOK_EVERY = 3600, CHECK_EVERY = 24 * 3600, RENEW_WITHIN = 10 * 86400, TRIES = 4;
  const CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const PROOF = /^\{"v":1,"inst":"([A-Za-z0-9_-]{43})","item":"level:([a-z0-9-]{1,40})","iat":(\d{1,12}),"exp":(\d{1,12})\}$/, KEY = /^\{"v":1,"id":"([0-9a-f]{16})","exp":([1-9]\d{0,11})\}$/;
  const FILE = /^(?!.*\.\.)(?:js\/home_[a-z0-9_]+(?:\.kit)?\.js|sounds\/home-[a-z0-9-]+\.mp3|(?:look|things|light)\/[\w.-]+(?:\/[\w.-]+)?)$/;
  const LATER = "The shop does not have this yet. Try again later.", NO_ANSWER = "The shop gave no answer. Try again later.", FULL = "This code is in use in six places already: every app on every computer counts. Remove one of them first.";
  const UNPACKED = "The levels could not be unpacked. Is there enough space on this computer?";
  class ShopError extends Error { }                                // something the player can be told in plain words
  class Offline extends ShopError { constructor() { super("The shop cannot be reached. Check the connection and try again."); } }      // asking for the next thing would only take as long again

  const words = function (text) { return new TextEncoder().encode(text); };
  const plain = function (value) { return !!value && typeof value === "object" && !Array.isArray(value); };
  const parsed = function (text) { try { return JSON.parse(text); } catch (error) { return null; } };
  const signed = async function (prefix, text, key) {              // what a signed text says, if it was signed with this key
    const parts = typeof text === "string" && text.startsWith(prefix) && text.length < 600 ? text.slice(prefix.length).split(".") : [];
    if (parts.length !== 2) return "";
    const said = SIGNED.unb64(parts[0]);
    return said && await SIGNED.verify(SIGNED.unb64(key), said, SIGNED.unb64(parts[1])) ? new TextDecoder().decode(said) : "";
  };

  // ── The card of a level that is newer than this game (tiknova/levels_cards.py) ──
  const CARD_ID = /^[a-z][a-z0-9]{1,39}$/, NAME = /^[a-z][a-z0-9]{1,29}$/, LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/, MOST_PICTURE = 40000, MOST_DRAWING = 8000, MOST_TEXT = 600;
  const isText = function (value, most) { return typeof value === "string" && value.trim().length > 0 && Array.from(value).length <= (most || MOST_TEXT); };
  const isGift = function (row, texts) {
    return Array.isArray(row) && row.length === 4 && row[0] !== null && [row[0], row[2], row[3]].every(function (n) { return n === null || Number.isInteger(n) && n >= 0 && n < texts.length; })
      && NAME.test(String(row[1])) && (row[2] === null || texts[row[2]].includes("{0}"));
  };
  const card = async function (said) {
    if (!plain(said)) return null;
    const texts = said.texts;
    if (!(Array.isArray(texts) && texts.length >= 3 && texts.every(function (text) { return isText(text); }) && plain(said.words) && plain(said.gifts) && plain(said.drawings))) return null;
    if (!Object.entries(said.words).every(function (one) { return LANGUAGE.test(one[0]) && Array.isArray(one[1]) && one[1].length === texts.length && one[1].every(function (text) { return isText(text); }); })) return null;
    if (!Object.entries(said.gifts).every(function (one) { return NAME.test(one[0]) && isGift(one[1], texts); }) || !Object.entries(said.drawings).every(function (one) { return NAME.test(one[0]) && isText(one[1], MOST_DRAWING); })) return null;
    if (typeof said.picture !== "string" || said.picture.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(said.picture)) return null;
    const picture = SIGNED.bytes(said.picture), at = function (from) { return String.fromCharCode.apply(null, picture.subarray(from, from + 4)); };
    if (!(at(0) === "RIFF" && at(8) === "WEBP" && picture.length <= MOST_PICTURE)) return null;
    return { texts: texts, words: said.words, gifts: said.gifts, drawings: said.drawings, picture: "data:image/webp;base64," + said.picture };
  };
  const about = function (it, language) {
    const texts = Object.hasOwn(it.words, language) ? it.words[language] : it.texts, say = function (n) { return n === null ? null : texts[n]; }, gifts = {};
    Object.entries(it.gifts).forEach(function (one) { gifts[one[0]] = [say(one[1][0]), one[1][1], say(one[1][2]), say(one[1][3])]; });
    return { name: texts[0], line: texts[1], told: texts[2], drawings: it.drawings, gifts: gifts };
  };

  // ── What there is to buy (shop() in tiknova/levels_info.py) ──
  const isPrice = function (text) { return typeof text === "string" && text.length > 0 && text.length <= 14 && /\d/.test(text); };
  const isOffer = function (offer) { return plain(offer) && /^[a-z0-9-]{1,20}$/.test(String(offer.id)) && Number.isInteger(offer.levels) && offer.levels >= 0 && offer.levels <= 1000 && isPrice(offer.price) && typeof offer.kofi === "string" && /^[A-Za-z0-9]{4,24}$/.test(offer.kofi); };
  const APP = /^https:\/\/(?:(?:www\.)?vacuumadventure\.(?:com|de|net|app)|github\.com\/Crypto90\/VacuumAdventure)(?:\/[\w./#-]*)?$/;
  const sells = function (INFO, said) {
    const listed = plain(said) && Array.isArray(said.offers) ? said.offers.filter(isOffer) : [];
    return {
      offers: (listed.length ? listed : INFO.offers).map(function (offer) { return { id: offer.id, levels: offer.levels, price: offer.price, kofi: offer.kofi, url: offer.kofi ? "https://ko-fi.com/s/" + offer.kofi : INFO.kofi + "/shop" }; }),
      price: plain(said) && isPrice(said.member) ? said.member : INFO.memberPrice, standalone: plain(said) && APP.test(String(said.standalone)) ? said.standalone : INFO.standalone,
    };
  };

  /** The server's refusals in the game's own words, so that they are translated; what is new there is passed on as it is. */
  const refused = function (said, status, ofCode) {
    const known = { full: FULL, replaced: "This code was replaced by a new one that was sent by e-mail. Enter the newest one.", none: "This code has no levels left to choose.", covered: "You have this level already.",
      rate_limited: "That was enough for today. Try again tomorrow.", again: "This code was just used somewhere else. Try again." };
    if (Object.hasOwn(known, said.code)) return known[said.code];
    if (status === 404) return ofCode ? "This code is not known. Check it against the e-mail." : LATER;
    if (said.error === "unknown action") return LATER;             // the shop runs an older version than this game
    return String(said.error || NO_ANSWER).slice(0, 300);
  };
  const answered = function (response, ofCode) {
    const said = parsed(response.text);
    if (!plain(said)) throw new ShopError(NO_ANSWER);
    if (response.status !== 200 || !said.ok) throw new ShopError(refused(said, response.status, ofCode));
    return said;
  };
  /** A code as it is written ("ABCD-EFGH-JKLM-NPQR"), or "" if this is none. */
  const codeOf = LEVELS.codeOf = function (text) { const letters = String(text || "").replace(/[\s-]/g, "").toUpperCase(); return letters.length === 16 && Array.from(letters).every(function (letter) { return CODE.includes(letter); }) ? letters.match(/.{4}/g).join("-") : ""; };

  LEVELS.open = async function (INFO, shell) {
    const now = shell.clock, order = INFO.decks, isFree = function (level) { return INFO.free.includes(level); };
    const busy = { level: "", done: 0, of: 0, error: "" }, seen = { late: 0, tried: new Set(), failed: {}, replaced: 0, looked: false }, packs = {};
    let kept = Object.assign({}, FRESH, parsed(shell.read("home_levels") || "")), list = shell.read("levels_list") || "";

    // ── What the project has signed: looked at whenever something of it changes ──
    let own = "", names = new Set(), until = 0, entries = {}, cards = {};
    const proven = async function (proof) { const match = PROOF.exec(await signed("psrpt-o1.", proof, INFO.proofKey)); return match && match[1] === own ? match[2] : ""; };      // its end does not matter: what was bought stays
    const paidUntil = async function (key) { const match = KEY.exec(typeof key === "string" ? await signed("psrpt-s1.", key.trim(), INFO.supporterKey) : ""); return match ? Number(match[2]) : 0; };
    const checked = async function (said) { const text = String(said && said.list || ""); return await SIGNED.verify(SIGNED.unb64(INFO.packKey), words(text), SIGNED.unb64(said && said.sig)) ? parsed(text) : null; };
    const readList = async function () {
      const listed = list ? await checked(parsed(list)) : null; entries = {}; cards = {};
      if (!listed || listed.engine !== INFO.engine) return;
      listed.levels.forEach(function (entry) { entries[entry.id] = entry; });
      for (const level of Object.keys(entries)) { const one = CARD_ID.test(level) ? await card(entries[level].card) : null; if (one) cards[level] = one; }
    };
    const readKept = async function () {
      own = SIGNED.b64(await SIGNED.half(SIGNED.unb64(kept.seed)) || new Uint8Array()); until = await paidUntil(kept.key); names = new Set();
      for (const proof of kept.proofs) names.add(await proven(proof));
      names.delete("");
    };
    const change = async function (what) { kept = Object.assign({}, kept, what); shell.keep("home_levels", JSON.stringify(kept)); await readKept(); };
    Object.keys(shell.packs || {}).forEach(function (level) { const held = parsed(shell.packs[level]); if (held) packs[level] = held; });
    await readKept(); await readList();

    // ── What there is, and what may be played ──
    const newer = function () { return Object.keys(cards).filter(function (level) { return !order.includes(level); }); };
    const every = function () { return order.concat(newer()); };
    const isNewer = function (level) { return newer().includes(level); };
    const entry = function (level) { return entries[level] || {}; };
    const pack = function (level) { const held = packs[level]; return held && held.engine === INFO.engine ? held : null; };
    const ready = function (level) { return isFree(level) || !!pack(level); };
    const needs = function (one) { return one.needs === undefined ? 1 : one.needs; };
    const waits = function (level) { return !ready(level) && needs(entry(level)) > INFO.game; };
    const fresh = function (level) {                               // whether it came out within the last seven days
      const day = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(String(entry(level).since || "")), since = day ? Date.UTC(+day[1], day[2] - 1, +day[3]) / 1000 : NaN, past = now() - since;
      return past >= -86400 && past < NEW_FOR;                     // a clock that is a little behind does not hide it
    };
    const shots = function (level) { const many = entry(level).shots; return Number.isInteger(many) && many > 0 && many <= 12 ? many : 0; };
    const bought = function () { const all = every(); return new Set(names.has("all") ? all : all.filter(function (level) { return names.has(level); })); };
    const member = function () { return until > now() ? until : 0; };
    const playable = function () { const mine = bought(), all = !!member(); return every().filter(function (level) { return isFree(level) || (all || mine.has(level)) && !!pack(level); }); };
    const face = function (level) { return isNewer(level) ? { picture: cards[level].picture, name: about(cards[level], shell.language()).name } : { picture: "/static/img/levels/" + level + ".webp" }; };
    const open = function () {
      const mine = bought(), paid = member();
      const levels = every().map(function (level) {
        const out = { id: level, state: isFree(level) ? "free" : mine.has(level) ? "yours" : paid ? "member" : "locked", ready: ready(level), waits: waits(level), new: fresh(level), shots: shots(level) };
        if (isNewer(level)) { const said = about(cards[level], shell.language()); Object.assign(out, { name: said.name, line: said.line, told: said.told, picture: cards[level].picture }); }
        return out;
      });
      return Object.assign({ levels: levels, credits: kept.credits, redeemed: !!kept.owner, member: paid, ended: paid ? 0 : until }, sells(INFO, kept.shop), { membership: INFO.member, media: INFO.media, busy: Object.assign({}, busy), late: seen.late, own: false });
    };

    // ── Talking to the shop ──
    const reached = async function (asking) { try { return await asking; } catch (error) { throw new Offline(); } };
    const ask = async function (action, fields) { return answered(await reached(shell.post(INFO.shop, Object.assign({ v: "1", action: action }, fields))), action === "peek" || action === "redeem"); };
    const named = async function () {                              // what is kept, with a token and a key pair of this installation: made when the first code is redeemed
      if (!kept.owner || !own) { const make = function () { return SIGNED.b64(crypto.getRandomValues(new Uint8Array(32))); }; await change({ owner: make(), seed: make() }); }
      return { owner: kept.owner, inst: own };
    };
    const take = async function (said) {
      const what = { checked: now(), credits: Math.max(0, parseInt(said.level_credits || 0, 10) || 0), member: !!said.member };
      if (Array.isArray(said.proofs)) { what.proofs = []; for (const proof of said.proofs) if (await proven(proof)) what.proofs.push(proof); }
      if (await paidUntil(said.key) > until) what.key = said.key;
      await change(what);
    };
    const redeem = async function (text) {                         // a code from a purchase, or a supporter key itself
      text = String(text || "").trim();
      if (text.startsWith("psrpt-s1.")) {
        if (await paidUntil(text) <= now()) throw new ShopError("This key has run out or is none of the project's. Check that it was copied whole.");
        await change({ key: text }); return { levels: [], credits: 0, member: true };
      }
      const code = codeOf(text);
      if (!code) throw new ShopError("This is not a code. A code has 16 letters and digits, such as ABCD-EFGH-JKLM-NPQR.");
      const held = await ask("peek", { code: code });              // looks without taking one of the code's places: it could be for something else
      if (!((held.levels || []).length || held.level_credits || held.member)) throw new ShopError("This code holds no level of VacuumAdventure. It is for ControlTogether or CryptoPad: redeem it there.");
      await catalogue();                                           // no levels in the shop, no redeeming: a membership's days begin with it
      const who = await named(), got = await ask("redeem", Object.assign({ code: code }, who));
      await take(Object.assign({}, await ask("levels", who), { key: got.key }));      // this code together with those from before
      const answer = { levels: got.levels || [], credits: got.level_credits || 0, member: got.member === "active" };
      if (!answer.levels.length && !answer.credits && !answer.member) answer.but = got.member === "ended" ? "This membership has ended. Its levels open again as soon as it is paid." : got.member === "full" ? FULL : "This membership is not quite ready yet. Its levels come by themselves as soon as it is.";
      return answer;
    };
    const choose = async function (level) {                        // spend one of the levels to choose. It is this one from then on, for good
      if (!every().includes(level) || isFree(level)) throw new ShopError("There is no such level.");
      if (waits(level)) throw new ShopError("This level needs a newer version of this app. Update it first.");
      if (bought().has(level)) throw new ShopError("You have this level already.");
      if (!kept.credits) throw new ShopError("You have no levels left to choose.");
      await take(await ask("choose_level", { level: level, owner: kept.owner, inst: own }));
    };
    const lost = async function (address) {                        // the shop never says whether it knows the address
      const mail = String(address || "").trim(); if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(mail)) throw new ShopError("This is not an e-mail address.");
      await ask("lost", { email: mail });
    };
    const release = async function () {                            // this device gives its place on every code back, and its levels go with it
      if (kept.owner) await ask("release", { owner: kept.owner });
      const shop = kept.shop, looked = kept.looked; kept = {}; await change(Object.assign({}, FRESH, { shop: shop, looked: looked }));
      Object.assign(seen, { late: 0, tried: new Set(), failed: {} }); Object.keys(packs).forEach(function (level) { delete packs[level]; }); await shell.drop();
    };
    const lookAfter = async function () {                          // once a day: what this installation has, and a membership's next key
      if (!kept.owner) { await change({ checked: now() }); return; }      // only a supporter key was entered: it says itself how long it runs
      const said = await ask("levels", { owner: kept.owner, inst: own });
      if (said.member && until - now() < RENEW_WITHIN) try { said.key = (await ask("renew", { owner: kept.owner })).key; } catch (error) { if (!(error instanceof ShopError)) throw error; }      // the old key simply runs out
      await take(said);
    };

    // ── The packs ──
    const catalogue = async function () {                          // the signed list for this version of the game. What it says about the shop is kept
      const said = answered(await reached(shell.ask(INFO.shop, { v: "1", levels: String(INFO.engine) }))).levels;
      if (!said || !Object.keys(said).length) throw new ShopError(LATER);
      const listed = await checked(said);
      if (!listed) throw new ShopError("The shop's list of levels is not signed by the project. Nothing was downloaded.");
      if (listed.engine !== INFO.engine) throw new ShopError("The shop's list of levels is for another version of TikNova.");
      const text = JSON.stringify({ list: said.list, sig: said.sig });
      if (text !== list) { list = text; shell.keep("levels_list", text); await readList(); }
      seen.looked = true; await change({ shop: plain(listed.shop) ? listed.shop : {}, looked: now() });
      const all = {}; listed.levels.forEach(function (one) { all[one.id] = one; }); return all;
    };
    const download = async function (level, one) {
      const who = bought().has(level) ? { owner: kept.owner } : { key: kept.key }, response = await reached(shell.pull(INFO.shop, Object.assign({ v: "1", action: "level", id: level, engine: String(INFO.engine) }, who), Math.min(MOST_PACK, one.size)));
      if (response.status !== 200 || String(response.type).includes("json")) { answered(response); throw new ShopError(NO_ANSWER); }
      if (response.size !== one.size || response.sha256 !== one.sha256) throw new ShopError("A level did not arrive whole. Try again.");
      const inside = await shell.names();
      if (inside.length > MOST_FILES || !inside.every(function (file) { return FILE.test(file[0]); }) || inside.reduce(function (sum, file) { return sum + file[1]; }, 0) > 3 * MOST_PACK) throw new ShopError("A level holds something that does not belong there. It was not unpacked.");
      const held = { engine: INFO.engine, sha256: one.sha256, files: inside.map(function (file) { return file[0]; }) };
      if (await shell.unpack(level, JSON.stringify(held))) seen.replaced += 1;      // a window that has the old one loads itself anew (HOME.unlock)
      packs[level] = held;
    };
    const wanted = function () { const mine = bought(), all = !!member(); return every().filter(function (level) { return !isFree(level) && (all || mine.has(level)); }); };
    const unheard = function () { const all = every(); return Array.from(names).some(function (level) { return level !== "all" && !all.includes(level); }); };      // bought, and newer than the list that was kept
    const missing = function () { return wanted().filter(function (level) { return !pack(level); }); };
    const untried = function () { return missing().some(function (level) { return !seen.tried.has(level); }); };
    const fetchMissing = async function () {
      try {
        if (!wanted().length && !unheard()) return 0;
        const listed = await catalogue(), want = wanted(), fits = new Set(want.filter(function (level) { return listed[level] && needs(listed[level]) <= INFO.game; })), failed = seen.failed; let wrong = null;
        seen.late = want.filter(function (level) { return listed[level] && !fits.has(level) && !pack(level); }).length; seen.tried = new Set(missing().filter(function (level) { return !fits.has(level); }));
        const todo = want.filter(function (level) { return fits.has(level) && (pack(level) || {}).sha256 !== listed[level].sha256; }).sort(function (a, b) { return (failed[a] || 0) - (failed[b] || 0); });      // what failed before comes last
        for (let n = 0; n < todo.length; n++) {
          const level = todo[n]; Object.assign(busy, { level: level, done: n, of: todo.length, error: "" }); shell.tell();
          try { await download(level, listed[level]); delete failed[level]; } catch (error) {      // whatever it is, it is this level's
            failed[level] = (failed[level] || 0) + 1; wrong = wrong || (error instanceof ShopError ? error : new ShopError(UNPACKED));
            if (error instanceof Offline) break;
          }
        }
        Object.keys(failed).forEach(function (level) { if (failed[level] >= TRIES) seen.tried.add(level); });      // after some half hours the daily look is enough
        if (wrong) throw wrong;
        return todo.length;
      } catch (error) { busy.error = error instanceof ShopError ? error.message : UNPACKED; throw error; } finally { Object.assign(busy, { level: "", done: 0, of: 0 }); shell.tell(); }
    };
    let last = Promise.resolve(), looking = last;                                  // one after the other: what was chosen during a download comes with the next one
    const fetchAll = function () { const next = last.then(fetchMissing); last = next.catch(function () { /* busy.error says it */ }); return next; };
    const fetchSoon = function () { busy.error = ""; fetchAll().catch(function () { /* as above */ }); };
    const due = function (since, each) { const past = now() - since; return !(past >= 0 && past < each); };      // a time that has not come yet is from a clock that was wrong
    const lookSoon = function () {
      if (seen.looked && !due(kept.looked, LOOK_EVERY) && list || !INFO.packKey || every().every(isFree)) return;
      looking = catalogue().then(function () { shell.tell(); if (untried()) fetchSoon(); }).catch(function () { /* what the game knows itself is shown then */ });
    };

    const levels = {
      known: function () { const all = every(), faces = {}, texts = {}; all.forEach(function (level) { faces[level] = face(level); if (isNewer(level)) texts[level] = { card: about(cards[level], shell.language()) }; }); return { shop: open(), known: all, open: playable(), faces: faces, about: texts }; },
      scripts: function (level) { const files = pack(level) ? pack(level).files : [], of = function (kind) { return files.filter(function (name) { return name.startsWith(kind + "/"); }); }; return playable().includes(level) ? { scripts: of("js"), sounds: of("sounds"), replaced: seen.replaced } : null; },
      offer: function (what) { const it = sells(INFO, kept.shop).offers.find(function (offer) { return offer.id === what; }); return what === "member" ? INFO.member : it ? it.url : ""; },
      act: async function (action, data) {
        let got = {}; data = data || {};
        try {
          if (action === "redeem") { got = await redeem(data.code); fetchSoon(); }
          else if (action === "choose") { await choose(data.level); fetchSoon(); }
          else if (action === "lost") await lost(data.email);
          else if (action === "refresh") { await lookAfter(); fetchSoon(); }
          else if (action === "release") await release();
          else if (action === "look") lookSoon();
          else return { success: false, error: "Unknown action." };
        } catch (error) { if (!(error instanceof ShopError)) throw error; return { success: false, error: error.message }; }
        shell.tell(); return { success: true, got: got };
      },
      /** Once a day it looks for everything, and at once for levels that are missing, as after an update of the game that brought new ones. Whether the shop was asked. */
      keepUp: async function () {
        const all = due(kept.checked, CHECK_EVERY); if (!(kept.owner || member()) || !(all || untried())) return false;
        try { if (all) await lookAfter(); await fetchAll(); } catch (error) { if (!(error instanceof ShopError)) throw error; }
        shell.tell(); return true;
      },
      /** When what was asked of the shop has come, and everything it led to, or has failed. */
      rest: async function () { await looking; await last; },
    };
    return levels;
  };
})();
