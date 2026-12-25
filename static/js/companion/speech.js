/* The Companion, area Text-to-Speech: whether chat is read aloud, by whom and how, and a line of one's own. What is heard comes from the
   computer (tiknova/tts.py). The words that are never read, the prices and the bans are up to the dashboard. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, T = CP.tongues;

  CP.area("speech", say("Text-to-Speech"), "megaphone", function (area) {
    area.box.classList.add("scroll");
    let config = null, spoken = "";                         // spoken: the language whose voices are listed
    const watchers = [], paint = function () { if (config) watchers.forEach(function (run) { run(); }); };
    async function set(fields) {
      const before = config || {};
      config = Object.assign({}, before, fields);
      paint();
      const result = await CP.post("/api/tts/config", fields);
      if (result.success === false) { Object.keys(fields).forEach(function (name) { config[name] = before[name]; }); paint(); }
      return result;
    }
    function toggle(name, label, hint) {
      const node = CP.toggle(label, false, function (on) { return set({ [name]: on }); }, hint);
      watchers.push(function () { node.set(Boolean(config[name])); });
      return node;
    }

    // ── A line of one's own ────────────────────────────────────────────────
    const field = el("input"), go = el("button", "key main"), form = el("form", "write");
    field.type = "text"; field.maxLength = 300; field.autocomplete = "off"; field.enterKeyHint = "send"; field.placeholder = say("Say something to everyone…"); field.setAttribute("aria-label", field.placeholder);
    go.type = "submit"; go.append(CP.sign("send"), el("span", "label", say("Say it"))); go.setAttribute("aria-label", say("Say it"));
    form.append(field, go);
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      const text = field.value.trim();
      if (!text) { field.focus(); return; }
      field.value = "";                                     // at once: a second press must not say it twice
      const result = await CP.post("/api/tts/speak", Object.assign({ text: text, on_stream: true }, config && { voice: config.voice, volume: config.volume }));
      if (result.success !== false) { CP.word(say("It is read out on the stream.")); return; }
      CP.problem(result.error);
      if (!field.value) field.value = text;
    });

    // ── The voice ──────────────────────────────────────────────────────────
    const base = function (locale) { return locale.split("-")[0].toLowerCase(); };
    const language = CP.select(say("Language of the voice"), function (code) { spoken = code; return set({ voice: T.speaking(code)[0].id }); }), voice = CP.select(say("Voice"), function (id) { return set({ voice: id }); });
    const volume = CP.slider(say("Volume"), function (value) { if (config) config.volume = value; return CP.post("/api/tts/config", { volume: value }); });
    const voices = CP.box("pair even", CP.named(say("Language of the voice"), language), CP.named(say("Voice"), voice));
    let listed = null;
    function paintVoices() {
      voices.hidden = !T.voices || !config;
      if (voices.hidden) return;
      if (listed !== T.voices) {
        listed = T.voices;
        const codes = [...new Set(T.voices.map(function (one) { return base(one.locale); }))];
        language.fill(codes.map(function (code) { return [code, T.called(code)]; }).sort(function (a, b) { return a[1].localeCompare(b[1], window.TN_LANG || "en"); }));
      }
      const now = T.voices.find(function (one) { return one.id === config.voice; });
      if (now) spoken = base(now.locale);
      language.value = spoken;
      voice.fill(T.speaking(spoken).map(function (one) { return [one.id, T.voiceName(one)]; }));
      voice.value = config.voice;
    }
    watchers.push(paintVoices, function () { volume.set(config.volume); });
    T.watch(paintVoices);

    // ── Who may use it ─────────────────────────────────────────────────────
    const who = CP.select(say("Who may use it"), function (value) { return set({ permissions: value }); });
    who.fill([["everyone", say("Everyone")], ["followers", say("Followers")], ["subscribers", say("Super Fans (subscribers)")], ["fan_club", say("Fan Club members")], ["top_gifters", say("Top gifters of this stream")], ["moderators", say("Moderators only")]]);
    watchers.push(function () { who.value = config.permissions; });

    area.box.append(CP.box("card", toggle("enabled", say("Read chat aloud"), say("Viewers hear it on your stream. This device stays silent."))),
      CP.box("keys", CP.button(say("Skip this one"), function () { return CP.post("/api/audio/skip"); }, "", "next"), CP.button(say("Stop all speech"), function () { return CP.post("/api/audio/clear"); }, "", "close")),
      CP.part(say("Say something to your viewers"), "mic", form),
      CP.part(say("Voice"), "headphones", voices, volume, toggle("random_voice", say("A different voice each time"))),
      CP.part(say("Which messages are read"), "chat", CP.named(say("Who may use it"), who), toggle("read_name", say("Say who wrote it (“Luna says …”)")), toggle("read_translation", say("Read messages in my language, translated (the language is set under Translator)"))),
      el("p", "hint", say("Filtered words, prices and single viewers are set on the computer, under Text-to-Speech.")));

    TN.sync(async function () {
      const data = await CP.get("/api/tts/config");
      if (data.success === false) return;
      config = data.config;
      paint();
    });
    TN.on("tts_config", function (next) { config = next; paint(); });
    area.seen = function () { T.hear(); };
  });
})();
