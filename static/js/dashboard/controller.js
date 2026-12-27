/* The controller card of the 3D Games tab: whether controllers are used at all, how they feel, which one is there, and a few things to feel
   before a game is open. The same script and table as in the game (static/js/pad.js, static/js/games/home_feel.js) make it shake, so what is
   felt here is what is felt there. It looks for controllers only while the tab is open. */
"use strict";
(function () {
  const { $, api, post } = TN;
  const GROUNDS = { coins: "home-coins", snow: "home-snow", popcorn: "home-crunch" }, LASTS = { coins: 1800, snow: 1800, popcorn: 1800, bin: 2600, thunder: 900, tornado: 2600 };
  let pad = null, feel = null, sample = 0, open = false;

  function paint() {
    const card = $("#controller"), config = pad.config, it = pad.pad, lost = pad.state.library === null, badge = $("#controller-state");
    TN.form.fill(card, config);
    $("#controller-more").classList.toggle("hidden", !config.on);
    badge.textContent = !config.on ? TN.t("switched off") : it ? TN.t("connected") : TN.t("none found");
    badge.className = "tn-badge " + (config.on && it ? "bg-emerald-500/20 text-emerald-300" : "");
    const words = it ? [it.name, it.link === "cable" ? TN.t("by cable") : it.link === "wireless" ? TN.t("wireless") : "", it.battery === null ? "" : TN.t("battery {0} %", [it.battery]), it.shakes ? TN.t("vibration") : TN.t("no vibration"),
      it.heavy ? TN.t("triggers that push back") : it.trigger_shakes ? TN.t("vibration in the triggers") : "", it.via === "browser" ? TN.t("through the browser") : ""].filter(Boolean).join(" · ")
      : pad.state.refused ? TN.t("A controller is connected, but this computer does not let TikNova use it. Close other programs that use it, or plug it in again.")
      : lost ? TN.t("Only the browser's simple controller support is available here. Press a button on the controller so that the browser finds it.")
      : TN.t("No controller found yet. Plug one in or switch it on; it appears here by itself.");
    $("#controller-pad").textContent = words;
    // In the banner of every game: what there is to feel, and once a controller is there, which one it is
    document.querySelectorAll("[data-controller-words]").forEach(function (one) {
      one.textContent = config.on && it ? it.name + " · " + TN.t("connected") : TN.t("With a controller you feel every floor, best of all with a DualSense");
      one.toggleAttribute("data-notranslate", !!(config.on && it));
    });
  }
  /** What a moment of the game feels like, without the game. */
  function play(name) {
    const mine = ++sample, began = performance.now(); let before = began, way = 0, pressed = false;
    feel.stop();
    if (name === "thunder") feel.hit("home-thunder", {}, 1);
    if (name === "tornado") feel.event("tornado", 1);
    const turn = function () {
      const now = performance.now(), age = now - began, dt = Math.min(0.05, Math.max(0.001, (now - before) / 1000)), ground = GROUNDS[name]; before = now;
      if (mine !== sample) return;
      if (age > LASTS[name]) { feel.stop(); return; }
      way += 3.4 * dt; if (ground) feel.run(ground, 1);
      if (name === "bin" && age > 2100 && !pressed) { pressed = true; feel.press(); }
      feel.step(now, dt, { playing: true, x: way, z: 0, moves: ground ? 0.8 : 0, throttle: 1, work: ground ? 0.7 : 0, wet: 0, held: name === "bin" && !pressed ? Math.min(1, age / 1900) : 0, jam: false, turbo: false, twist: name === "tornado", quake: false, veil: 0, gust: 0, party: 0, wild: 0, light: null });
      requestAnimationFrame(turn);
    };
    turn();
  }

  TN.controller = {
    async show() {
      open = true;
      const told = await api("/api/controller");
      if (!pad) {
        pad = PAD.open({ say: function (what, data) { TN.socket.volatile.emit(what, data); }, hear: function (what, run) { TN.socket.on(what, run); }, table: HOME.FEEL, config: told.config, asleep: true, always: true });
        feel = HOME.feel(pad);
        pad.changed(paint);
      }
      pad.awake(open);
    },
    hide() { open = false; if (pad) { sample += 1; pad.awake(false); } },
  };
  TN.on("controller.card", function () { $("#controller").scrollIntoView({ behavior: "smooth", block: "start" }); });
  TN.on("controller.config", async function () { await post("/api/controller/config", TN.form.read($("#controller"))); });      // every page hears of it, this one too (pad_state)
  TN.on("controller.sample", function (button) {
    if (!pad.pad) { TN.toast("No controller found yet. Plug one in or switch it on; it appears here by itself.", "info"); return; }
    if (pad.config.feel === "off" && button.dataset.sample !== "bin") { TN.toast("The vibration is switched off.", "info"); return; }
    play(button.dataset.sample);
  });
})();
