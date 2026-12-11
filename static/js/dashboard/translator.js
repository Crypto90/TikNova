/* Translator tab. Remembers the languages and one voice per target language. */
"use strict";
(function () {
  const { $, html, raw, setHTML, api, post } = TN;
  const LANGUAGES = { en: "English", de: "German", fr: "French", es: "Spanish", pt: "Portuguese", it: "Italian", nl: "Dutch", pl: "Polish", tr: "Turkish",
    ru: "Russian", uk: "Ukrainian", ar: "Arabic", hi: "Hindi", id: "Indonesian", ms: "Malay", th: "Thai", vi: "Vietnamese", tl: "Filipino",
    ja: "Japanese", ko: "Korean", "zh-CN": "Chinese (simplified)", "zh-TW": "Chinese (traditional)", sv: "Swedish", da: "Danish", no: "Norwegian",
    fi: "Finnish", cs: "Czech", el: "Greek", ro: "Romanian", hu: "Hungarian", he: "Hebrew" };
  const VOICE_LOCALE = { "zh-CN": "zh-cn", "zh-TW": "zh-tw", no: "nb", tl: "fil", he: "he" };
  let voices = [];
  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (error) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* private mode */ } },
  };
  function paintVoices() {
    const target = $("#trans-target").value, prefix = (VOICE_LOCALE[target] || target).toLowerCase();
    const list = voices.filter(function (v) { return v.locale.toLowerCase().startsWith(prefix); });
    const wanted = store.get("tiknova_trans_voices", {})[target];
    setHTML("#trans-voice", list.length ? html`${list.map(function (v) {
      return html`<option value="${v.id}" ${v.id === wanted ? raw("selected") : ""}>${v.label}${v.group === "Microsoft" ? " · " + v.locale : ""}</option>`; })}`
      : html`<option value="">No voice for this language</option>`);
  }
  TN.tab("translator", {
    async init() {
      const options = Object.keys(LANGUAGES).map(function (code) { return html`<option value="${code}">${LANGUAGES[code]}</option>`; });
      setHTML("#trans-source", html`<option value="auto">Detect automatically</option>${options}`);
      setHTML("#trans-target", html`${options}`);
      const saved = store.get("tiknova_trans", {});
      $("#trans-source").value = saved.source || "auto";
      $("#trans-target").value = saved.target || "en";
      voices = (await api("/api/tts/voices")).voices;
      paintVoices();
    },
  });
  const remember = function () { store.set("tiknova_trans", { source: $("#trans-source").value, target: $("#trans-target").value }); };
  TN.on("translator.remember", remember);
  TN.on("translator.target", function () { remember(); paintVoices(); });
  TN.on("translator.voice", function (select) { const all = store.get("tiknova_trans_voices", {}); all[$("#trans-target").value] = select.value; store.set("tiknova_trans_voices", all); });
  TN.on("translator.translate", async function () {
    const text = $("#trans-text").value.trim();
    if (!text) { TN.toast("Type something to translate first.", "error"); return; }
    const button = $("#trans-go");
    button.disabled = true;
    try { $("#trans-result").value = (await post("/api/translate", { text: text, source: $("#trans-source").value, target: $("#trans-target").value })).translated; }
    finally { button.disabled = false; }
  });
  TN.on("translator.clear", function () { $("#trans-text").value = ""; $("#trans-result").value = ""; $("#trans-text").focus(); });
  TN.on("translator.copy", function () { return $("#trans-result").value ? TN.copy($("#trans-result").value) : null; });
  TN.on("translator.speak", async function (button) {
    const text = $("#trans-result").value.trim() || $("#trans-text").value.trim();
    const voice = $("#trans-voice").value;
    if (!text) { TN.toast("There is nothing to read yet.", "error"); return; }
    if (!voice) { TN.toast("There is no voice for this language.", "error"); return; }
    const onStream = button.dataset.where === "stream";
    const result = await post("/api/tts/speak", { text: text, voice: voice, on_stream: onStream });
    if (!onStream) TN.play(result.url, 1);
  });
})();
