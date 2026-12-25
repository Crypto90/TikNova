/* Text-to-Speech tab. Every change is saved at once. */
"use strict";
(function () {
  const { $, html, raw, setHTML, api, post } = TN;
  let voices = [], selected = "", last = null;                // last: the settings as they are on the server

  // The services name a language in English. It is found, and shown, in the language of the app, and found by its own name too.
  const NAMES = {};
  function languageName(locale, shownIn) {
    try { return new Intl.DisplayNames([shownIn], { type: "language" }).of(locale) || locale; } catch (error) { return locale; }
  }
  function names(locale) {
    return NAMES[locale] = NAMES[locale] || { shown: languageName(locale, TN.lang), all: [TN.lang, "en", locale].map(function (lang) { return languageName(locale, lang); }).join(" ") };
  }
  const plain = function (text) { return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""); };                  // francais finds Français
  function label(v) { return v.group === "Microsoft" ? v.label.split(" - ")[0] + " · " + names(v.locale).shown : v.label; }

  function paintVoices() {
    const term = plain($("#tts-voice-search").value.trim());
    const list = voices.filter(function (v) { return !term || plain(v.label + " " + v.locale + " " + v.group + " " + names(v.locale).all).includes(term) || v.id === selected; });
    const groups = {};
    list.forEach(function (v) { (groups[v.group] = groups[v.group] || []).push(v); });
    setHTML("#tts-voice", html`${Object.keys(groups).map(function (group) {
      return html`<optgroup label="${group === "Microsoft" ? "Microsoft voices" : "TikTok voices · " + group}">${groups[group].map(function (v) {
        return html`<option value="${v.id}" ${v.id === selected ? raw("selected") : ""}>${label(v)}</option>`; })}</optgroup>`; })}`);
  }
  async function load() {
    const [config, voiceData] = await Promise.all([api("/api/tts/config"), voices.length ? { voices: voices } : api("/api/tts/voices")]);
    voices = voiceData.voices;
    selected = config.config.voice;
    last = config.config;
    $("#tts-enabled").checked = config.config.enabled;
    TN.form.fill("#tts-form", Object.assign({}, config.config, { filter_words: (config.config.filter_words || []).join("\n") }));
    TN.fanField("#tts-fan-field");
    $("#tts-volume-value").textContent = config.config.volume;
    $("#tts-rate-value").textContent = (config.config.rate > 0 ? "+" : "") + config.config.rate;
    $("#tts-pitch-value").textContent = (config.config.pitch > 0 ? "+" : "") + config.config.pitch;
    paintVoices();
    setHTML("#tts-user-voice", html`${voices.map(function (v) { return html`<option value="${v.id}">${label(v)}</option>`; })}`);
    await Promise.all([loadUsers(), loadLog()]);
  }
  function voiceName(id) { const voice = voices.find(function (v) { return v.id === id; }); return voice ? label(voice) : id; }
  function paintUsers(users) {
    setHTML("#tts-users", users.length ? html`${users.map(function (u) {
      return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg odd:bg-gray-800/40" data-user="${u.username}"><span class="font-bold text-white truncate flex-1">@${u.username}</span>
        ${u.blocked ? html`<span class="tn-badge bg-red-500/20 text-red-300">no speech</span>` : html`<span class="text-gray-400 truncate">${voiceName(u.voice)}</span>`}
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="tts.userDrop" title="Back to the normal settings"><i class="fa-solid fa-xmark"></i></button></div>`; })}`
      : html`<p class="tn-hint">Nobody has an own voice or a ban yet.</p>`);
  }
  async function loadUsers() { paintUsers((await api("/api/tts/users")).users); }
  async function loadLog() {
    const log = (await api("/api/tts/log")).log;
    setHTML("#tts-log", log.length ? html`${log.map(function (entry) {
      const tone = entry.read ? "bg-emerald-500/20 text-emerald-300" : entry.read === null ? "bg-gray-800 text-gray-400" : "bg-amber-500/20 text-amber-300";
      return html`<div class="px-2 py-1.5 rounded-lg odd:bg-gray-800/40"><div class="flex items-center gap-2"><span class="font-bold text-white truncate">${entry.nickname}</span>
        <span class="tn-badge ${tone} ml-auto shrink-0">${entry.status}</span></div>
        <div class="text-gray-400 truncate">${entry.text}</div></div>`; })}` : html`<p class="tn-hint">No chat message has reached text-to-speech yet.</p>`);
  }
  async function saveUser(blocked) {
    const username = $("#tts-user-name").value.trim().replace(/^@/, "");
    if (!username) { TN.toast("Enter the viewer's TikTok username first.", "error"); return; }
    paintUsers((await post("/api/tts/users", { username: username, voice: blocked ? "" : $("#tts-user-voice").value, blocked: blocked })).users);
    $("#tts-user-name").value = "";
  }
  TN.tab("tts", { show: load });
  // Changed on a phone (the Companion) while this tab is open: only what is new is written into the fields, so nothing that is being typed is lost.
  TN.socket.on("tts_config", function (next) {
    const news = Object.fromEntries(Object.entries(next).filter(function (entry) { return !last || JSON.stringify(last[entry[0]]) !== JSON.stringify(entry[1]); }));
    last = next;
    delete news.filter_words;
    if ($("#section-tts").classList.contains("hidden") || !voices.length) return;
    if ("enabled" in news) $("#tts-enabled").checked = news.enabled;
    if ("volume" in news) $("#tts-volume-value").textContent = news.volume;
    TN.form.fill("#tts-form", news);
    TN.fanField("#tts-fan-field");
    if ("voice" in news && news.voice !== selected) { selected = news.voice; paintVoices(); }
  });
  TN.on("tts.filter", TN.debounce(paintVoices, 150));
  TN.on("tts.volume", function (input) { $("#tts-volume-value").textContent = input.value; });
  TN.on("tts.slider", function (input) { $("#" + input.id + "-value").textContent = (Number(input.value) > 0 ? "+" : "") + input.value; });
  TN.on("tts.userSave", function () { return saveUser(false); });
  TN.on("tts.userBlock", function () { return saveUser(true); });
  TN.on("tts.userDrop", async function (button) { paintUsers((await post("/api/tts/users", { username: button.closest("[data-user]").dataset.user, remove: true })).users); });
  TN.on("tts.log", loadLog);
  TN.on("tts.save", async function () {
    TN.fanField("#tts-fan-field");
    const data = TN.form.read("#tts-form");
    data.enabled = $("#tts-enabled").checked;
    if (data.voice) selected = data.voice; else delete data.voice;
    await post("/api/tts/config", data);
  });
  async function test(onStream) {
    const text = $("#tts-test-text").value.trim();
    const result = await post("/api/tts/speak", { text: text, voice: selected, volume: Number($("#tts-volume").value), on_stream: onStream,
      rate: Number($("#tts-rate").value), pitch: Number($("#tts-pitch").value) });
    if (!onStream) TN.play(result.url, Number($("#tts-volume").value) / 100);
  }
  TN.on("tts.test", function () { return test(false); });
  $("#tts-test-text").addEventListener("keydown", function (event) {      // written or spoken, Enter says it on stream
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;      // 229: Safari, while a word is being chosen
    event.preventDefault();
    if (!event.repeat && $("#tts-test-text").value.trim()) test(true).catch(function () {});
  });
  TN.on("tts.testStream", function () { return test(true); });

  // The button beside a chat message (moderation.js). In which language it is read, the settings say.
  let read = 0;
  TN.on("tts.readMessage", async function (button) {
    if (Date.now() - read < 1500) return;                   // a double click does not want to hear it twice
    read = Date.now();
    try { await post("/api/tts/message", { id: Number(button.closest("[data-chat-id]").dataset.chatId) }); } catch (error) { read = 0; throw error; }
    TN.toast("It is read out on the stream.", "success", 2500);
  });
})();
