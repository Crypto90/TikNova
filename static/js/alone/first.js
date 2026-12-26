/* The first page on a phone (/index.html, made by scripts/phone.py): it finds the language, sees whether the device can draw the game at all, and
   goes on to the game that was played last. Written so that an old browser can read it, too: it is the one that has to be told. */
(function () {
  "use strict";
  var INFO = window.PHONE_INFO, START = window.SHELL_START || { kept: {} }, LEAST_MB = 1700;
  var kept = function (name) { try { return JSON.parse(START.kept[name] || "{}") || {}; } catch (error) { return {}; } };
  var codes = INFO.languages.map(function (one) { return one.code; });
  /** The same choice as _system_language in tiknova/i18n.py. */
  var language = function (chosen, tag) {
    if (chosen && codes.indexOf(chosen) >= 0) return chosen;
    tag = String(tag || "").replace(/_/g, "-").toLowerCase();
    var first = tag.split("-")[0], find = function (wanted) { return codes.filter(function (code) { return code.toLowerCase() === wanted; })[0]; };
    if (find(tag) || find(first)) return find(tag) || find(first);
    if (first === "zh") return /tw|hk|mo|hant/.test(tag) ? "zh-TW" : "zh-CN";
    return first === "fil" || first === "tl" ? "tl" : "en";
  };
  var code = language(kept("ui").language, START.tag), world = kept("start").world === "shine" ? "shine" : "home", words = INFO.first[code] || INFO.first.en;
  var on = function () { location.replace("/" + code + "/" + world + ".html"); };
  var draws = function () { try { return !!document.createElement("canvas").getContext("webgl2"); } catch (error) { return false; } };
  var modern = window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports("importmap") && Object.hasOwn && window.CSS && CSS.supports("overflow", "clip") && CSS.supports("selector(:has(a))");
  var tell = function (title, text, way) {
    document.documentElement.lang = code; document.querySelector("h1").textContent = title; document.querySelector("p").textContent = text;
    var button = document.querySelector("button"); button.hidden = !way; button.textContent = words.on; button.onclick = on; document.body.className = "told"; if (way) button.focus();
  };
  if (!modern) tell(words.old, words.update, false);
  else if (!draws()) tell(words.none, words.draw, false);
  else if (START.fell) tell(words.fell, words.simpler, true);
  else if (START.memory && START.memory < LEAST_MB) tell(words.small, words.memory, true);
  else on();
  window.FIRST = { language: language };
  window.SHELL = { answer: function () {}, hear: function () {} };
})();
