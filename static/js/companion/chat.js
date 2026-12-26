/* The Companion, area Chat: read it, look for something in it, and touch a message to answer it, to have it translated or read aloud, to take
   it off the stream or to ignore its viewer. Without a touched message the answer goes to everyone, spoken or written by the bot. Everything
   happens on the computer: it corrects, translates and speaks (tiknova/translate.py, tiknova/tts.py), and the switches under the field are
   its settings, the same as in the dashboard. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const MOST = 200, READING = 1000, FIRST = 80, PAGE = 60;      // messages in the list, while somebody reads further up in it, at the start, and in one more step back
  const BOT = "TikNova";

  /** A small switch among others in a row; a tick says that it is on. */
  CP.flip = function (label, on, change) {
    const node = el("button", "flip");
    node.type = "button";
    node.setAttribute("role", "switch");
    node.append(CP.box("mark", CP.sign("check", 14)), el("span", "label", label));
    node.set = function (next) { node.on = next; node.setAttribute("aria-checked", String(next)); };
    node.set(on);
    if (change) node.addEventListener("click", function () { node.set(!node.on); change(node.on); });
    return node;
  };

  // ── Ignored viewers ──────────────────────────────────────────────────────
  // The list is the computer's (tiknova/moderation.py). The areas Chat and Live offer to ignore somebody, and to take it back in the same place.
  const watchers = [], lower = function (name) { return String(name || "").toLowerCase(); };
  const ignored = CP.ignored = { viewers: null };
  ignored.has = function (username) { return (ignored.viewers || []).some(function (one) { return lower(one.username) === lower(username); }); };
  /** run(first) is called whenever somebody is on the list or not any more, and once when it is known for the first time. */
  ignored.watch = function (run) { watchers.push(run); };
  let asks = 0, taken = 0, done = 0;
  async function take(answer) {
    const mine = ++asks, data = await answer, before = ignored.viewers;
    if (data.success === false || mine < taken) return data;      // or a list from before the last change, that took longer
    taken = mine;
    ignored.viewers = data.viewers || [];
    if (JSON.stringify(ignored.viewers) !== JSON.stringify(before)) watchers.forEach(function (run) { run(!before); });
    return data;
  }
  ignored.load = function () { return take(CP.get("/api/ignored")); };
  /** The button that fits this viewer now: ignore, which asks a second time, or take it back. */
  ignored.button = function (username, name, className, short) {
    if (ignored.has(username)) return CP.button(say("No longer ignore"), function () { return Date.now() - done < 700 ? null : take(CP.post("/api/ignored", { username: username, remove: true })); }, className, "check");
    return CP.careful(short ? say("Ignore") : say("Ignore this viewer"), async function () {
      const result = await take(CP.post("/api/ignored", { username: username, nickname: name }));
      if (result.success !== false) { done = Date.now(); CP.word(say("{0} is ignored from now on.", [name])); }      // the button that takes it back comes in the same place: a double tap is not meant for it
      return result;
    }, className + " bad", "person");
  };
  let board = null, paintBoard = null, looked = 0;          // the sheet with all of them, while it is open
  const boardOpen = function () { return Boolean(board && board.isConnected); };
  ignored.open = async function () {
    const rows = new Map(), nobody = CP.nothing(say("Nobody yet."));
    board = CP.box("ignoring");
    /** Whoever is taken off the list stays in the sheet until it is closed: no other name moves under the finger, and a mistake is put right in the same place. */
    paintBoard = function () {
      (ignored.viewers || []).forEach(function (viewer) {
        const key = lower(viewer.username);
        if (rows.has(key)) return;
        const words = el("span", "words"), name = el("b", "", viewer.nickname || viewer.username), hold = el("div");
        name.dir = "auto";
        words.append(name, el("span", "under", "@" + viewer.username));
        rows.set(key, { username: viewer.username, name: viewer.nickname || viewer.username, hold: hold, is: null });
        board.append(CP.box("row", words, hold));
      });
      rows.forEach(function (row) {
        const is = ignored.has(row.username);
        if (row.is === is) return;
        row.is = is;
        row.hold.replaceChildren(ignored.button(row.username, row.name, "small", true));
      });
      if (rows.size) nobody.remove(); else if (ignored.viewers) board.append(nobody);
    };
    paintBoard();
    CP.sheet(say("Ignored viewers"), [el("p", "hint", say("Nothing of these viewers reaches your stream: no chat, no speech, no commands, songs, games, rules or alerts, and their gifts and likes are not counted here.")), board]);
    looked = Date.now();
    const result = await ignored.load();
    if (result.success === false) return result;
    if (boardOpen()) paintBoard();
  };
  ignored.watch(function () { if (boardOpen()) paintBoard(); });
  TN.on("leaderboard_changed", function () { if (boardOpen() && Date.now() - looked > 5000) { looked = Date.now(); ignored.load(); } });      // perhaps the computer or another device changed it; it says so in a busy stream every few seconds
  TN.sync(ignored.load);

  CP.area("chat", say("Chat"), "chat", function (area) {
    const jump = el("button", "jump"), tray = el("form", "tray"), find = el("form", "lookup");
    const live = pile(), hits = pile();                     // the chat as it runs, and what a search found: the one goes on while the other is read
    let shown = live, picked = null, unread = 0, stuck = true;      // stuck: the newest message stays in sight
    let active = false, chosen = false, asBot = false;      // active: something is said to everyone; chosen: the language was set by hand; asBot: the bot writes it
    jump.type = "button";
    jump.hidden = hits.box.hidden = find.hidden = true;
    area.box.append(find, CP.box("reads", live.box, hits.box, jump), tray);

    // ── The lists ──────────────────────────────────────────────────────────
    /** A list of messages, the newest at its foot. At its head stands the button for older ones, as long as there are any. */
    function pile() {
      const one = { box: el("div", "list scroll"), entries: new Map(), query: "" };
      one.older = CP.button(say("Load older messages"), function () { return older(one); }, "small older", "up");
      one.older.hidden = true;
      one.box.append(one.older);
      return one;
    }
    function empty(one, more) { one.entries.clear(); one.older.hidden = !more; one.box.replaceChildren(one.older); }
    const down = function () { live.box.scrollTop = live.box.scrollHeight; };
    const low = function () { return live.box.scrollHeight - live.box.scrollTop - live.box.clientHeight < 60; };
    /** Whether the message that is being answered stands in the list that is shown: then the list stays with it, however fast chat runs. */
    const held = function () { return Boolean(picked) && shown.entries.get(picked.id) === picked; };
    /** Without one it stays with the newest. */
    function settle() { if (held()) { picked.node.scrollIntoView({ block: "nearest" }); paintJump(); } else if (stuck && shown === live) down(); }
    function paintJump() {
      jump.hidden = shown !== live || (held() ? low() : stuck);
      jump.replaceChildren(CP.sign("down", 22), ...(unread ? [el("b", "", unread > 99 ? "99+" : unread)] : []));
      jump.setAttribute("aria-label", unread ? say(TN.plural(unread, "{0} new message", "{0} new messages"), [unread]) : say("To the newest"));
    }
    live.box.addEventListener("scroll", function () {
      if (shown !== live) return;                           // out of sight it has no height, and is at its end by that
      const now = low();
      if (held()) { if (now !== jump.hidden) { if (now) unread = 0; paintJump(); } return; }      // afterwards the list goes on as before
      if (now === stuck && !now) return;
      stuck = now;
      if (stuck) unread = 0;
      paintJump();
    }, { passive: true });
    jump.addEventListener("click", function () { stuck = true; unread = 0; down(); paintJump(); });
    if (window.ResizeObserver) { const size = new ResizeObserver(settle); size.observe(live.box); size.observe(hits.box); }      // a keyboard comes up, the tray opens
    area.seen = settle;

    /** What this viewer is, before the name: the same signs as in the dashboard and the Chat overlay. */
    function badges(roles, own) {
      const sign = function (art, label) { const node = TN.art(art, 15, "badge"); node.setAttribute("role", "img"); node.setAttribute("aria-label", label); return node; }, all = [];
      if (own) all.push(sign("bot", say("Chatbot")));
      else if (roles.moderator) all.push(sign("shield", say("Is a moderator")));
      else if (roles.subscriber) all.push(sign("star", say("Is a Super Fan (subscriber)")));
      if (roles.fan_level) {
        const club = el("span", "club");
        club.append(TN.art("heart2", 11), String(roles.fan_level));
        club.setAttribute("role", "img");
        club.setAttribute("aria-label", say("Fan Club level") + " " + roles.fan_level);
        all.push(club);
      }
      return all;
    }
    const roles = new Map();                                // viewer -> what they are: TikTok says it with a message, the chat log does not keep it
    function translation(entry, text, language, name) {
      if (entry.translated) return;
      const line = CP.box("translation", el("span", "lang", (language || "").slice(0, 2)), el("span", "", text));
      line.dir = "auto";
      entry.words.append(line);
      Object.assign(entry, { translated: true, language: language, languageName: name || "" });
    }
    /** One message as a row. `dated`: it may be from any day, so it says when it was. */
    function make(message, dated) {
      const name = message.nickname || message.username, own = message.username === BOT, said = el("span", "said", message.message), who = el("b"), words = CP.box("words", who, said), node = el("div", "msg");
      if (message.roles) { if (message.roles.moderator || message.roles.subscriber || message.roles.fan_level) roles.set(message.username, message.roles); else roles.delete(message.username); }
      const is = roles.get(message.username) || {}, worn = message.badges, shown = function (role, kind) { return ART.wears(worn, kind) ? 0 : is[role]; };      // what TikTok's own badges say is not said twice
      who.append(...badges({ moderator: shown("moderator", "moderator"), subscriber: shown("subscriber", "subscriber"), fan_level: shown("fan_level", "team") }, own), TN.badges(worn, "left"), el("bdi", "", name), TN.badges(worn, "right"));
      if (dated && message.created_at) who.append(el("time", "", new Date(message.created_at).toLocaleString(window.TN_LANG || "en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })));
      said.dir = "auto";                                    // Arabic and Hebrew run from the right
      node.append(TN.avatar(message.avatar_url, name, 36), words);
      node.dataset.id = message.id || "";
      const entry = { id: message.id, node: node, words: words, username: message.username, name: name, text: message.message, language: message.language || "", languageName: message.language_name || "", translated: false };
      if (message.translated) translation(entry, message.translated, message.language, message.language_name);
      if (!own) node.addEventListener("click", function () { if (!String(window.getSelection())) pick(picked === entry ? null : entry); });
      else node.classList.add("own");
      return entry;
    }
    /** The message, if it stands in this list already: it may come as an event and in an answer. A log that was emptied on the computer counts from one again, so the number alone does not say it. */
    function there(one, message) {
      const entry = one.entries.get(message.id);
      return entry && entry.username === message.username && entry.text === message.message ? entry : null;
    }
    /** At the foot of a list. Returns whether it is new there. */
    function add(one, message, dated) {
      const known = there(one, message);
      if (known) { if (message.translated) translation(known, message.translated, message.language, message.language_name); return false; }
      const entry = make(message, dated);
      if (message.id) one.entries.set(message.id, entry);
      one.box.append(entry.node);
      return true;
    }
    /** The list has an end. Where somebody reads further up, or answers, nothing is taken away so soon, and what they look at stays in its place. */
    function trim() {
      const reading = !stuck || held(), over = live.box.children.length - 1 - (reading ? READING : MOST);
      if (over <= 0) return;
      const below = live.box.scrollHeight - live.box.scrollTop;
      for (let i = 0; i < over; i += 1) {
        const node = live.older.nextElementSibling, id = Number(node.dataset.id), entry = live.entries.get(id);
        if (entry && entry.node === node) live.entries.delete(id);
        node.remove();
      }
      live.older.hidden = false;                            // they are still in the log
      if (reading) live.box.scrollTop = live.box.scrollHeight - below;
    }
    async function older(one) {
      const first = one.older.nextElementSibling, box = one.box;
      if (!first || !first.dataset.id) return null;
      const data = await CP.get("/api/chat?limit=" + PAGE + "&before=" + first.dataset.id + one.query);
      if (data.success === false) return data;
      if (one.older.nextElementSibling !== first) return null;      // another search, or the list was made anew meanwhile
      const below = box.scrollHeight - box.scrollTop, fresh = data.messages.filter(function (message) { return !there(one, message); }).reverse().map(function (message) {
        const entry = make(message, true);
        one.entries.set(message.id, entry);
        return entry.node;
      });
      one.older.hidden = !data.more;
      box.prepend(one.older, ...fresh);
      box.scrollTop = box.scrollHeight - below;             // the place that is being read stays where it is
      if (one === live) paintJump();
      return null;
    }
    const nothing = CP.nothing(say("Chat messages will show up here.")), none = CP.nothing(say("No messages found"));

    // ── Looking for something ──────────────────────────────────────────────
    // The live chat goes on out of sight meanwhile, and is there again, at its newest message, as soon as the search is closed.
    const seek = el("input"), commands = CP.flip(say("Commands only"), false, function () { search(); });
    const lens = CP.icon("search", say("Search chat"), function () { find.hidden = false; paint(); seek.focus(); }, "look");
    let turn = 0, wait = 0, missed = false;                 // missed: the answer to what stands there never came
    seek.type = "search"; seek.maxLength = 100; seek.autocomplete = "off"; seek.enterKeyHint = "search"; seek.placeholder = say("Search messages, translations or viewers…"); seek.setAttribute("aria-label", say("Search chat"));
    find.append(CP.box("write", seek, CP.icon("close", say("Close"), endSearch)), CP.box("finds", commands, CP.button(say("Ignored viewers"), ignored.open, "small", "person")));
    /** What is looked for, as the end of an address; empty: nothing. */
    function query() { const text = seek.value.trim(); return (text ? "&search=" + encodeURIComponent(text) : "") + (commands.on ? "&commands_only=true" : ""); }
    /** The same message in the list that is shown now goes on being answered. */
    function twin() { const other = picked && shown.entries.get(picked.id); if (other && other !== picked) pick(other); }
    function show(one) {
      if (shown === one) return;
      shown = one;
      live.box.hidden = one !== live;
      hits.box.hidden = one !== hits;
      if (one === live) { stuck = true; unread = 0; }
      twin();
      settle();
      paintJump();
    }
    async function search() {
      const mine = ++turn, wanted = query();
      clearTimeout(wait);
      missed = Boolean(wanted);
      if (!wanted) { show(live); return; }
      const data = await CP.get("/api/chat?limit=" + PAGE + wanted);
      if (mine !== turn) return;                            // an older search that took longer than the one after it
      if (data.success === false) { CP.problem(data.error); return; }
      missed = false;
      empty(hits, data.more);
      hits.query = wanted;
      data.messages.slice().reverse().forEach(function (message) { add(hits, message, true); });
      if (!data.messages.length) hits.box.append(none);
      if (shown === hits) twin(); else show(hits);
      if (!held()) hits.box.scrollTop = hits.box.scrollHeight;
    }
    function endSearch() {
      seek.value = "";
      commands.set(false);
      find.hidden = true;
      seek.blur();
      search();
      paint();
    }
    seek.addEventListener("input", function () { clearTimeout(wait); wait = setTimeout(search, 400); });
    find.addEventListener("submit", function (event) { event.preventDefault(); seek.blur(); search(); });

    // ── Saying something, to one viewer or to everyone ─────────────────────
    const T = CP.tongues, mine = T.mine, known = T.known;
    const to = el("b"), language = CP.select(say("Language of the answer")), head = CP.box("to", to, language, CP.icon("close", say("Close"), letGo));
    const field = el("input"), look = CP.icon("translate", say("Only translate, do not say it"), preview, "look"), go = el("button", "key main");
    const ways = CP.choice([["voice", say("Say on stream")], ["bot", say("Say something as the bot")]], "voice", function (next) { asBot = next === "bot"; forget(true); paint(); });
    const flips = CP.box("flips", flip("autocorrect", say("Autocorrect")), flip("reply_speak", say("Read out")), flip("reply_show", say("Subtitle")));
    const note = el("p", "hint"), answer = el("div", "answer"), tools = CP.box("tools");
    to.dir = "auto";
    field.type = "text"; field.maxLength = 500; field.autocomplete = "off"; field.enterKeyHint = "send";
    go.type = "submit"; go.append(CP.sign("send"), el("span", "label", say("Say it"))); go.setAttribute("aria-label", say("Say it"));
    answer.setAttribute("role", "status");
    tray.append(head, ways, CP.box("write", lens, field, look, go), flips, note, answer, tools);

    function paint() {
      const config = T.config, open = Boolean(picked) || active, bot = asBot && active && !picked, silent = !bot && config && !config.reply_speak && !config.reply_show;
      to.textContent = picked ? say("To {0}", [picked.name]) : say("To everyone");
      field.placeholder = picked ? say("Your answer") : say("Say something to everyone…");
      field.setAttribute("aria-label", field.placeholder);
      field.maxLength = bot ? 400 : 500;
      head.hidden = !open;
      ways.hidden = !active || Boolean(picked);
      look.hidden = !open || bot;
      lens.hidden = open || !find.hidden;
      flips.hidden = !open || !config || bot;
      language.hidden = !T.all.length || bot;
      note.textContent = bot ? say("Answers appear on your stream. TikNova does not write into the TikTok chat.") : silent ? say("Read out and Subtitle are off: nobody on your stream notices the answer.")
        : config && config.reply_speak && language.value !== mine() ? say("Write in your own language: it is translated and read out.") : "";
      note.classList.toggle("warn", Boolean(silent));
      note.hidden = !open || !note.textContent || (!silent && answer.children.length > 0);
      tools.hidden = !picked;
      if (stuck && !held()) down();
    }
    /** One setting of the computer as a switch. It shows at once what it will be, and goes back if that fails. */
    function flip(name, label) {
      const node = CP.flip(label, false);
      node.dataset.of = name;
      CP.press(node, async function () { const result = await T.set({ [name]: !T.config[name] }); return result.success === false ? result : null; });
      return node;
    }
    function paintFlips() { Array.from(flips.children).forEach(function (node) { node.set(Boolean(T.config && T.config[node.dataset.of])); }); }

    let rare = "";                                          // a language that is not in the list, like Estonian: it is there for the viewer who writes in it
    function fill() { language.fill(rare ? T.list().concat([[rare, T.name(rare)]]) : T.list()); }
    /** The language to answer in: the one this viewer writes in, else the streamer's own. What was chosen by hand stays until the next message. */
    function speakIn(code) {
      const last = CP.kept.language, other = code && T.all.length && !known(code) ? code : "";
      if (other !== rare) { rare = other; fill(); }
      language.value = code && (known(code) || rare) ? code : !picked && known(last) ? last : mine();
    }
    async function aim() {
      const entry = picked;
      chosen = false;
      speakIn(entry ? entry.language : "");
      paint();
      if (!entry || !entry.username) return;
      const found = await CP.get("/api/translate/language?username=" + encodeURIComponent(entry.username) + "&id=" + encodeURIComponent(entry.id || ""));      // a "lol" says little about its language
      if (found.success === false || !found.language || chosen || !picked || picked.username !== entry.username) return;
      speakIn(found.language);
      paint();
    }
    language.addEventListener("change", function () {
      chosen = true;
      if (!picked) { CP.kept.language = language.value; CP.keep(); }
      forget();
      paint();
    });

    /** What was said, or would be: in which words, what was corrected first, and why it was not spoken. */
    function tell(label, reply, trouble) {
      const line = function (name, text) { const words = el("span", "", text); words.dir = "auto"; return CP.box("line-of", el("span", "dim", name), " ", words); };
      answer.replaceChildren(line(say(label, [say(reply.language_name)]), reply.translated), ...(reply.corrected ? [line(say("Corrected:"), reply.corrected)] : []), ...(trouble ? [el("p", "warn", trouble)] : []));
      paint();
    }
    let only = false;                                       // what stands there was a preview, and is over with the next letter
    function forget(all) { if (only || all) { only = false; answer.replaceChildren(); } }
    field.addEventListener("focusin", function () { if (!picked && !active) { active = true; paint(); } });
    field.addEventListener("input", function () { forget(); if (!picked) active = true; paint(); });
    function speakAs(bot) { asBot = bot; ways.set(bot ? "bot" : "voice"); }
    async function preview(_node, again) {
      const text = field.value.trim(), code = language.value;
      if (!text) { field.focus(); return; }
      if (!code) { CP.problem("Choose the language to answer in."); return; }
      const result = await CP.post("/api/translate", { text: text, target: code, mine: true });
      if (result.success === false) return result;
      if (field.value.trim() !== text || language.value !== code) return again() && field.value.trim() ? preview(_node, again) : null;      // the streamer typed on, or chose another one
      if (result.corrected) field.value = result.corrected;                       // what will be said is what stands there
      only = true;
      tell("In {0} that is:", { translated: result.translated, corrected: result.corrected, language_name: T.name(code) });
    }
    const same = function (entry) { return (picked && picked.username) === (entry && entry.username); };      // still the same viewer, or still nobody
    tray.addEventListener("submit", async function (event) {
      event.preventDefault();
      const text = field.value.trim(), entry = picked, bot = asBot && !entry;
      if (!text) { field.focus(); return; }
      if (!entry && !bot && !language.value) { CP.problem("Choose the language to answer in."); return; }
      field.value = "";                                     // at once: a second press must not say it twice
      const result = await (bot ? CP.post("/api/chatbot/say", { text: text }) : CP.post("/api/translate/reply", { text: text, username: entry ? entry.username : "", language: language.value || entry.language }));
      if (result.success === false) {
        CP.problem(result.error);
        if (field.value || !same(entry)) { CP.word(say("Not said: {0}", [text]), true); return; }      // the next answer is being typed already, or it was meant for somebody else
        field.value = text;
        if (!entry) { active = true; speakAs(bot); }
        paint();
        return;
      }
      if (bot) { CP.word(say("Done")); return; }            // the message itself comes as an event, for all devices
      const reply = result.reply, out = reply.spoken || reply.shown, mute = !reply.spoken && T.config && T.config.reply_speak;
      if (same(entry)) {
        only = false;
        tell(out ? "Said in {0}:" : "In {0} that is:", reply, mute ? say("There is no voice for {0}, so the answer was not spoken.", [say(reply.language_name)]) : "");
      }
      if (out) CP.word(say("Said in {0}", [say(reply.language_name)]));
    });

    // ── What else to do with a message ─────────────────────────────────────
    let read = 0;
    const made = { of: null };                              // the buttons for this message; one that asks "are you sure?" must not be made anew meanwhile
    function tile(sign, label, run) { return CP.button(label, run, "tool", sign); }
    /** On stream, in the voice of the computer. A finger that taps twice does not want to hear it twice. */
    const aloud = function (entry, translated) {
      return async function () {
        if (Date.now() - read < 1500) return;
        read = Date.now();
        const result = await CP.post("/api/tts/message", { id: entry.id, translated: translated });
        if (result.success === false) read = 0; else CP.word(say("It is read out on the stream."));
        return result;
      };
    };
    /** Only here, for the streamer: chat need not be translated all the time for it. */
    async function understand(entry) {
      const result = await CP.post("/api/translate", { text: entry.text, target: mine() });
      if (result.success === false) return result;
      if (result.language === mine()) { Object.assign(entry, { language: result.language, languageName: result.language_name }); CP.word(say("Written in {0}", [say(result.language_name)])); } else translation(entry, result.translated, result.language, result.language_name);
      if (picked !== entry) return;
      paintTools(entry);
      if (!chosen && result.language) speakIn(result.language);
      paint();
    }
    function paintTools(entry) {
      if (made.of !== entry) {
        made.of = entry;
        made.read = entry.id ? tile("loud", say("Read message aloud"), aloud(entry, false)) : null;
        made.off = entry.id ? tile("off", say("Off the stream"), function () { return CP.post("/api/chat/remove", { id: entry.id }); }) : null;
        made.ignore = null;
      }
      const out = ignored.has(entry.username);
      if (!made.ignore || made.out !== out) Object.assign(made, { out: out, ignore: ignored.button(entry.username, entry.name, "tool") });
      const other = entry.translated ? entry.id && tile("translate", say("Read translation aloud"), aloud(entry, true)) : mine() && entry.language !== mine() && tile("translate", say("Translate"), function () { return understand(entry); });
      tools.replaceChildren(...[made.read, other, made.off, made.ignore].filter(Boolean));
    }
    function pick(entry) {
      const same = Boolean(entry && picked && (picked === entry || (entry.id && picked.id === entry.id)));
      if (picked) picked.node.classList.remove("picked");
      picked = entry;
      speakAs(false);                                       // what was begun for the bot is not said by it when a viewer was in between
      if (entry) {
        entry.node.classList.add("picked");
        paintTools(entry);
        setTimeout(function () { entry.node.scrollIntoView({ block: "nearest" }); }, 0);
      } else active = field.value.trim() !== "";            // what is typed already is not lost: it would go to everyone, and says so
      if (stuck) unread = 0;
      paintJump();
      if (same) { paint(); return; }
      forget(true);
      aim();
    }
    function letGo() {
      if (picked) { pick(null); return; }
      active = false;
      speakAs(false);
      field.blur();
      paint();
    }
    paint();

    // ── News ───────────────────────────────────────────────────────────────
    // What happens while the chat is being asked for waits for the answer: it belongs under it, and would be lost with the list that is replaced.
    let loads = 0, loading = false;
    const late = [], when = function (run) { if (loading) late.push(run); else run(); };
    TN.sync(async function () {
      const mine = ++loads;
      loading = true;
      if (missed) search();
      const data = await CP.get("/api/chat?limit=" + FIRST);
      if (mine !== loads) return;                           // the connection went and came once more: the later answer counts
      loading = false;
      if (data.success) {
        const messages = data.messages.slice().reverse(), missing = messages.filter(function (message) { return !there(live, message); }), last = live.entries.size ? Number(live.box.lastElementChild.dataset.id) : 0;
        const goesOn = missing.length < messages.length && missing.every(function (message) { return message.id > last; });      // away for a moment only: what is missing is added at the foot, and nothing moves for who reads
        if (!goesOn) { empty(live, data.more); if (!held()) { stuck = true; unread = 0; } } else if (!stuck || held()) unread += missing.length;
        messages.forEach(function (message) { add(live, message); });
        trim();
        if (!live.entries.size) live.box.append(nothing); else nothing.remove();
        twin();                                             // an answer that is being typed goes on, and to the same viewer
        settle();
        paintJump();
      }
      late.splice(0).forEach(function (run) { run(); });
    });
    let was = "";
    T.watch(function () {                                   // changed on the computer, on another device or in another area
      const other = was !== mine();
      if (other) { was = mine(); fill(); if (picked) paintTools(picked); }
      paintFlips();
      if (other && !chosen) aim(); else paint();
    });
    function arrived(message) {
      if (!add(live, message)) return;
      nothing.remove();
      trim();
      if (stuck && !held()) down(); else { unread += 1; paintJump(); }
      if (message.username !== BOT) area.mark();
    }
    TN.on("chat_message", function (message) { when(function () { arrived(message); }); });
    TN.on("chatbot_message", function (message) { when(function () { arrived({ id: message.id, username: BOT, nickname: BOT, avatar_url: "/static/icon-96.png", message: message.text, created_at: message.created_at }); }); });      // the chat log has it under the same number
    TN.on("chat_translated", function (data) {
      when(function () {
        [live, hits].forEach(function (one) {
          const entry = one.entries.get(data.id);
          if (!entry) return;
          translation(entry, data.translated, data.language, data.language_name);
          if (picked === entry) { paintTools(entry); if (!chosen) aim(); }
        });
        settle();
      });
    });
    TN.on("chat_removed", function (gone) {                 // it stays here, struck out: it is gone from the stream
      when(function () {
        [live, hits].forEach(function (one) {
          one.entries.forEach(function (entry, id) { if (gone.all || (gone.ids || []).includes(id) || (gone.usernames || []).includes(entry.username)) entry.node.classList.add("gone"); });
        });
      });
    });
    ignored.watch(function () { if (picked) paintTools(picked); });
  });
})();
