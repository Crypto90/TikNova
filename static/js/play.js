/* What the page of a game the streamer plays shares: the way to play it big.

   PLAY.setup({ game: "lamp", label: "Fullscreen (F)" }) puts a small button at the right edge that
   switches to fullscreen and back, and lets the F key do the same. The button shows while the mouse moves and
   fades when it rests, so it is not part of the picture on stream. In the dashboard's preview and in an OBS
   browser source there is nothing to make bigger, so there is no button there.

   PLAY.round({ id, label, picture, press, above }) makes such a button, and all of them come and go together (drive.js has another one).

   In a window of the app (the link carries ?app=1) the window itself goes fullscreen; in a browser the page does. */
(function () {
  "use strict";
  const buttons = [];
  let rest = 0;
  const wake = function () {
    buttons.forEach(function (button) { button.style.opacity = "1"; });
    clearTimeout(rest);
    rest = setTimeout(function () { buttons.forEach(function (button) { button.style.opacity = "0"; }); }, 2200);
  };
  const PLAY = {
    /** Can this page be made bigger by the streamer? Not in a preview frame and not inside OBS. */
    own: !TN.preview && window.self === window.top && !window.obsstudio,
    named(button, label) { button.title = label; button.setAttribute("aria-label", label); },
    round(options) {
      const button = document.createElement("button");
      button.type = "button";
      button.id = options.id;
      if (options.label) PLAY.named(button, options.label);
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + options.picture + "</svg>";
      button.style.cssText = "position:fixed;right:.5rem;top:50%;margin-top:" + (options.above ? "-3.5rem" : "-1.05rem") + ";z-index:50;width:2.1rem;height:2.1rem;padding:.45rem;border:0;border-radius:.6rem;color:#e5ecff;background:rgba(5,9,23,.72);box-shadow:inset 0 0 0 1px rgba(129,140,248,.55);cursor:pointer;opacity:0;transition:opacity .35s";
      button.addEventListener("click", function () { options.press(); button.blur(); });
      if (!buttons.length) window.addEventListener("mousemove", wake);
      buttons.push(button);
      document.body.appendChild(button);
      wake();
      return button;
    },
    setup(options) {
      if (!PLAY.own) return;
      const toggle = function () {
        if (TN.params.has("app")) {
          fetch("/api/play/fullscreen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game: options.game }) }).catch(function () { /* the window stays as it is */ });
        } else if (document.fullscreenElement) document.exitFullscreen();
        else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () { /* the browser said no */ });
      };
      // Our own drawing: four corners that point outwards.
      PLAY.round({ id: "play-full", label: options.label, press: toggle, picture: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>' });
      window.addEventListener("keydown", function (event) {
        if (event.code === "KeyF" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) { event.preventDefault(); toggle(); }
      });
    },
  };
  window.PLAY = PLAY;
})();
