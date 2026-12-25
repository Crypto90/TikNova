/* The Companion: keeps the screen of the device on.

   Browsers have a wish for that (navigator.wakeLock), but only for pages that come over https. This one comes from the
   computer in the same Wi-Fi, so it does what a film does: it plays one. What each engine asks for was looked up in its
   source and measured (December 2026):

   * Safari, and with it every browser on an iPhone or iPad: the film has to have a sound track, must not be muted, and must
     not have the attribute `loop`. So this film has a silent track, and is put back before its end instead. The kind
     "ambient" lets the music of other apps go on beside it.
   * Chrome and its relatives: the film may be muted, but at least a fifth of the page has to be covered by it. So it lies
     behind everything, over the whole page, almost clear.

   A film starts only after somebody has touched the page, so the first touch anywhere starts it. */
(function () {
  "use strict";
  const say = TN.say, agent = navigator.userAgent;
  const webkit = /AppleWebKit/.test(agent) && !/Chrome|Chromium|Android/.test(agent);
  let film = null, lock = null, refused = false;

  function make() {
    film = document.createElement("video");
    film.id = "awake";
    film.src = "/static/img/companion/awake.mp4";
    film.preload = "auto";
    film.playsInline = true;
    film.setAttribute("playsinline", "");
    film.setAttribute("aria-hidden", "true");
    film.tabIndex = -1;
    film.disableRemotePlayback = true;
    if (webkit) {
      try { navigator.audioSession.type = "ambient"; } catch (error) { /* before Safari 16.4 */ }
      film.addEventListener("timeupdate", function () { if (film.duration && film.currentTime > film.duration - 4) film.currentTime = 0.1; });
      film.addEventListener("ended", function () { film.currentTime = 0; start(); });
    } else { film.muted = true; film.loop = true; }
    film.addEventListener("play", tell);
    film.addEventListener("playing", tell);
    film.addEventListener("pause", tell);
    document.body.prepend(film);
  }
  async function start() {
    if (!CP.kept.awake || document.hidden) return;
    if (navigator.wakeLock) {
      try { if (!lock || lock.released) lock = await navigator.wakeLock.request("screen"); tell(); return; } catch (error) { /* then the film */ }
    }
    if (!film) make();
    if (!film.paused) return;
    try { await film.play(); refused = false; } catch (error) { refused = error.name !== "NotAllowedError" && error.name !== "AbortError"; }
    tell();
  }
  function stop() { if (film) film.pause(); if (lock) { lock.release().catch(function () {}); lock = null; } tell(); }
  function tell() { if (CP.awake.told) CP.awake.told(); }
  const on = function () { return Boolean((lock && !lock.released) || (film && !film.paused)); };

  const settings = /iPhone|iPod/.test(agent) || (webkit && navigator.maxTouchPoints > 1) ? "apple" : /Android/.test(agent) ? "android" : "";
  CP.awake = {
    on: on, told: null,
    change: function () { if (CP.kept.awake) start(); else stop(); },
    /** How it stands, in words, with the way to do it in the device's own settings: that one always works. */
    word: function () {
      if (!CP.kept.awake) return say("The screen goes dark as the settings of this device say.");
      const own = settings === "apple" ? say("If it goes dark all the same: Settings, Display & Brightness, Auto-Lock, Never.") : settings === "android" ? say("If it goes dark all the same: Settings, Display, Screen timeout, the longest time.") : "";
      return (on() ? say("The screen stays on while this page is open. Keep the device on its charger.") : refused ? say("This browser does not allow it.") : say("Touch the page once, then it stays on.")) + (own ? " " + own : "");
    },
  };
  ["pointerup", "touchend", "click"].forEach(function (kind) { document.addEventListener(kind, function () { if (CP.kept.awake && !on()) start(); }, { passive: true, capture: true }); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) start(); });      // the system stops it when the page goes out of sight
})();
