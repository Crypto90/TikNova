/* The levels of VacuumAdventure that are sold, on a device without Python: what tiknova/levels.py does on a computer, sentence for sentence.

   The same codes, the same membership, the same signed packs and the same list from the same shop. Everything is checked here, with the public
   halves of the project's keys, so what is there can be played without a connection. The shop is asked when somebody looks at the levels or
   redeems a code, and once a day if something was bought; before that nobody is spoken to. After the list the game's website is asked for the
   names of new levels, if the list says that there are newer ones than those kept here. A level is there because the list names it or because
   its pack is here, never because of its card.

     const levels = await LEVELS.open(INFO, shell);
     levels.known()                  { shop, known, open, faces, about }: what the page is told (_open_levels in tiknova/alone.py)
     levels.act(action, data)        redeem { code }, choose { level }, lost { email }, refresh, release, look: { success, error, got }
     levels.scripts(level)           a promise of what a level that is open brings along, and for one that is newer than the game its card, or null
     levels.offer(what)              the address on Ko-fi that belongs to an offer ("one", "all"…) or "member", or ""
     levels.keepUp()                 now and then: once a day it looks after what was bought
     levels.rest(website)            when what was asked of the shop has come; with true, also what was asked of the website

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
     file(level, name)               a promise of the text of a file of a level that was unpacked, or of "" if it is not there
     tell()                          something is different now

   Whoever changes something in one of the two changes the other: tests/test_phone.py does the same with both, against the same made-up shop.
   Where a phone does it in its own way: it keeps the words of two languages and not of all, it reads the card in a pack when the level is played, or
   when it has no other words in the player's language, a picture that a card brings along is told once and not twice (known().faces then has none), and
   how much space is left it only notices when there is none. */
(function () {
  "use strict";
  const LEVELS = window.LEVELS = {};
  const FRESH = { owner: "", seed: "", proofs: [], credits: 0, member: false, key: "", checked: 0, shop: {}, looked: 0 };
  const MOST_PACK = 80 * 1024 * 1024, MOST_FILES = 1000, NEW_FOR = 7 * 86400, LOOK_EVERY = 3600, CHECK_EVERY = 24 * 3600, RENEW_WITHIN = 10 * 86400, TRIES = 4, REFUSED = 3, TOLD = 50, LANGUAGES = 2;      // REFUSED: so many levels the shop may refuse in one download before it is left alone; TOLD: how often the page is told about one download, however many levels it has; LANGUAGES: so many keep their words here
  const CODE = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const PROOF = /^\{"v":1,"inst":"([A-Za-z0-9_-]{43})","item":"level:([a-z0-9-]{1,40})","iat":(\d{1,12}),"exp":(\d{1,12})\}$/, KEY = /^\{"v":1,"id":"([0-9a-f]{16})","exp":([1-9]\d{0,11})\}$/;
  const FILE = /^(?!.*\.\.)(?:js\/home_[a-z0-9_]+(?:\.kit)?\.js|sounds\/home-[a-z0-9-]+\.mp3|(?:look|things|light)\/[\w.-]+(?:\/[\w.-]+)?)$/;
  const LATER = "The shop does not have this yet. Try again later.", NO_ANSWER = "The shop gave no answer. Try again later.", FULL = "This code is in use in six places already: every app on every computer counts. Remove one of them first.";
  const UNPACKED = "The levels could not be unpacked. Is there enough space on this computer?", NO_KEY = "This key has run out or is none of the project's. Check that it was copied whole.";
  class ShopError extends Error { }                                // something the player can be told in plain words
  class Enough extends ShopError { }                               // the shop gives nothing more today
  class Denied extends ShopError { }                              // the shop says that this device does not have what it asks for, or not any more
  class Full extends ShopError { constructor() { super(UNPACKED); } }      // there is no space for this level, and so for none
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
  /** {level: [name, line, told]} out of the words file of a language, whose signature was checked before. A row that is not what it has to be is left out. */
  const readWords = function (said, language) {
    const rows = said.words === language && plain(said.levels) ? said.levels : {};
    return Object.fromEntries(Object.entries(rows).filter(function (one) { return CARD_ID.test(one[0]) && Array.isArray(one[1]) && one[1].length === 3 && one[1].every(function (text) { return isText(text); }); }));
  };
  /** Only [name, line, told] out of a card, or null. */
  const saidIn = function (said, language) {
    const words = plain(said) && plain(said.words) && Object.hasOwn(said.words, language) ? said.words[language] : plain(said) && said.texts;
    return Array.isArray(words) && words.length >= 3 && words.slice(0, 3).every(function (text) { return isText(text); }) ? words.slice(0, 3) : null;
  };
  const says = function (it, language) { return (Object.hasOwn(it.words, language) ? it.words[language] : it.texts).slice(0, 3); };
  const about = function (it, language) {
    const texts = Object.hasOwn(it.words, language) ? it.words[language] : it.texts, say = function (n) { return n === null ? null : texts[n]; }, gifts = {};
    Object.entries(it.gifts).forEach(function (one) { gifts[one[0]] = [say(one[1][0]), one[1][1], say(one[1][2]), say(one[1][3])]; });
    return { name: texts[0], line: texts[1], told: texts[2], drawings: it.drawings, gifts: gifts };
  };

  // ── What there is to buy (shop() in tiknova/levels_info.py) ──
  const isPrice = function (text) { return typeof text === "string" && text.length > 0 && text.length <= 14 && /\d/.test(text); };
  const isOffer = function (offer) { return plain(offer) && /^[a-z0-9-]{1,20}$/.test(String(offer.id)) && Number.isInteger(offer.levels) && offer.levels >= 0 && offer.levels <= 1000 && isPrice(offer.price) && typeof offer.kofi === "string" && /^[A-Za-z0-9]{4,24}$/.test(offer.kofi); };
  /** A launch price says how long it is there and what comes after it. After that day it costs what comes after it. */
  const launch = function (offer) {
    const now = new Date(), day = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    const until = offer.until, real = typeof until === "string" && /^\d{4}-\d\d-\d\d$/.test(until) && new Date(until + "T12:00").getDate() === Number(until.slice(8));      // 30 February would roll on into March
    return !real || !isPrice(offer.then) ? {} : day <= until ? { until: until, then: offer.then } : { price: offer.then };
  };
  const APP = /^https:\/\/(?:(?:www\.)?vacuumadventure\.(?:com|de|net|app)|github\.com\/Crypto90\/VacuumAdventure)(?:\/[\w./#-]*)?$/;
  const sells = function (INFO, said) {
    const listed = plain(said) && Array.isArray(said.offers) ? said.offers.filter(isOffer) : [];
    return {
      offers: (listed.length ? listed : INFO.offers).map(function (offer) { return { id: offer.id, levels: offer.levels, price: offer.price, kofi: offer.kofi, ...launch(offer), url: offer.kofi ? "https://ko-fi.com/s/" + offer.kofi : INFO.kofi + "/shop" }; }),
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
    if (response.status !== 200 || !said.ok) throw new (said.code === "rate_limited" ? Enough : response.status === 403 ? Denied : ShopError)(refused(said, response.status, ofCode));
    return said;
  };
  /** A code as it is written ("ABCD-EFGH-JKLM-NPQR"), or "" if this is none. */
  const codeOf = LEVELS.codeOf = function (text) { const letters = String(text || "").replace(/[\s-]/g, "").toUpperCase(); return letters.length === 16 && Array.from(letters).every(function (letter) { return CODE.includes(letter); }) ? letters.match(/.{4}/g).join("-") : ""; };

  LEVELS.open = async function (INFO, shell) {
    const now = shell.clock, order = INFO.decks, isFree = function (level) { return INFO.free.includes(level); };
    const busy = { level: "", done: 0, of: 0, error: "" }, seen = { late: 0, tried: new Set(), failed: {}, replaced: 0, looked: false, asked: {}, listed: {}, wished: [], done: new Set(), released: 0 }, packs = {}, read = {};      // asked: when the website was asked for the words of a language and did not have those the list names; listed: what the shop's list said last about each level; wished: the levels somebody has asked for by hand, the last one first; done: those that had their turn in the download that runs; released: how often everything was given back; read: the cards out of the packs, of the levels that were played since the start
    let kept = Object.assign({}, FRESH, parsed(shell.read("home_levels") || "")), list = shell.read("levels_list") || "";

    // ── What the project has signed: looked at whenever something of it changes ──
    let own = "", names = new Set(), until = 0, entries = {}, cards = {}, marks = {}, later = new Set(), spoken = [];      // marks: what the list says about the words of each language; later: the levels that came after this game; spoken: the words that are kept, those of the language that was needed last first
    const proven = async function (proof, mine) { const match = PROOF.exec(await signed("psrpt-o1.", proof, INFO.proofKey)); return match && match[1] === mine ? match[2] : ""; };      // its end does not matter: what was bought stays
    const paidUntil = async function (key) { const match = KEY.exec(typeof key === "string" ? await signed("psrpt-s1.", key.trim(), INFO.supporterKey) : ""); return match ? Number(match[2]) : 0; };
    const checked = async function (said) { const text = String(said && said.list || ""); return await SIGNED.verify(SIGNED.unb64(INFO.packKey), words(text), SIGNED.unb64(said && said.sig)) ? parsed(text) : null; };
    // Both are worked out aside and then taken at once: whoever asks meanwhile, a page or a download that runs, still sees what was there before.
    const readList = async function () {
      const it = list, said = it ? await checked(parsed(it)) : null, listed = said && said.engine === INFO.engine ? said : { levels: [] }, all = {}, cardsOf = {};
      listed.levels.forEach(function (entry) { if (CARD_ID.test(entry.id)) all[entry.id] = entry; });
      for (const level of Object.keys(all)) { const one = await card(all[level].card); if (one) cardsOf[level] = one; }
      if (it !== list) { await readList(); return; }                // another one has come
      entries = all; cards = cardsOf; marks = plain(listed.words) ? listed.words : {};
    };
    /** A words file as the website has it: { language, mark, number, levels, list, sig }, or null if any part of it is not as it has to be. */
    const wordsIn = async function (file, language) {
      const said = plain(file) ? await checked(file) : null;
      return plain(said) && said.words === language && plain(said.levels) ? { language: language, mark: file.sig.slice(0, 16), number: Number.isInteger(said.n) ? said.n : 0, levels: readWords(said, language), list: file.list, sig: file.sig } : null;
    };
    const wordsOf = function (language) { return spoken.find(function (one) { return one.language === language; }) || { mark: "", number: -1, levels: {} }; };
    const speak = function (one) {                                 // it comes first, and whoever is too many goes
      spoken = [one].concat(spoken.filter(function (other) { return other.language !== one.language; })).slice(0, LANGUAGES);
      shell.keep("levels_words", JSON.stringify(spoken.map(function (it) { return { language: it.language, list: it.list, sig: it.sig }; })));
    };
    const readSpoken = async function () {                         // what is damaged anywhere counts as none, so it comes again
      const held = parsed(shell.read("levels_words") || "");
      for (const one of Array.isArray(held) ? held : []) { const file = plain(one) && await wordsIn(one, one.language); if (file) spoken.push(file); }
      const now_ = spoken.findIndex(function (one) { return one.language === shell.language(); }); if (now_ > 0) speak(spoken[now_]);
    };
    const readKept = async function () {
      const it = kept, mine = SIGNED.b64(await SIGNED.half(SIGNED.unb64(it.seed)) || new Uint8Array()), runs = await paidUntil(it.key), all = new Set();
      for (const proof of it.proofs) all.add(await proven(proof, mine));
      all.delete(""); if (it !== kept) { await readKept(); return; }
      own = mine; until = runs; names = all;
    };
    const change = async function (what) { kept = Object.assign({}, kept, what); shell.keep("home_levels", JSON.stringify(kept)); await readKept(); };
    Object.keys(shell.packs || {}).forEach(function (level) { const held = parsed(shell.packs[level]); if (held) packs[level] = held; });
    await readKept(); await readList(); await readSpoken();

    // ── What there is, and what may be played ──
    const entry = function (level) { return entries[level] || {}; };
    const pack = function (level) { const held = packs[level]; return held && held.engine === INFO.engine ? held : null; };
    const filesOf = function (level) { return (pack(level) || {}).files || []; };
    /** Which levels came after this game: those the list names, and those that are unpacked here. Asked for all the time, so it is worked out when one of the two changes. */
    const sortOut = function () {
      const named = Object.keys(entries).filter(function (level) { return cards[level] || entries[level].name; }), here = Object.keys(packs).filter(function (level) { return CARD_ID.test(level) && pack(level); });
      later = new Set(named.concat(here).filter(function (level) { return !order.includes(level); }));
    };
    sortOut();
    const every = function () { return order.concat(Array.from(later)); };
    const isNewer = function (level) { return later.has(level); };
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
    /** The card that came with the pack of a level, or null. */
    const packed = async function (level) {
      const held = pack(level); if (!held || !filesOf(level).includes("look/card.json")) return null;
      if (!read[level] || read[level].of !== held.sha256) { const one = await card(parsed(await shell.file(level, "look/card.json").catch(function () { return ""; }))); if (!one) return null; read[level] = { of: held.sha256, card: one }; }
      return read[level].card;
    };
    /** What the card in its pack says in this language, if it was read since the start: when the level was played, or by leaf(). */
    const inPack = function (level, held, language) {
      const whole = read[level], short = leaves.language === language && leaves.levels[level];
      return whole && whole.of === held.sha256 ? says(whole.card, language) : short && short.of === held.sha256 ? short.said : null;
    };
    /** { name, line, told, picture } of a level that is newer than the game, each from the first place that has it: the card in the list, the words of the language, the
        card in its pack if it was read, the English words, the English name alone; the picture from the list, the pack or the website. */
    const shown = function (level) {
      const language = shell.language(), held = pack(level);
      const said = cards[level] ? says(cards[level], language) : wordsOf(language).levels[level] || held && inPack(level, held, language) || wordsOf("en").levels[level] || [entry(level).name || held && held.name || level[0].toUpperCase() + level.slice(1), "", ""];
      return { name: said[0], line: said[1], told: said[2], picture: cards[level] ? cards[level].picture : filesOf(level).includes("look/card.webp") ? "/levels/home/" + level + "/look/card.webp?" + held.sha256.slice(0, 10) : INFO.media + "levels/" + level + ".webp" };
    };
    /** For the page of the game, which has the words of the levels it was made with. Without a card the gifts are called as in the living room. */
    const told = function (level, it) { const said = shown(level); return Object.assign({ gifts: {}, drawings: {} }, it ? about(it, shell.language()) : {}, { name: said.name, line: said.line, told: said.told }); };
    const face = function (level) { if (!isNewer(level)) return { picture: "/static/img/levels/" + level + ".webp" }; const said = shown(level); return { picture: said.picture, name: said.name }; };
    const open = function () {
      const mine = bought(), paid = member();
      const levels = every().map(function (level) {
        const out = { id: level, state: isFree(level) ? "free" : mine.has(level) ? "yours" : paid ? "member" : "locked", ready: ready(level), waits: waits(level), new: fresh(level), shots: shots(level) };
        return isNewer(level) ? Object.assign(out, shown(level)) : out;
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
      if (Array.isArray(said.proofs)) { what.proofs = []; for (const proof of said.proofs) if (await proven(proof, own)) what.proofs.push(proof); }
      if (await paidUntil(said.key) > until) what.key = said.key;
      await change(what);
    };
    const redeem = async function (text) {                         // a code from a purchase, or a supporter key itself
      text = String(text || "").trim();
      if (text.startsWith("psrpt-s1.")) {
        if (await paidUntil(text) <= now()) throw new ShopError(NO_KEY);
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
      Object.assign(seen, { late: 0, tried: new Set(), failed: {}, wished: [], released: seen.released + 1 }); Object.keys(packs).forEach(function (level) { delete packs[level]; }); sortOut(); await shell.drop();
    };
    const lookAfter = async function () {                          // once a day: what this installation has, and a membership's next key
      if (!kept.owner) { await change({ checked: now() }); return; }      // only a supporter key was entered: it says itself how long it runs
      const said = await ask("levels", { owner: kept.owner, inst: own });
      if (said.member && until - now() < RENEW_WITHIN) try { said.key = (await ask("renew", { owner: kept.owner })).key; } catch (error) { if (!(error instanceof ShopError)) throw error; }      // the old key simply runs out
      await take(said);
    };

    // ── The words of the new levels: name, line and description, one file for each language on the game's website ──
    /** The language whose words the list names and that are not here so, or "": that of the page, or English where the list has none for it. If they were asked for in vain, not for the next hour. */
    const stale = function () {
      const language = Object.hasOwn(marks, shell.language()) ? shell.language() : "en", asked = seen.asked[language];
      return Object.hasOwn(marks, language) && marks[language] !== wordsOf(language).mark && (asked === undefined || due(asked, LOOK_EVERY)) ? language : "";
    };
    /** Get them. Whether something new was kept: the old ones stay until whole new ones are here, and older ones than those are not taken. */
    const fetchWords = async function (language) {
      let response = null, fresh_ = false; seen.asked[language] = now();
      try { response = await shell.ask(INFO.media + "words/" + language + ".json", {}); } catch (error) { /* nobody can be reached: the levels are called what they were called before */ }
      const came = response && response.status === 200 ? await wordsIn(parsed(response.text), language) : null, held = wordsOf(language);
      if (came && came.mark !== held.mark && came.number >= held.number) { speak(came); fresh_ = true; }
      if (wordsOf(language).mark === marks[language]) delete seen.asked[language];      // these are the ones: the next ones may come at any time
      return fresh_;
    };
    /** The levels that are unpacked here, of which the words that are kept do not tell anything in the player's language: after a change of the language without a connection,
        or if the website does not have them. Their packs do, so their cards are read, one after the other and each once. Only the three sentences stay: a card also holds its
        picture and all other languages. */
    let leafing = null, leaves = { language: "", levels: {} };
    const leaf = function () {
      const language = shell.language(), there = wordsOf(language).levels; if (leafing) return;
      if (leaves.language !== language) leaves = { language: language, levels: {} };
      const it = leaves, todo = Array.from(later).filter(function (level) { const held = pack(level); return held && !cards[level] && !there[level] && filesOf(level).includes("look/card.json") && (it.levels[level] || {}).of !== held.sha256; });
      if (!todo.length) return;
      leafing = (async function () {
        for (const level of todo) { const held = pack(level); if (held) it.levels[level] = { of: held.sha256, said: saidIn(parsed(await shell.file(level, "look/card.json").catch(function () { return ""; })), language) }; }
      })().finally(function () { leafing = null; shell.tell(); });
    };
    let reading = null;
    /** If there are newer ones. One question at a time, and never in the queue of the shop: nothing that was bought waits for the website, however long that takes. */
    const wordsSoon = function () {
      const language = reading ? "" : stale(); if (!language) { if (!reading) leaf(); return; }
      reading = fetchWords(language).then(function (fresh_) { if (fresh_) shell.tell(); }).catch(function () { /* the next time */ }).finally(function () { reading = null; leaf(); });
    };

    // ── The packs ──
    const catalogue = async function () {                          // the signed list for this version of the game. What it says about the shop is kept
      const said = answered(await reached(shell.ask(INFO.shop, { v: "1", levels: String(INFO.engine) }))).levels;
      if (!said || !Object.keys(said).length) throw new ShopError(LATER);
      const listed = await checked(said);
      if (!listed) throw new ShopError("The shop's list of levels is not signed by the project. Nothing was downloaded.");
      if (listed.engine !== INFO.engine) throw new ShopError("The shop's list of levels is for another version of TikNova.");
      const text = JSON.stringify({ list: said.list, sig: said.sig });
      if (text !== list) { list = text; shell.keep("levels_list", text); await readList(); sortOut(); }
      seen.looked = true; await change({ shop: plain(listed.shop) ? listed.shop : {}, looked: now() });
      const all = {}; listed.levels.forEach(function (one) { all[one.id] = one; }); seen.listed = all; return all;
    };
    const download = async function (level, one) {
      const who = bought().has(level) ? { owner: kept.owner } : { key: kept.key };
      const response = await shell.pull(INFO.shop, Object.assign({ v: "1", action: "level", id: level, engine: String(INFO.engine) }, who), Math.min(MOST_PACK, one.size)).catch(function (error) { throw /ENOSPC|space left/i.test(String(error && error.message)) ? new Full() : new Offline(); });      // the words of the system for a device that is full
      if (response.status !== 200 || String(response.type).includes("json")) { answered(response); throw new ShopError(NO_ANSWER); }
      if (response.size !== one.size || response.sha256 !== one.sha256) throw new ShopError("A level did not arrive whole. Try again.");
      const inside = await shell.names();
      if (inside.length > MOST_FILES || !inside.every(function (file) { return FILE.test(file[0]); }) || inside.reduce(function (sum, file) { return sum + file[1]; }, 0) > 3 * MOST_PACK) throw new ShopError("A level holds something that does not belong there. It was not unpacked.");
      const held = { engine: INFO.engine, sha256: one.sha256, files: inside.map(function (file) { return file[0]; }), name: one.name || "" };
      if (!wanted().includes(level)) return;                         // given back, or the membership has ended, while it was on its way: it has no place here
      const times = seen.released, before = await shell.unpack(level, JSON.stringify(held)).catch(function () { throw new Full(); });
      if (seen.released !== times) { await shell.drop(); return; }
      if (before) seen.replaced += 1;                              // a window that has the old one loads itself anew (HOME.unlock)
      packs[level] = held; sortOut();
    };
    const wanted = function () { const mine = bought(), all = !!member(); return every().filter(function (level) { return !isFree(level) && (all || mine.has(level)); }); };
    const unheard = function () { const all = every(); return Array.from(names).some(function (level) { return level !== "all" && !all.includes(level); }); };      // bought, and newer than the list that was kept
    const missing = function () { return wanted().filter(function (level) { return !pack(level); }); };
    const untried = function () { return missing().some(function (level) { return !seen.tried.has(level); }); };
    /** Somebody has just asked for these levels: they come before everything else that is still to be loaded, also if a download is running, and also if they failed in it. */
    const wish = function (levels) {
      const all = every(), wished = levels.filter(function (level) { return all.includes(level); });
      seen.wished = wished.concat(seen.wished.filter(function (level) { return !wished.includes(level); }));
      wished.forEach(function (level) { delete seen.failed[level]; seen.done.delete(level); });
    };
    const fits = function (level, listed) { return !!listed[level] && needs(listed[level]) <= INFO.game; };      // whether the shop has a pack of it for this version of the game
    /** The levels that are to be loaded now, besides those that had their turn. First what somebody has asked for by hand, then what was bought by its name, then the
        newest ones: the shop gives only so many a day. What failed before comes last, whatever it is. */
    const toLoad = function (listed) {
      const failed = seen.failed, place = new Map(seen.wished.map(function (level, n) { return [level, n]; })), at = function (level) { return place.has(level) ? place.get(level) : place.size; }, since = function (level) { return String(listed[level].since || ""); };
      return wanted().filter(function (level) { return !seen.done.has(level) && fits(level, listed) && (pack(level) || {}).sha256 !== listed[level].sha256; }).sort(function (a, b) {
        return (failed[a] || 0) - (failed[b] || 0) || at(a) - at(b) || names.has(b) - names.has(a) || (since(a) < since(b) ? 1 : since(a) > since(b) ? -1 : 0);
      });
    };
    /** Get every level this device may play and does not have, or has in an older version. What is next is worked out anew after every level, because this can take hours: what
        was bought meanwhile comes at once, and what was given back or has run out is not asked for any more. */
    const fetchMissing = async function () {
      try {
        if (!wanted().length && !unheard()) return 0;
        let listed = await catalogue(), wrong = null, left = [], refused = 0, todo; const want = wanted(), done = seen.done = new Set();
        wordsSoon();
        seen.late = want.filter(function (level) { return listed[level] && !fits(level, listed) && !pack(level); }).length; seen.tried = new Set(missing().filter(function (level) { return !fits(level, listed); }));
        while ((todo = toLoad(listed)).length) {
          const level = todo[0], n = done.size, of = n + todo.length; done.add(level);
          Object.assign(busy, { level: level, done: n, of: of, error: "" }); if (n % Math.max(1, Math.ceil(of / TOLD)) === 0) shell.tell();
          try { await download(level, listed[level]); delete seen.failed[level]; seen.wished = seen.wished.filter(function (one) { return one !== level; }); } catch (error) {
            if (error instanceof Enough || error instanceof Full) { left = missing(); wrong = wrong || error; break; }      // this is not the level's fault: the rest waits for the daily look
            const denied = error instanceof Denied; if (denied) refused += 1;
            if (denied && refused === 1) { await lookAfter(); done.delete(level); continue; }      // what this device has is not what it had: from here on it is as the shop says
            seen.failed[level] = (seen.failed[level] || 0) + 1; wrong = wrong || (denied ? new ShopError(kept.owner ? LATER : NO_KEY) : error instanceof ShopError ? error : new ShopError(UNPACKED));      // whatever else it is, it is this level's
            if (error instanceof Offline) break;
            if (refused > REFUSED) { left = missing(); break; }      // one level could be the shop's mistake, but it gives none of them
          }
          listed = seen.listed;                                      // whoever has bought something meanwhile has brought the newest list along
        }
        left.concat(Object.keys(seen.failed).filter(function (level) { return seen.failed[level] >= TRIES; })).forEach(function (level) { seen.tried.add(level); });      // after some half hours the daily look is enough
        if (wrong) throw wrong;
        return done.size;
      } catch (error) {
        if (error instanceof Enough) missing().forEach(function (level) { seen.tried.add(level); });      // also when it refused the list itself
        busy.error = error instanceof ShopError ? error.message : UNPACKED; throw error;
      } finally { Object.assign(busy, { level: "", done: 0, of: 0 }); if (!reading) leaf(); shell.tell(); }
    };
    let last = Promise.resolve(), looking = last;                                  // one after the other: what was chosen during a download comes with the next one
    const fetchAll = function () { const next = last.then(fetchMissing); last = next.catch(function () { /* busy.error says it */ }); return next; };
    const fetchSoon = function () { busy.error = ""; fetchAll().catch(function () { /* as above */ }); };
    const due = function (since, each) { const past = now() - since; return !(past >= 0 && past < each); };      // a time that has not come yet is from a clock that was wrong
    const lookSoon = function () {
      if (!INFO.packKey || every().every(isFree)) return;
      if (seen.looked && !due(kept.looked, LOOK_EVERY) && list) { wordsSoon(); return; }      // these also if only the language is another one
      looking = catalogue().then(function () { shell.tell(); if (untried()) fetchSoon(); }).catch(function () { /* what the game knows itself is shown then */ })
        .then(wordsSoon);                                          // also without the shop: the list that was kept says which ones they are, and the website is another place
    };

    const levels = {
      known: function () { const all = every(), faces = {}, texts = {}; all.forEach(function (level) { faces[level] = face(level); if (isNewer(level) && cards[level]) { delete faces[level].picture; texts[level] = { card: told(level, cards[level]) }; } }); return { shop: open(), known: all, open: playable(), faces: faces, about: texts }; },
      scripts: async function (level) {
        if (!playable().includes(level)) return null;
        const of = function (kind) { return filesOf(level).filter(function (name) { return name.startsWith(kind + "/"); }); }, out = { scripts: of("js"), sounds: of("sounds"), replaced: seen.replaced };
        return isNewer(level) ? Object.assign(out, { card: told(level, cards[level] || await packed(level)) }) : out;
      },
      offer: function (what) { const it = sells(INFO, kept.shop).offers.find(function (offer) { return offer.id === what; }); return what === "member" ? INFO.member : it ? it.url : ""; },
      act: async function (action, data) {
        let got = {}; data = data || {};
        try {
          if (action === "redeem") { got = await redeem(data.code); wish(got.levels); fetchSoon(); }
          else if (action === "choose") { await choose(data.level); wish([data.level]); fetchSoon(); }
          else if (action === "lost") await lost(data.email);
          else if (action === "refresh") { wish([data.level]); await lookAfter(); fetchSoon(); }      // with a level: this one is wanted now
          else if (action === "release") await release();
          else if (action === "look") lookSoon();
          else return { success: false, error: "Unknown action." };
        } catch (error) { if (!(error instanceof ShopError)) throw error; return { success: false, error: error.message }; }
        shell.tell(); return { success: true, got: got };
      },
      /** Once a day it looks for everything, and at once for levels that are missing, as after an update of the game that brought new ones. Whether the shop was asked.
          Another language is no reason to ask the shop, only the website. */
      keepUp: async function () {
        if (kept.owner || member()) wordsSoon();
        const all = due(kept.checked, CHECK_EVERY); if (!(kept.owner || member()) || !(all || untried())) return false;
        try { if (all) await lookAfter(); await fetchAll(); } catch (error) { if (!(error instanceof ShopError)) throw error; }
        shell.tell(); return true;
      },
      /** When what was asked of the shop has come, and everything it led to, or has failed. */
      rest: async function (website) { await looking; await last; if (website) await reading; await leafing; },
    };
    leaf();
    return levels;
  };
})();
