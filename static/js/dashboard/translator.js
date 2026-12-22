/* Translator tab, the translation line under chat messages, and the answer dialog.
   The server translates; the original message is never replaced, the translation goes under it. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post } = TN;
  const VOICE_LOCALE = { "zh-CN": "zh-cn", "zh-TW": "zh-tw", no: "nb", tl: "fil" };
  let config = null, languages = [], voices = [];
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (error) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* private mode */ } },
  };
  const nameOf = function (code) { const found = languages.find(function (l) { return l.code === code; }); return found ? found.name : (code || "").toUpperCase(); };
  const options = function (selected) {
    return html`${languages.map(function (l) { return html`<option value="${l.code}" ${l.code === selected ? raw("selected") : ""}>${l.name}</option>`; })}`;
  };

  // ── The translation under a chat message ───────────────────────────────
  /** Markup for the line that goes under the original message. */
  function line(translated, language) {
    return html`<div class="mt-0.5 text-sm text-brand-300 break-words" data-translation dir="auto"><span class="tn-badge mr-1.5 bg-brand-500/15 text-brand-300 align-middle" title="${TN.t("Written in {0}", [TN.t(nameOf(language))])}">${(language || "").slice(0, 2)}</span>${translated}</div>`;
  }
  /** The answer arrow next to a message. The row carries who wrote it and in which language. */
  function arrow() {
    return html`<button type="button" class="tn-icon-btn shrink-0 opacity-50 hover:opacity-100" data-action="translator.reply" title="Answer in this viewer's language"><i class="fa-solid fa-reply"></i></button>`;
  }
  // A translation arrives a moment after its message: put it under the original wherever that is on screen.
  TN.socket.on("chat_translated", function (t) {
    $$('[data-chat-id="' + t.id + '"]').forEach(function (row) {
      row.dataset.language = t.language;
      const body = $("[data-chat-body]", row);
      if (body && !$("[data-translation]", row)) body.insertAdjacentHTML("beforeend", line(t.translated, t.language).value);
      const box = row.parentElement;
      if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 90) box.scrollTop = box.scrollHeight;
    });
  });
  TN.translation = { line: line, arrow: arrow };

  // ── Settings ─────────────────────────────────────────────────────────────
  function paintConfig(next) {
    config = next;
    TN.form.fill("#translation-chat", next);
    TN.form.fill("#translation-answers", next);
  }
  async function loadConfig() {
    const data = await api("/api/translate/config", { quiet: true });
    languages = data.languages;
    config = data.config;
    return data;
  }
  const ready = loadConfig().catch(function () {});
  TN.socket.on("translation_config", function (next) { config = next; paintBars(); if (!$("#section-translator").classList.contains("hidden")) paintConfig(next); });
  TN.on("translator.config", async function () {
    paintConfig((await post("/api/translate/config", Object.assign(TN.form.read("#translation-chat"), TN.form.read("#translation-answers")))).config);
  });
  TN.on("translator.readAloud", async function (input) {
    await post("/api/tts/config", { read_translation: input.checked });
    if (input.checked) TN.toast(TN.t("Chat is read in {0} when Text-to-Speech is switched on.", [TN.t(config.my_language_name)]), "info", 5000);
  });

  // ── The translator itself ────────────────────────────────────────────────
  function paintVoices() {
    const target = $("#trans-target").value, prefix = (VOICE_LOCALE[target] || target).toLowerCase();
    const list = voices.filter(function (v) { const locale = v.locale.toLowerCase(); return locale === prefix || locale.startsWith(prefix + "-"); });
    const wanted = (config.voices || {})[target];
    setHTML("#trans-voice", list.length ? html`${list.map(function (v) {
      return html`<option value="${v.id}" ${v.id === wanted ? raw("selected") : ""}>${v.label}${v.group === "Microsoft" ? " · " + v.locale : ""}</option>`; })}`
      : html`<option value="">No voice for this language</option>`);
  }
  TN.tab("translator", {
    async show() {
      const [data, speech, voiceData] = await Promise.all([loadConfig(), api("/api/tts/config"), voices.length ? { voices: voices } : api("/api/tts/voices")]);
      voices = voiceData.voices;
      setHTML("#translation-mine", options(data.config.my_language));
      paintConfig(data.config);
      $("#translation-read").checked = Boolean(speech.config.read_translation);
      // The translator starts from my language; the target is the one used last.
      const mine = data.config.my_language, last = store.get("tiknova_trans", {}).target;
      setHTML("#trans-source", html`<option value="${mine}">${nameOf(mine)} (my language)</option><option value="auto">Detect automatically</option>${options("")}`);
      $("#trans-source").value = mine;
      setHTML("#trans-target", options(last && last !== mine ? last : mine === "en" ? "es" : "en"));
      $("#trans-volume").value = store.get("tiknova_trans_volume", 100);
      $("#trans-volume-value").textContent = $("#trans-volume").value;
      paintVoices();
    },
    hide() { stopListening(); },
  });
  TN.on("translator.target", function () { store.set("tiknova_trans", { target: $("#trans-target").value }); paintVoices(); });
  TN.on("translator.voice", async function (select) {
    const change = {};
    change[$("#trans-target").value] = select.value;
    config = (await post("/api/translate/config", { voices: change })).config;       // answers to viewers use the same voice
  });
  TN.on("translator.volume", function (input) { $("#trans-volume-value").textContent = input.value; store.set("tiknova_trans_volume", Number(input.value)); if (playing) playing.volume = input.value / 100; });
  TN.on("translator.translate", async function () {
    const text = $("#trans-text").value.trim();
    if (!text) { TN.toast("Type something to translate first.", "error"); return; }
    const button = $("#trans-go");
    button.disabled = true;
    try {
      const result = await post("/api/translate", { text: text, source: $("#trans-source").value, target: $("#trans-target").value });
      $("#trans-result").value = result.translated;
      if (result.corrected && $("#trans-text").value.trim() === text) { $("#trans-text").value = result.corrected; TN.toast("Typing mistakes were corrected.", "info", 2500); }
    }
    finally { button.disabled = false; }
  });
  TN.on("translator.clear", function () { stopListening(); $("#trans-text").value = ""; $("#trans-result").value = ""; $("#trans-text").focus(); });
  TN.on("translator.copy", function () { return $("#trans-result").value ? TN.copy($("#trans-result").value) : null; });

  // Reading aloud here, with a button that stops it again.
  let playing = null;
  function listenButton(busy) {
    $("#trans-listen").innerHTML = busy ? '<i class="fa-solid fa-stop text-red-400"></i> Stop' : '<i class="fa-solid fa-play"></i> Listen';
  }
  function stopListening() {
    if (playing) { playing.pause(); playing = null; }
    listenButton(false);
  }
  function whatToRead() {
    const text = $("#trans-result").value.trim() || $("#trans-text").value.trim(), voice = $("#trans-voice").value;
    if (!text) { TN.toast("There is nothing to read yet.", "error"); return null; }
    if (!voice) { TN.toast("There is no voice for this language.", "error"); return null; }
    return { text: text, voice: voice, volume: Number($("#trans-volume").value) };
  }
  TN.on("translator.listen", async function () {
    if (playing) { stopListening(); return; }
    const job = whatToRead();
    if (!job) return;
    const audio = new Audio((await post("/api/tts/speak", Object.assign(job, { on_stream: false }))).url);
    audio.volume = job.volume / 100;
    audio.addEventListener("ended", stopListening);
    audio.addEventListener("error", stopListening);
    playing = audio;
    listenButton(true);
    audio.play().catch(stopListening);
  });
  TN.on("translator.onStream", async function () {
    const job = whatToRead();
    if (job) await post("/api/tts/speak", Object.assign(job, { on_stream: true }));
  });

  // What happens to an answer, in words, from the switches under Translator.
  function whatHappens() {
    return [config.reply_speak ? "spoken on stream" : "", config.reply_show ? "shown as a subtitle" : "", config.reply_chat ? "posted into the TikTok chat" : ""]
      .filter(Boolean).join(", ") || "only translated";
  }

  // ── The answer bar under a chat list (Live tab, Chat Log) ────────────────
  // Reading, answering, translating and speaking in one place: the chat stays visible while you type.
  const PICKED = ["bg-brand-500/10", "ring-1", "ring-brand-500/50"];
  const bars = new Map();                                   // each bar remembers the viewer it answers
  const part = function (bar, name) { return $('[data-bar="' + name + '"]', bar); };
  const stateOf = function (bar) { if (!bars.has(bar)) bars.set(bar, { username: "", nickname: "", row: null }); return bars.get(bar); };
  function paintBar(bar) {
    if (!config) return;
    const to = stateOf(bar);
    part(bar, "target").textContent = to.username ? TN.t("To {0}", [to.nickname]) : "To everyone";
    part(bar, "clear").classList.toggle("hidden", !to.username);
    part(bar, "text").placeholder = TN.t("Type in {0} and press Enter…", [TN.t(config.my_language_name)]);
    part(bar, "does").textContent = whatHappens();
    const correct = part(bar, "correct"), hint = config.autocorrect ? "Typing mistakes are corrected first. Press to switch that off." : "Typing mistakes stay as they are. Press to have them corrected first.";
    correct.setAttribute("aria-pressed", String(config.autocorrect));
    correct.classList.toggle("!text-brand-300", config.autocorrect);
    correct.classList.toggle("!border-brand-500", config.autocorrect);
    correct.classList.toggle("opacity-60", !config.autocorrect);
    correct.title = TN.t(hint);
    correct.setAttribute("aria-label", TN.t("Correct typing mistakes"));
  }
  function paintBars() { $$("[data-answer-bar]").forEach(paintBar); }
  function letGo(bar) {
    const to = stateOf(bar);
    if (to.row) PICKED.forEach(function (name) { to.row.classList.toggle(name, false); });
    bars.set(bar, { username: "", nickname: "", row: null });
    paintBar(bar);
  }
  /** The arrow of a message: the bar under that chat now answers this viewer, in their language. */
  async function pick(row, bar) {
    await ready;
    const again = stateOf(bar).row === row;
    letGo(bar);
    if (again) return;                                      // pressing the arrow a second time lets go
    const to = { username: row.dataset.user || "", nickname: row.dataset.name || row.dataset.user || "", row: row };
    bars.set(bar, to);
    PICKED.forEach(function (name) { row.classList.toggle(name, true); });
    let language = row.dataset.language || "";
    if (!language && to.username) language = (await api("/api/translate/language?username=" + encodeURIComponent(to.username), { quiet: true })).language;
    if (language && languages.some(function (l) { return l.code === language; })) part(bar, "language").value = language;
    paintBar(bar);
    part(bar, "text").focus();
  }
  async function barSay(element, preview) {
    const bar = element.closest("[data-answer-bar]"), input = part(bar, "text");
    const text = input.value.trim(), language = part(bar, "language").value;
    if (!text) { TN.toast("Type your answer first.", "error"); return; }
    if (!language) { TN.toast("Choose the language to answer in.", "error"); part(bar, "language").focus(); return; }
    store.set("tiknova_answer_language", language);
    const result = preview ? await post("/api/translate", { text: text, target: language, mine: true })
      : (await post("/api/translate/reply", { text: text, username: stateOf(bar).username, language: language })).reply;
    const said = result.translated, note = result.note || "";
    if (input.value.trim() !== text) { /* the streamer typed on meanwhile */ }
    else if (!preview) input.value = "";
    else if (result.corrected) input.value = result.corrected;        // what will be said is what stands there
    part(bar, "fixed-text").textContent = result.corrected;
    part(bar, "fixed").classList.toggle("hidden", !result.corrected);
    part(bar, "said-label").textContent = TN.t(preview ? "In {0} that is:" : "Said in {0}:", [TN.t(nameOf(language))]) + " ";
    part(bar, "said-text").textContent = said;
    part(bar, "note").textContent = note;
    part(bar, "said").classList.toggle("hidden", false);
    input.focus();
  }
  TN.on("translator.barSay", function (element) { return barSay(element, false); });
  TN.on("translator.barPreview", function (element) { return barSay(element, true); });
  async function setCorrect(on) {
    config = (await post("/api/translate/config", { autocorrect: on })).config;
    paintBars();
    TN.toast(on ? "Typing mistakes are corrected before an answer is translated and spoken." : "Answers go out exactly as you type them.", "info", 2500);
  }
  TN.on("translator.barCorrect", function () { return setCorrect(!config.autocorrect); });
  TN.on("translator.dialogCorrect", function (box) { return setCorrect(box.checked); });
  TN.on("translator.barClear", function (element) { letGo(element.closest("[data-answer-bar]")); });
  ready.then(function () {
    if (!config) return;
    const last = store.get("tiknova_answer_language", "");
    $$("[data-answer-bar]").forEach(function (bar) { setHTML(part(bar, "language"), html`<option value="">Language…</option>${options(last)}`); });
    paintBars();
  });

  // ── Answering in a dialog ("say something to everyone" on the Translator tab) ──
  let answerTo = { username: "", nickname: "" };
  TN.on("translator.reply", async function (button) {
    await ready;
    const row = button.closest("[data-chat-id]");
    const bar = row && !button.dataset.free ? $("[data-answer-bar]", row.closest("[data-section]")) : null;
    if (bar) return pick(row, bar);                         // where a bar sits under the chat, it answers; no dialog
    answerTo = row && !button.dataset.free ? { username: row.dataset.user || "", nickname: row.dataset.name || row.dataset.user || "" } : { username: "", nickname: "" };
    const original = row && !button.dataset.free ? ($("[data-chat-text]", row) || {}).textContent || "" : "";
    const translation = row && !button.dataset.free && $("[data-translation]", row) ? $("[data-translation]", row).lastChild.textContent : "";
    let language = (row && !button.dataset.free && row.dataset.language) || "";
    if (!language && answerTo.username) language = (await api("/api/translate/language?username=" + encodeURIComponent(answerTo.username), { quiet: true })).language;
    $("#reply-title").textContent = answerTo.nickname ? TN.t("Answer {0}", [answerTo.nickname]) : "Say something to your viewers";
    $("#reply-message").classList.toggle("hidden", !original);
    $("#reply-original").textContent = original;
    $("#reply-translation").textContent = translation;
    $("#reply-translation").classList.toggle("hidden", !translation);
    setHTML("#reply-language", html`<option value="">Choose a language…</option>${options(language)}`);
    $("#reply-language").value = language && languages.some(function (l) { return l.code === language; }) ? language : "";
    $("#reply-text").value = "";
    $("#reply-text").placeholder = TN.t("Type your answer in {0}…", [TN.t(config.my_language_name)]);
    $("#reply-result").classList.add("hidden");
    $("#reply-does").textContent = whatHappens();
    $("#reply-correct").checked = config.autocorrect;
    TN.modal.open("reply-modal");
    $("#reply-text").focus();
  });
  async function answer(preview) {
    const text = $("#reply-text").value.trim(), language = $("#reply-language").value;
    if (!text) { TN.toast("Type your answer first.", "error"); return; }
    if (!language) { TN.toast("Choose the language to answer in.", "error"); return; }
    const box = $("#reply-result");
    const result = preview ? await post("/api/translate", { text: text, target: language, mine: true })
      : (await post("/api/translate/reply", { text: text, username: answerTo.username, language: language })).reply;
    const untouched = $("#reply-text").value.trim() === text;           // or did the streamer type on meanwhile?
    if (preview && result.corrected && untouched) $("#reply-text").value = result.corrected;
    $("#reply-fixed-text").textContent = result.corrected;
    $("#reply-fixed").classList.toggle("hidden", !result.corrected);
    $("#reply-said-label").textContent = TN.t(preview ? "In {0} that is" : "Said in {0}", [TN.t(nameOf(language))]);
    $("#reply-said").textContent = result.translated;
    $("#reply-note").textContent = result.note || "";
    box.classList.remove("hidden");
    if (!preview) { if (untouched) $("#reply-text").value = ""; $("#reply-text").focus(); }
  }
  TN.on("translator.answer", function () { return answer(false); });
  TN.on("translator.preview", function () { return answer(true); });
  // Enter says it, Shift+Enter makes a new line.
  $("#reply-text").addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); answer(false).catch(function () {}); }
  });
})();
