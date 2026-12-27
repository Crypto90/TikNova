/* What the page of a game and the window around it say to each other on Windows (windows/GameWindow.cs), in plain words. So the
   stream bar over the game and the control panel beside it (tiknova/cockpit.py) can come and go, and the game knows nothing of them.

   The page says "here" once it can listen, and "panel" when the round button above the one for fullscreen is pressed. The window says
     with <button 0/1> <bar 0/1> <lent 0/1> <key 0/1>     whether that button belongs there, whether the bar lies over the picture, whether the
                                                          automatic mode has the wheel for as long as the panel is open, and whether F8 opens it, too
     levels                                               open your list of levels
   In every other window, in a browser and in OBS nobody answers, and everything stays as it is.

   DRIVE.setup({ label: "Control panel (F8)", plain: "Control panel", lent(on) {}, levels() {} }) goes after PLAY.setup. */
(function () {
  "use strict";
  const DRIVE = {
    /** The panel is open: the automatic mode has the wheel, whatever the streamer has switched on in the game. */
    lent: false,
    setup(options) {
      const window_ = PLAY.own && window.chrome && window.chrome.webview;
      if (!window_) return;
      let button = null;
      const wanted = function (there, key) {
        if (there && !button) button = PLAY.round({ id: "play-panel", above: true, press: function () { window_.postMessage("panel"); },
          // Our own drawing: the game on the left, and the panel with its rows beside it.
          picture: '<rect x="3" y="5" width="18" height="14" rx="2.200" fill="none" stroke="currentColor" stroke-width="2.200"/><path d="M10 5v14M13.500 9.500h4M13.500 14.500h4" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>' });
        if (!button) return;
        button.hidden = !there;
        PLAY.named(button, key ? options.label : options.plain);
      };
      window_.addEventListener("message", function (event) {
        const words = String(event.data).split(" ");
        if (words[0] === "levels" && options.levels) options.levels();
        if (words[0] !== "with") return;
        wanted(words[1] === "1", words[4] !== "0");
        document.body.classList.toggle("sb-low", words[2] === "1");
        const lent = words[3] === "1";
        if (DRIVE.lent === lent) return;
        DRIVE.lent = lent;
        if (options.lent) options.lent(lent);
      });
      window_.postMessage("here");
    },
  };
  window.DRIVE = DRIVE;
})();
