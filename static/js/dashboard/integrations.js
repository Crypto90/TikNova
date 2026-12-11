/* Integrations tab: OBS, Discord, game detection, keystrokes. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, overlayUrl } = TN;
  let rules = [], remoteKey = "";
  function hotkeyRow(item) {
    return html`<div class="grid grid-cols-[1fr_1fr_32px] gap-2 items-center" data-hotkey>
      <input class="tn-input font-mono" name="keys" value="${item.keys}" placeholder="ctrl+alt+1" data-change="integrations.saveHotkeys" aria-label="Key combination">
      <select class="tn-input" name="rule_id" data-change="integrations.saveHotkeys" aria-label="Rule to run"><option value="0">Choose a rule…</option>${rules.map(function (rule) {
        return html`<option value="${rule.id}" ${rule.id === item.rule_id ? raw("selected") : ""}>${rule.name}</option>`; })}</select>
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="integrations.dropHotkey" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>`;
  }
  function paintHotkeys(data) {
    setHTML("#hotkeys-list", html`${data.list.map(hotkeyRow)}`);
    badge("#hotkeys-state", data.status.active, data.status.active ? "listening" : data.list.length ? "not active" : "none set");
    $("#hotkeys-reason").textContent = data.list.length && !data.status.active ? data.status.reason : "";
  }
  function saveHotkeys() {
    const list = $$("#hotkeys-list [data-hotkey]").map(function (row) { return TN.form.read(row); })
      .filter(function (item) { return item.keys.trim() && Number(item.rule_id); }).map(function (item) { return { keys: item.keys.trim(), rule_id: Number(item.rule_id) }; });
    return post("/api/hotkeys", { list: list }).then(function (data) { badge("#hotkeys-state", data.status.active, data.status.active ? "listening" : data.list.length ? "not active" : "none set");
      $("#hotkeys-reason").textContent = data.list.length && !data.status.active ? data.status.reason : ""; });
  }
  function remoteLink() {
    const choice = $("#remote-rule").value;
    $("#remote-url").value = overlayUrl("/remote/" + remoteKey + "/" + choice);
  }
  function paintRemote() {
    setHTML("#remote-rule", html`<optgroup label="Your rules">${rules.map(function (rule) { return html`<option value="rule/${rule.id}">${rule.name}</option>`; })}</optgroup>
      <optgroup label="Timer"><option value="timer/toggle">Start or pause the timer</option><option value="timer/add?seconds=60">Add one minute</option><option value="timer/add?seconds=300">Add five minutes</option><option value="timer/reset">Reset the timer</option></optgroup>
      <optgroup label="Wheel and games"><option value="wheel/spin">Spin the wheel</option><option value="game/pointsdrop/start">Start a points drop</option><option value="game/poll/start">Start the poll</option>
        <option value="game/poll/stop">End the poll</option><option value="game/wingoal/add?amount=1">One more win</option><option value="game/wingoal/add?amount=-1">One win less</option></optgroup>`);
    remoteLink();
  }
  function badge(id, ok, text) { const node = $(id); node.textContent = text; node.className = "tn-badge " + (ok ? "bg-emerald-500/20 text-emerald-300" : "bg-gray-800 text-gray-400"); }
  function paintGame(data) {
    TN.form.fill("#game-form", data.config);
    badge("#game-state", !!data.current.name, data.current.name ? TN.t("Playing: {0}", [data.current.name]) : "No game running");
  }
  TN.tab("integrations", {
    init() { TN.socket.on("game_changed", function (current) { badge("#game-state", !!current.name, current.name ? TN.t("Playing: {0}", [current.name]) : "No game running"); }); },
    async show() {
      const [obsConfig, discord, game, keys, minecraft, streamerbot, hotkeys, remote, actions] = await Promise.all([api("/api/integrations/obs"), api("/api/integrations/discord"),
        api("/api/integrations/game"), api("/api/integrations/keys"), api("/api/integrations/minecraft"), api("/api/integrations/streamerbot"),
        api("/api/hotkeys"), api("/api/remote"), api("/api/actions")]);
      rules = actions.rules; remoteKey = remote.key;
      TN.form.fill("#minecraft-form", minecraft.config);
      badge("#minecraft-state", false, minecraft.config.password ? "Set up" : "Not set up");
      TN.form.fill("#streamerbot-form", streamerbot.config);
      paintHotkeys(hotkeys); paintRemote();
      $("#events-url").value = overlayUrl("/events"); $("#events-url-code").textContent = overlayUrl("/events");
      TN.form.fill("#obs-form", obsConfig);
      TN.form.fill("#discord-form", discord.config);
      paintGame(game);
      badge("#keys-state", keys.available, keys.available ? "Available" : "Not available");
      $("#keys-reason").textContent = keys.available ? "" : keys.reason;
      api("/api/obs/status", { quiet: true }).then(function (data) { badge("#obs-state", data.status.connected, data.status.connected ? TN.t("Connected · OBS {0}", [data.status.version]) : "Not connected"); });
    },
  });
  TN.on("integrations.saveObs", async function () {
    const data = await api("/api/integrations/obs", { method: "POST", body: TN.form.read("#obs-form"), allowFail: true, quiet: true });
    badge("#obs-state", data.success, data.success ? TN.t("Connected · OBS {0}", [data.status.version]) : "Not connected");
    if (data.success) TN.toast("Connected to OBS.", "success"); else TN.toast(TN.t("Saved, but: {0}", [TN.t(data.error)]), "error");
  });
  TN.on("integrations.saveDiscord", function () { return post("/api/integrations/discord", TN.form.read("#discord-form")); });
  TN.on("integrations.testDiscord", async function () { await post("/api/integrations/discord", TN.form.read("#discord-form")); await post("/api/integrations/discord/test"); TN.toast("Test message sent to Discord.", "success"); });
  TN.on("integrations.saveMinecraft", async function () {
    await post("/api/integrations/minecraft", TN.form.read("#minecraft-form"));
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
    remoteLink();
  });
  TN.on("integrations.saveGame", async function () { paintGame(await post("/api/integrations/game", TN.form.read("#game-form"))); });
  TN.on("integrations.checkKeys", async function () {
    const data = await post("/api/integrations/keys/check", { keys: $("#keys-check").value });
    TN.toast(TN.count(data.steps, "Understood: {0} step.", "Understood: {0} steps."), "success");
  });
})();
