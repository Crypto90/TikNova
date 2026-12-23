/* Integrations tab: OBS, Discord, game detection, keystrokes. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, overlayUrl } = TN;
  let rules = [], remoteKey = "";
  function hotkeyRow(item) {
    return html`<div class="grid grid-cols-[1fr_1fr_32px] gap-2 items-center" data-hotkey>
      <input class="tn-input font-mono" name="keys" value="${item.keys}" placeholder="ctrl+alt+1" data-change="integrations.saveHotkeys" aria-label="Key combination">
      <select class="tn-input" name="rule_id" data-change="integrations.saveHotkeys" aria-label="Rule to run"><option value="0">Choose a rule…</option>${rules.map(function (rule) {
        return html`<option data-notranslate value="${rule.id}" ${rule.id === item.rule_id ? raw("selected") : ""}>${rule.name}</option>`; })}</select>
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="integrations.dropHotkey" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>`;
  }
  const hotkeyRows = function () { return $$("#hotkeys-list [data-hotkey]").map(function (row) { const item = TN.form.read(row); return { row: row, keys: item.keys.trim(), rule_id: Number(item.rule_id) }; }); };
  const halfDone = function (item) { return !item.keys !== !item.rule_id; };
  function paintHotkeys(data) {
    const open = hotkeyRows().filter(halfDone);            // a row that is not finished is not stored, but it does not vanish either
    setHTML("#hotkeys-list", html`${data.list.concat(open).map(hotkeyRow)}`);
    paintHotkeyState(data);
  }
  function paintHotkeyState(data) {
    badge("#hotkeys-state", data.status.active, data.status.active ? "listening" : data.list.length ? "not active" : "none set");
    let missing = false;
    hotkeyRows().forEach(function (item) {
      missing = missing || halfDone(item);
      TN.mark($('[name="keys"]', item.row), !item.keys && item.rule_id);
      TN.mark($('[name="rule_id"]', item.row), item.keys && !item.rule_id);
    });
    $("#hotkeys-reason").textContent = missing ? "Not saved yet: a hotkey needs keys and a rule." : data.list.length && !data.status.active ? data.status.reason : "";
  }
  function saveHotkeys() {
    const list = hotkeyRows().filter(function (item) { return item.keys && item.rule_id; }).map(function (item) { return { keys: item.keys, rule_id: item.rule_id }; });
    return post("/api/hotkeys", { list: list }).then(paintHotkeyState);
  }
  // What was typed into a form with a Save button stays there when the tab is left and opened again.
  const typed = new Set();
  function fillUnlessTyped(id, data) { if (!typed.has(id)) TN.form.fill(id, data); }
  function remoteLink() {
    const choice = $("#remote-rule").value;
    $("#remote-url").value = overlayUrl("/remote/" + remoteKey + "/" + choice);
  }
  function paintFeed() {
    $("#events-url").value = overlayUrl("/events");
    $("#events-page").value = overlayUrl("/events", { key: remoteKey });
  }
  function paintRemote() {
    setHTML("#remote-rule", html`<optgroup label="Your rules">${rules.map(function (rule) { return html`<option data-notranslate value="rule/${rule.id}">${rule.name}</option>`; })}</optgroup>
      <optgroup label="Timer"><option value="timer/toggle">Start or pause the timer</option><option value="timer/add?seconds=60">Add one minute</option><option value="timer/add?seconds=300">Add five minutes</option><option value="timer/reset">Reset the timer</option></optgroup>
      <optgroup label="Wheel and games"><option value="wheel/spin">Spin the wheel</option><option value="game/pointsdrop/start">Start a points drop</option><option value="game/poll/start">Start the poll</option>
        <option value="game/poll/stop">End the poll</option><option value="game/wingoal/add?amount=1">One more win</option><option value="game/wingoal/add?amount=-1">One win less</option></optgroup>`);
    remoteLink();
  }
  /** A failed message is easily missed during a stream, so the card keeps it. */
  function paintDiscord(last) {
    $("#discord-last").classList.toggle("hidden", !last || last.ok !== false);
    if (last && last.ok === false) $("#discord-last").textContent = TN.t("The last message did not arrive ({0}): {1}", [TN.fmt.clock(new Date(last.at * 1000).toISOString()), TN.t(last.message)]);
  }
  function badge(id, ok, text) { const node = $(id); node.textContent = text; node.className = "tn-badge " + (ok ? "bg-emerald-500/20 text-emerald-300" : "bg-gray-800 text-gray-400"); }
  let game = { name: "", folder: "" };
  /** The button that keeps the program found just now out of the overlay, and what was kept out so far. */
  function paintNotGames(names) {
    $("#game-wrong").classList.toggle("hidden", !game.folder);
    if (names) setHTML("#game-hidden", names.length ? html`<span class="tn-hint">Never shown:</span>${names.map(function (name) {
      return html`<button type="button" class="tn-badge hover:!text-white" data-action="integrations.aGame" data-name="${name}" title="Show it again"><span data-notranslate>${name}</span> <i class="fa-solid fa-xmark ml-1"></i></button>`; })}` : html``);
  }
  function paintGame(data) {
    game = data.current;
    paintNotGames(data.not_games);
    TN.form.fill("#game-form", data.config);
    badge("#game-state", !!data.current.name, data.current.name ? TN.t("Playing: {0}", [data.current.name]) : "No game running");
  }
  TN.tab("integrations", {
    init() {
      TN.socket.on("game_changed", function (current) { game = current; paintNotGames(); badge("#game-state", !!current.name, current.name ? TN.t("Playing: {0}", [current.name]) : "No game running"); });
      ["#obs-form", "#minecraft-form"].forEach(function (id) { $(id).addEventListener("input", function () { typed.add(id); }); });
    },
    async show() {
      const [obsConfig, discord, game, keys, minecraft, streamerbot, hotkeys, remote, actions] = await Promise.all([api("/api/integrations/obs"), api("/api/integrations/discord"),
        api("/api/integrations/game"), api("/api/integrations/keys"), api("/api/integrations/minecraft"), api("/api/integrations/streamerbot"),
        api("/api/hotkeys"), api("/api/remote"), api("/api/actions")]);
      rules = actions.rules; remoteKey = remote.key;
      fillUnlessTyped("#minecraft-form", minecraft.config);
      badge("#minecraft-state", false, minecraft.config.password ? "Set up" : "Not set up");
      TN.form.fill("#streamerbot-form", streamerbot.config);
      paintHotkeys(hotkeys); paintRemote();
      paintFeed();
      fillUnlessTyped("#obs-form", obsConfig);
      TN.form.fill("#discord-form", discord.config);
      paintDiscord(discord.last);
      paintGame(game);
      badge("#keys-state", keys.available, keys.available ? "Available" : "Not available");
      $("#keys-reason").textContent = keys.available ? "" : keys.reason;
      api("/api/obs/status", { quiet: true }).then(function (data) { badge("#obs-state", data.status.connected, data.status.connected ? TN.t("Connected · OBS {0}", [data.status.version]) : "Not connected"); });
    },
  });
  TN.on("integrations.saveObs", async function () {
    const data = await api("/api/integrations/obs", { method: "POST", body: TN.form.read("#obs-form"), allowFail: true, quiet: true });
    typed.delete("#obs-form");
    badge("#obs-state", data.success, data.success ? TN.t("Connected · OBS {0}", [data.status.version]) : "Not connected");
    if (data.success) TN.toast("Connected to OBS.", "success"); else TN.toast(TN.t("Saved, but: {0}", [TN.t(data.error)]), "error");
  });
  TN.on("integrations.saveDiscord", async function () { paintDiscord((await post("/api/integrations/discord", TN.form.read("#discord-form"))).last); });
  TN.on("integrations.testDiscord", async function () {
    await post("/api/integrations/discord", TN.form.read("#discord-form"));
    const result = await api("/api/integrations/discord/test", { method: "POST", body: {}, allowFail: true, quiet: true });
    paintDiscord((await api("/api/integrations/discord")).last);
    if (result.success) TN.toast("Test message sent to Discord.", "success"); else TN.toast(result.error, "error");
  });
  TN.on("integrations.reloadOverlays", async function () {
    const count = (await post("/api/obs/refresh")).count;
    TN.toast(count ? TN.count(count, "{0} source loaded again in OBS.", "{0} sources loaded again in OBS.") : "Every overlay in OBS is connected.", "success");
  });
  TN.on("integrations.saveMinecraft", async function () {
    await post("/api/integrations/minecraft", TN.form.read("#minecraft-form"));
    typed.delete("#minecraft-form");
    const result = await api("/api/integrations/minecraft/test", { method: "POST", body: {}, allowFail: true, quiet: true });
    badge("#minecraft-state", result.success, result.success ? "Connected" : "Not connected");
    if (result.success) TN.toast("Connected to the Minecraft server.", "success"); else TN.toast(TN.t("Saved, but: {0}", [TN.t(result.error)]), "error");
  });
  TN.on("integrations.saveStreamerbot", function () { return post("/api/integrations/streamerbot", TN.form.read("#streamerbot-form")); });
  TN.on("integrations.saveHotkeys", saveHotkeys);
  TN.on("integrations.addHotkey", function () {
    if (!rules.length) { TN.toast("Create a rule under Actions & Events first. A hotkey runs a rule.", "error"); return; }
    $("#hotkeys-list").insertAdjacentHTML("beforeend", hotkeyRow({ keys: "", rule_id: 0 }).value);
    $("#hotkeys-list [data-hotkey]:last-child input").focus();
  });
  TN.on("integrations.dropHotkey", function (button) { button.closest("[data-hotkey]").remove(); return saveHotkeys(); });
  TN.on("integrations.remoteLink", remoteLink);
  TN.on("integrations.newRemoteKey", async function () {
    if (!(await TN.confirm({ title: "Make a new key?", message: "Every link you have already put on a Stream Deck or elsewhere stops working.", confirmText: "Make a new key" }))) return;
    remoteKey = (await post("/api/remote")).key;
    remoteLink(); paintFeed();
  });
  TN.on("integrations.saveGame", async function () { paintGame(await post("/api/integrations/game", TN.form.read("#game-form"))); });
  TN.on("integrations.notAGame", async function () { paintGame(await post("/api/integrations/game", { not_a_game: game.folder })); });
  TN.on("integrations.aGame", async function (button) { paintGame(await post("/api/integrations/game", { a_game: button.dataset.name })); });
  TN.on("integrations.checkKeys", async function () {
    const data = await post("/api/integrations/keys/check", { keys: $("#keys-check").value });
    TN.toast(TN.count(data.steps, "Understood: {0} step.", "Understood: {0} steps."), "success");
  });
})();
