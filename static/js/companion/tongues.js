/* What the areas Chat, Translator and Text-to-Speech of the Companion share: the languages TikNova knows, the settings about them on the
   computer, and its voices (tiknova/translate.py, tiknova/tts.py). */
(function () {
  "use strict";
  const say = TN.say, watchers = [], ZONES = { "zh-CN": "zh-cn", "zh-TW": "zh-tw", no: "nb", tl: "fil" };      // where the voices call a language by another name
  const T = CP.tongues = { config: null, all: [], voices: null };
  const tell = function () { if (T.config) watchers.forEach(function (run) { run(); }); };      // the voices may be here before the settings are
  /** run() is called whenever a setting changed, here or on the computer. */
  T.watch = function (run) { watchers.push(run); };
  T.mine = function () { return T.config ? T.config.my_language : ""; };
  T.known = function (code) { return T.all.some(function (one) { return one.code === code; }); };
  /** The name of a language, in the language of the page. Chat knows more of them than the translator offers. */
  T.name = function (code) { const one = T.all.find(function (each) { return each.code === code; }); return one ? say(one.name) : T.called(code); };
  /** All of them for CP.select, in the order of their names here. */
  T.list = function () { return T.all.map(function (one) { return [one.code, say(one.name)]; }).sort(function (a, b) { return a[1].localeCompare(b[1], window.TN_LANG || "en"); }); };
  /** Change settings of the computer. It shows at once, and goes back if it fails. */
  T.set = async function (fields) {
    const before = T.config;
    T.config = Object.assign({}, before, fields);
    tell();
    const result = await CP.post("/api/translate/config", fields);
    if (result.success === false) { Object.keys(fields).forEach(function (name) { T.config[name] = before[name]; }); tell(); }
    return result;
  };
  /** A switch for one of them, with its words. */
  T.toggle = function (name, label, hint) {
    const node = CP.toggle(label, false, function (on) { return T.set({ [name]: on }); }, hint);
    T.watch(function () { node.set(Boolean(T.config[name])); });
    return node;
  };

  // ── Voices ───────────────────────────────────────────────────────────────
  let asked = null;
  /** There are hundreds, and the computer asks a service for them: only an area that shows them calls this. */
  T.hear = function () {
    if (!asked) asked = CP.get("/api/tts/voices").then(function (data) { if (data.success === false || !data.voices.length) { asked = null; return; } T.voices = data.voices; tell(); });
    return asked;
  };
  const names = new Map();
  /** What the device calls a language and its country: "de-AT" is "Austrian German". */
  T.called = function (locale) {
    if (!names.has(locale)) { let name = locale; try { name = new Intl.DisplayNames([window.TN_LANG || "en"], { type: "language" }).of(locale) || locale; } catch (error) { /* an old browser */ } names.set(locale, name); }
    return names.get(locale);
  };
  T.voiceName = function (voice) { return voice.group === "Microsoft" ? voice.label.split(" - ")[0] + " · " + T.called(voice.locale) : voice.label; };
  /** The voices that speak a language, given as "de", "de-AT" or as the translator calls it. */
  T.speaking = function (code) {
    const wanted = (ZONES[code] || code || "").toLowerCase();
    return (T.voices || []).filter(function (voice) { const locale = voice.locale.toLowerCase(); return locale === wanted || locale.startsWith(wanted + "-"); });
  };

  TN.sync(async function () {
    const data = await CP.get("/api/translate/config");
    if (data.success === false) return;
    T.all = data.languages;
    T.config = data.config;
    tell();
  });
  TN.on("translation_config", function (next) { T.config = next; tell(); });
})();
