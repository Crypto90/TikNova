/* The Companion, area Translator: written here, translated by the computer (tiknova/translate.py) and, if wanted, said on stream. What
   happens to chat and to answers stands below it: the same settings as in the dashboard. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, T = CP.tongues, kept = CP.kept;

  CP.area("translator", say("Translator"), "translate", function (area) {
    area.box.classList.add("scroll");
    let heard = "", current = null, was = "";               // heard: the language the service found; current: what the translation that is shown was made from
    const from = CP.select(say("From"), stale), into = CP.select(say("To"), function (code) { kept.into = code; CP.keep(); stale(); });
    const text = el("textarea"), said = el("div", "said"), found = el("span", "under"), fixed = el("p", "line-of"), result = CP.box("card result", found, said, fixed);
    text.rows = 4; text.maxLength = 1500; text.enterKeyHint = "go"; text.dir = "auto"; text.placeholder = say("Type what you want to say…"); text.setAttribute("aria-label", say("Text to translate"));
    said.dir = "auto"; fixed.dir = "auto";
    result.setAttribute("role", "status");
    const voice = CP.select(say("Voice for reading this language aloud"), function (id) { return CP.post("/api/translate/voice", { language: into.value, voice: id }); });
    const voiceBox = CP.named(say("Voice for reading this language aloud"), voice), mute = el("p", "hint", say("There is no voice for this language."));
    const mine = CP.select(say("My language"), function (code) { return T.set({ my_language: code }); });

    /** What stands there belongs to other words or to another language now. */
    function stale() { current = null; paint(); }
    function paint() {
      const voices = T.speaking(into.value), wanted = T.config && (T.config.voices || {})[into.value];
      result.hidden = !current;
      voice.fill(voices.map(function (one) { return [one.id, T.voiceName(one)]; }));
      if (voices.length) voice.value = voices.some(function (one) { return one.id === wanted; }) ? wanted : (voices.find(function (one) { return one.group === "Microsoft"; }) || voices[0]).id;      // the one the computer would take, too
      voiceBox.hidden = !voices.length;
      mute.hidden = !T.voices || voices.length > 0;
    }
    /** What is written there in the other language: {words, said}, or the answer that says why not, or null without any words. It is shown,
        unless the streamer typed on meanwhile. */
    async function translate() {
      const words = text.value.trim(), source = from.value, target = into.value;
      if (!words) { CP.problem("Type something to translate first."); text.focus(); return null; }
      if (current && current.words === words) return current;
      const answer = await CP.post("/api/translate", { text: words, source: source, target: target });
      if (answer.success === false) return answer;
      if (text.value.trim() !== words || from.value !== source || into.value !== target) return { words: words, said: answer.translated, old: true };
      if (answer.corrected) text.value = answer.corrected;
      heard = answer.language;
      current = { words: text.value.trim(), said: answer.translated };
      said.textContent = answer.translated;
      found.textContent = source === "auto" ? say("Written in {0}", [say(answer.language_name)]) : say("In {0} that is:", [T.name(target)]);
      fixed.replaceChildren(...(answer.corrected ? [el("span", "dim", say("Corrected:")), " ", el("span", "", answer.corrected)] : []));
      fixed.hidden = !answer.corrected;
      paint();
      return current;
    }
    const go = CP.button(say("Translate"), async function (_node, again) {
      let done = await translate();
      if (done && done.old && again() && text.value.trim()) done = await translate();      // corrected and pressed again before the first answer was there
      return done && done.success === false ? done : null;
    }, "main", "translate");
    /** In one touch: what is not translated yet is translated first. It says what stood there when it was touched. */
    const stream = CP.button(say("Say on stream"), async function () {
      const speaker = voice.value, target = into.value, done = await translate();
      if (!done || done.success === false) return done;
      if (!speaker) return { success: false, error: "There is no voice for this language." };
      const spoken = await CP.post("/api/tts/speak", { text: done.said, voice: speaker, on_stream: true });
      if (spoken.success !== false) CP.word(say("Said in {0}", [T.name(target)]));
      return spoken;
    }, "", "loud");
    const clear = CP.icon("close", say("Clear"), function () { text.value = ""; stale(); text.focus(); }, "look");
    text.addEventListener("input", function () { if (current) stale(); });
    text.addEventListener("keydown", function (event) {     // as in the dashboard: Enter does it, Shift+Enter starts a new line
      if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (!event.repeat) go.click();
    });
    const turn = CP.icon("swap", say("Swap the languages"), function () {
      const before = from.value === "auto" ? (T.known(heard) ? heard : T.mine()) : from.value, words = current && current.said;
      from.value = into.value; into.value = before;
      kept.into = into.value; CP.keep();
      if (words) text.value = words;
      stale();
    }, "look");
    area.box.append(CP.box("pair", CP.named(say("From"), from), turn, CP.named(say("To"), into)), text, CP.box("keys", go, stream, clear), result, voiceBox, mute,
      CP.box("part", T.toggle("chat", say("Chat in my language"), say("Every message written in another language gets its translation right under it. The original always stays.")), CP.named(say("My language"), mine)),
      CP.part(say("Answer in their language"), "megaphone", T.toggle("reply_speak", say("Speak the answer on stream")), T.toggle("reply_show", say("Show it as a subtitle"), say("For this, the Subtitles overlay has to be in OBS.")),
        T.toggle("autocorrect", say("Correct typing mistakes"))));

    T.watch(function () {
      if (was !== T.mine()) {
        const own = T.mine(), others = T.list().filter(function (one) { return one[0] !== own; }), first = !was;
        was = own;
        from.fill([[own, T.name(own)], ["auto", say("Detect automatically")], ...others]);
        into.fill(T.list());
        mine.fill(T.list());
        from.value = own;
        if (first || into.value === own) into.value = T.known(kept.into) && kept.into !== own ? kept.into : own === "en" ? "es" : "en";
        current = null;
      }
      mine.value = T.mine();
      paint();
    });
    area.seen = function () { T.hear(); };
    paint();
  });
})();
