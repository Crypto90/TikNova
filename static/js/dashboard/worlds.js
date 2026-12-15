/* 3D Games tab: the full 3D games the streamer plays (tiknova/hosted.py). Every game answers /api/<game>,
   /api/<game>/config and /api/<game>/<action> and is started in a window of its own through /api/play/open, so
   the tab handles all of them the same way; a game only adds its panel in the page (the `world` macro). */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, overlayUrl, avatar } = TN;
  const WORLDS = ["shine"];                                     // a new 3D game is added here and gets a panel in worlds.html
  const VIEWERS = [["luna", "Luna"], ["max", "Max"], ["mia", "Mia"], ["yuki", "Yuki"], ["sunny", "Sunny"], ["jonas", "Jonas"], ["amira", "Amira"], ["pixel_pete", "Pixel Pete"]];
  const ASK = {
    reset: { title: "Start a new season?", message: "The game goes back to round one and forgets its fastest round. Coins that viewers earned stay with them.", confirmText: "New season" },
    new: { title: "Start a new round?", message: "Everything is dirty again and the round that is running does not count.", confirmText: "New round", danger: false },
  };
  const known = {};                                             // per game: its settings as stored
  let current = WORLDS[0], turn = 0;
  const panel = function (id) { return $('[data-world="' + id + '"]'); };
  const worldOf = function (element) { return element.closest("[data-world]").dataset.world; };

  function apply(id, result) {
    const box = panel(id), state = result.state, badge = $("[data-world-state]", box);
    const mood = state.phase === "won" ? ["won", TN.t("round won")] : !state.enabled ? ["off", TN.t("paused")] : state.open ? ["live", TN.t("playing")] : ["idle", TN.t("not open")];
    if (result.config) known[id] = result.config;
    badge.textContent = mood[1];
    badge.className = "tn-badge " + ({ live: "bg-emerald-500/20 text-emerald-300", won: "bg-amber-500/20 text-amber-300" }[mood[0]] || "");
    $("[data-world-enabled]", box).checked = state.enabled;
    $("[data-world-round]", box).textContent = fmt.num(state.round);
    $("[data-world-dirt]", box).textContent = state.total ? fmt.num(state.dirt) : "–";
    $("[data-world-time]", box).textContent = state.total ? fmt.duration(state.elapsed) : "–";
    $("[data-world-record]", box).textContent = state.record ? fmt.duration(state.record) : "–";
    $("[data-world-bar]", box).style.width = (state.total ? Math.max(0, 1 - state.dirt / state.total) * 100 : 0).toFixed(1) + "%";
    $("[data-world-note]", box).textContent = !state.enabled ? TN.t("The game is switched off. Switch it on, then open it with a Play button.")
      : !state.open ? TN.t("The game is not open. Open it with a Play button; gifts only count while it is open.")
      : TN.t("{0} viewers have helped in this round. The pulse is {1}.", [fmt.num(state.helpers), state.ready ? TN.t("charged") : Math.round(state.meter * 100) + "%"]);
    const worst = state.worst[0];
    setHTML($("[data-world-helpers]", box), html`${state.top.map(function (person, index) {
      return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-500 font-bold">${index + 1}</span>${avatar(person.avatar_url, person.nickname, 24)}
        <span class="font-bold text-white truncate flex-1">${person.nickname}</span><span class="text-amber-300 font-bold tabular-nums">${TN.t("{0} cleaned", [fmt.num(person.cleaned)])}</span></div>`; })}${worst ? html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg"><span class="w-5"></span>${avatar(worst.avatar_url, worst.nickname, 24)}
        <span class="font-bold text-white truncate flex-1">${worst.nickname}</span><span class="text-rose-300 font-bold tabular-nums">${TN.t("{0} made dirty", [fmt.num(worst.dirtied)])}</span></div>` : ""}`);
  }
  function fill(id) {
    const box = panel(id);
    TN.form.fill($("[data-world-form]", box), known[id]);
    $("[data-world-volume]", box).textContent = known[id].volume;
  }
  async function pick(id) {
    current = id;
    try { localStorage.setItem("tiknova_world", id); } catch (error) { /* private mode */ }
    WORLDS.forEach(function (game) { panel(game).classList.toggle("hidden", game !== id); });
    $$("#worlds-picker [data-game]").forEach(function (button) {
      button.classList.toggle("tn-btn-primary", button.dataset.game === id);
      button.classList.toggle("tn-btn-ghost", button.dataset.game !== id);
    });
    $$("[data-world-art]", panel(id)).forEach(function (place) { if (!place.childElementCount) setHTML(place, html`${raw(ART.svg(place.dataset.worldArt, 32))}`); });      // our own drawings (static/js/art.js)
    $("[data-world-url]", panel(id)).value = overlayUrl("/overlay/" + id);
    apply(id, await api("/api/" + id));
    fill(id);
  }

  TN.tab("worlds", {
    init() {
      try { current = WORLDS.includes(localStorage.getItem("tiknova_world")) ? localStorage.getItem("tiknova_world") : current; } catch (error) { /* private mode */ }
      WORLDS.forEach(function (id) { TN.socket.on(id + "_updated", function (data) { if (known[id]) apply(id, { state: data.state }); }); });
    },
    show() { return pick(current); },
  });
  TN.on("worlds.pick", function (button) { return pick(button.dataset.game); });
  TN.on("worlds.config", async function (input) {
    const id = worldOf(input);
    if (!known[id]) return;
    try { apply(id, await post("/api/" + id + "/config", TN.form.read($("[data-world-form]", panel(id))))); }
    finally { fill(id); }                                        // shows what was stored: a refused gift goes back to the old one
  });
  TN.on("worlds.volume", function (input) { $("[data-world-volume]", panel(worldOf(input))).textContent = input.value; });
  TN.on("worlds.toggle", async function (input) {
    const id = worldOf(input), result = await post("/api/" + id + "/config", { enabled: input.checked });
    apply(id, result);
    if (result.stopped && result.stopped.length) TN.toast(TN.t("{0} was switched off: one game runs at a time.", [result.stopped.join(", ")]), "info");
  });
  TN.on("worlds.play", async function (button) {                // the game in a window of its own, as big as the streamer likes
    const id = worldOf(button);
    if (!known[id].enabled) apply(id, await post("/api/" + id + "/config", { enabled: true }));
    const result = await post("/api/play/open", { game: id, shape: button.dataset.shape });
    TN.toast(result.window === "app" ? "The game is open in a window of its own. Press F in it for fullscreen." : "The game is open in your browser. Press F in it for fullscreen.", "success");
  });
  TN.on("worlds.do", async function (button) {
    const id = worldOf(button), action = button.dataset.do;
    if (ASK[action] && !(await TN.confirm(ASK[action]))) return;
    apply(id, await post("/api/" + id + "/" + action));
  });
  TN.on("worlds.effect", async function (button) {              // one of the game's effects, as if a made-up viewer had sent its gift
    const id = worldOf(button), viewer = VIEWERS[turn++ % VIEWERS.length];
    apply(id, await post("/api/" + id + "/try", { effect: button.dataset.effect, username: viewer[0], nickname: viewer[1] }));
  });
  TN.on("worlds.sim", async function (button) {
    const viewer = VIEWERS[turn++ % VIEWERS.length], who = { username: viewer[0], nickname: viewer[1] };
    await post("/api/simulate", Object.assign(button.dataset.kind === "like" ? { type: "like", count: 25 } : { type: "chat", message: "hello" }, who));
  });
  TN.on("worlds.copy", function (button) { return TN.copy($("[data-world-url]", panel(worldOf(button))).value); });
})();
