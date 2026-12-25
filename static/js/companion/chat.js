/* The Companion, area Chat: read it, and touch a message to answer it, to take it off the stream or to ignore its viewer. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const MOST = 200;

  CP.area("chat", say("Chat"), "chat", function (area) {
    const list = el("div", "list scroll"), jump = el("button", "jump"), tray = el("form", "tray"), entries = new Map();
    let picked = null, unread = 0, stuck = true;            // stuck: the newest message stays in sight
    jump.type = "button";
    jump.hidden = true;
    area.box.append(CP.box("reads", list, jump), tray);

    // ── The list ───────────────────────────────────────────────────────────
    const down = function () { list.scrollTop = list.scrollHeight; };
    function paintJump() {
      jump.hidden = stuck;
      jump.replaceChildren(CP.sign("down", 22), ...(unread ? [el("b", "", unread > 99 ? "99+" : unread)] : []));
      jump.setAttribute("aria-label", unread ? say(TN.plural(unread, "{0} new message", "{0} new messages"), [unread]) : say("To the newest"));
    }
    list.addEventListener("scroll", function () {
      const now = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      if (now === stuck && !now) return;
      stuck = now;
      if (stuck) unread = 0;
      paintJump();
    }, { passive: true });
    jump.addEventListener("click", function () { stuck = true; unread = 0; down(); paintJump(); });
    if (window.ResizeObserver) new ResizeObserver(function () { if (stuck) down(); }).observe(list);        // a keyboard comes up, the tray opens
    area.seen = function () { if (stuck) down(); };

    function translation(entry, text, language, name) {
      if (entry.translated) return;
      const line = CP.box("translation", el("span", "lang", (language || "").slice(0, 2)), el("span", "", text));
      line.dir = "auto";
      entry.words.append(line);
      Object.assign(entry, { translated: true, language: language, languageName: name || "" });
    }
    function add(message) {
      const name = message.nickname || message.username, said = el("span", "said", message.message), words = CP.box("words", el("b", "", name), said);
      said.dir = "auto";                                    // Arabic and Hebrew run from the right
      const node = el("div", "msg");
      node.append(TN.avatar(message.avatar_url, name, 36), words);
      const entry = { id: message.id, node: node, words: words, username: message.username, name: name, language: message.language || "", languageName: message.language_name || "", translated: false };
      if (message.translated) translation(entry, message.translated, message.language, message.language_name);
      if (message.username !== "TikNova") node.addEventListener("click", function () { if (!String(window.getSelection())) pick(picked === entry ? null : entry); });
      else node.classList.add("own");
      if (message.id) entries.set(message.id, entry);
      list.append(node);
      while (list.children.length > MOST) list.firstElementChild.remove();
      if (entries.size > MOST) entries.delete(entries.keys().next().value);
    }
    const nothing = CP.nothing(say("Chat messages will show up here."));

    // ── What to do with a message ──────────────────────────────────────────
    const to = CP.box("to"), field = el("input"), go = el("button", "key main"), note = el("p", "hint");
    field.type = "text"; field.maxLength = 500; field.autocomplete = "off"; field.enterKeyHint = "send";
    field.placeholder = say("Your answer");
    go.type = "submit"; go.append(CP.sign("send"), el("span", "label", say("Say it")));
    const off = CP.button(say("Off the stream"), function () { return CP.post("/api/chat/remove", { id: picked.id }); }, "small");
    let ignore = null;
    const tools = CP.box("tools");
    tray.append(to, CP.box("write", field, go), note, tools);
    tray.hidden = true;
    function pick(entry) {
      if (picked) picked.node.classList.remove("picked");
      picked = entry;
      tray.hidden = !entry;
      if (!entry) return;
      entry.node.classList.add("picked");
      to.replaceChildren(el("span", "", say("To {0}", [entry.name])), el("i", "", entry.languageName ? say(entry.languageName) : ""), CP.icon("close", say("Close"), function () { pick(null); }));
      note.textContent = entry.languageName ? say("Write in your own language: it is translated and read out.") : say("It is read out on the stream.");
      ignore = CP.careful(say("Ignore this viewer"), function () { return CP.post("/api/ignored", { username: entry.username, nickname: entry.name }); }, "small bad");
      off.hidden = !entry.id;
      tools.replaceChildren(off, ignore);
      setTimeout(function () { entry.node.scrollIntoView({ block: "nearest" }); }, 0);
    }
    tray.addEventListener("submit", async function (event) {
      event.preventDefault();
      const text = field.value.trim(), entry = picked;
      if (!text || !entry) { field.focus(); return; }
      field.value = "";                                     // at once: a second press must not say it twice
      const result = await CP.post("/api/translate/reply", { text: text, username: entry.username, language: entry.language });
      if (result.success === false) {
        CP.problem(result.error);
        if (!field.value) field.value = text; else CP.word(say("Not said: {0}", [text]), true);      // the next answer is being typed already
        return;
      }
      if (picked === entry) note.textContent = say("Said in {0}", [say(result.reply.language_name)]) + ": " + result.reply.translated;
      CP.word(say("Said in {0}", [say(result.reply.language_name)]));
    });

    // ── News ───────────────────────────────────────────────────────────────
    TN.sync(async function () {
      const data = await CP.get("/api/chat?limit=80");
      if (!data.success) return;
      const answering = picked && picked.id;
      entries.clear();
      list.replaceChildren();
      data.messages.reverse().forEach(add);
      if (!list.children.length) list.append(nothing);
      pick(entries.get(answering) || null);                 // the Wi-Fi was away for a moment: an answer that is being typed goes on
      if (stuck) down();
    });
    TN.on("chat_message", function (message) {
      nothing.remove();
      add(message);
      if (stuck) down(); else { unread += 1; paintJump(); }
      area.mark();
    });
    TN.on("chat_translated", function (data) {
      const entry = entries.get(data.id);
      if (!entry) return;
      translation(entry, data.translated, data.language, data.language_name);
      if (stuck) down();
    });
    TN.on("chat_removed", function (gone) {                 // it stays here, struck out: it is gone from the stream
      entries.forEach(function (entry, id) { if (gone.all || (gone.ids || []).includes(id) || (gone.usernames || []).includes(entry.username)) entry.node.classList.add("gone"); });
    });
  });
})();
