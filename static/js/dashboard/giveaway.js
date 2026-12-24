/* Giveaway tab: the settings on the left, what happens right now on the right. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, overlayUrl, linkUrl } = TN;
  const PHASES = { idle: "not running", open: "open", closed: "entries closed", draw: "drawing", claim: "waiting for the winners", done: "finished" };
  const REASONS = { followers: "{0} not following", subscribers: "{0} without a subscription", fan_club: "{0} not in the Fan Club, or below its level", level: "{0} below the level", minutes: "{0} watched too briefly",
    blocked: "{0} blocked", moderator: "{0} moderators", winner: "{0} won lately", full: "{0} came too late", coins: "{0} short of coins" };
  const STATUS = { drawn: "is being drawn", waiting: "has to answer in chat", confirmed: "has won", missed: "did not answer", replaced: "drawn again" };
  const NAMES = ["luna", "max", "mia", "yuki", "jonas", "amira", "sunny", "pixel_pete", "bob", "lucia", "nora", "tim", "emre", "sofia", "noah", "lena", "kai", "zoe", "finn", "ida"];
  let state = null, ends = 0;
  const shown = function () { return !$("#section-giveaway").classList.contains("hidden"); };
  const minutes = function (seconds) { const whole = Math.max(0, Math.ceil(seconds)); return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0"); };

  function clock() {
    if (!state || !shown()) return;
    $("#giveaway-left").textContent = state.left === null ? "–" : minutes(state.paused || state.held ? state.left : (ends - performance.now()) / 1000);
  }
  function render(next) {
    state = next;
    ends = performance.now() + (next.left || 0) * 1000;
    $("#giveaway-phase").textContent = TN.t(PHASES[next.phase] || next.phase);
    $("#giveaway-held").classList.toggle("hidden", !(next.held && ["open", "claim"].includes(next.phase)));
    $("#giveaway-count").textContent = fmt.num(next.count);
    clock();
    setHTML("#giveaway-refused", html`${Object.keys(next.refused).map(function (reason, index) {
      return html`${index ? " · " : ""}${TN.t(REASONS[reason] || "{0} " + reason, [fmt.num(next.refused[reason])])}`; })}`);
    $$("[data-when]", $("#section-giveaway")).forEach(function (button) { button.disabled = !button.dataset.when.split(" ").includes(next.phase === "closed" && !next.count && button.dataset.do === "open" ? "idle" : next.phase); });     // nobody entered: a new one may start
    setHTML("#giveaway-winners-list", html`${next.winners.map(function (winner) {
      return html`<div class="flex items-center gap-2 rounded-lg bg-gray-900 border border-gray-700 px-3 py-2" data-username="${winner.username}">
        <div class="min-w-0 flex-1"><div class="font-bold text-white truncate">${winner.nickname}</div>
          <div class="text-xs ${winner.status === "confirmed" ? "text-emerald-400" : winner.status === "waiting" || winner.status === "drawn" ? "text-amber-300" : "text-gray-400"}">${TN.t(STATUS[winner.status] || winner.status)} · ${TN.t("{0}% chance", [winner.chance])}</div></div>
        ${winner.here ? html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="giveaway.winner" data-do="confirm">Is here</button>` : ""}
        ${winner.again ? html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="giveaway.winner" data-do="redraw">Draw again</button>` : ""}</div>`; })}`);
  }
  const entrants = TN.debounce(async function () {
    if (!shown()) return;
    const list = (await api("/api/giveaway/entrants")).entrants, removable = state && (state.phase === "open" || state.phase === "closed");
    setHTML("#giveaway-entrants", list.length ? html`${list.slice(-200).reverse().map(function (entrant) {
      return html`<div class="flex items-center gap-2 py-1.5" data-username="${entrant.username}"><span class="flex-1 truncate text-white">${entrant.nickname}</span>
        <span class="text-xs text-gray-400 whitespace-nowrap">${TN.count(entrant.tickets, "{0} ticket", "{0} tickets")} · ${entrant.chance}%</span>
        ${removable ? html`<button type="button" class="tn-icon-btn hover:!text-red-400" data-action="giveaway.remove" title="Take out"><i class="fa-solid fa-xmark"></i></button>` : ""}</div>`; })}`
      : html`<p class="tn-hint py-2">Nobody has entered yet.</p>`);
  }, 700);
  async function history() {
    const list = (await api("/api/giveaway/history")).history;
    setHTML("#giveaway-history", list.length ? html`${list.map(function (entry) {
      return html`<div class="py-2" data-number="${entry.number}"><div class="flex items-center gap-2"><span class="flex-1 font-bold text-white truncate">${entry.prize}</span>
          <label class="tn-switch text-xs"><input type="checkbox" data-change="giveaway.handed" ${entry.handed ? raw("checked") : ""}><span></span> Handed over</label></div>
        <div class="text-xs text-gray-400">${fmt.date ? fmt.date(entry.at) : entry.at} · ${TN.count(entry.entrants, "{0} entrant", "{0} entrants")}</div>
        <div class="text-xs">${entry.winners.map(function (winner, index) {
          return html`${index ? ", " : ""}<span class="${winner.status === "confirmed" ? "text-emerald-400" : "text-gray-400 line-through"}">${winner.nickname}</span>`; })}</div></div>`; })}`
      : html`<p class="tn-hint py-2">No giveaway has finished yet.</p>`);
  }
  async function presets(names) {
    names = names || (await api("/api/giveaway/presets")).presets;
    setHTML("#giveaway-presets", html`${names.map(function (name) { return html`<option value="${name}" data-notranslate>${name}</option>`; })}`);
  }
  async function load() {
    const data = await api("/api/giveaway");
    await TN.fillRules("#giveaway-rule", data.config.rule_id);
    TN.form.fill("#giveaway-settings", data.config);
    TN.fanField("#giveaway-fan-field");
    render(data.state);
    entrants(); history(); presets();
    $("#giveaway-preview").src = overlayUrl("/overlay/giveaway", { preview: 1 });
  }

  TN.tab("giveaway", {
    init() {
      $("#giveaway-url").value = linkUrl("/overlay/giveaway");
      TN.socket.on("giveaway_updated", function (data) {
        if (!shown()) { state = data.state; return; }
        render(data.state);
        entrants();
        if (data.event === "done") history();
      });
      TN.socket.on("giveaway_entered", function (data) { if (state) { state.count = data.count; if (shown()) { $("#giveaway-count").textContent = fmt.num(data.count); entrants(); } } });
      TN.socket.on("giveaway_refused", function (data) { if (state && shown()) render(Object.assign(state, { refused: data.refused, left: state.left === null ? null : state.paused || state.held ? state.left : (ends - performance.now()) / 1000 })); });
      setInterval(clock, 500);
    },
    show: load,
    hide() { $("#giveaway-preview").removeAttribute("src"); },
  });
  TN.on("giveaway.save", async function () {
    const body = TN.form.read("#giveaway-settings");
    body.rule_id = Number(body.rule_id) || 0;
    const data = await post("/api/giveaway/config", body);
    TN.form.fill("#giveaway-settings", data.config);
    TN.fanField("#giveaway-fan-field");
  });
  TN.on("giveaway.do", async function (button) { render((await post("/api/giveaway/" + button.dataset.do, button.dataset.do === "more" ? { seconds: 60 } : {})).state); });
  TN.on("giveaway.cancel", async function () {
    if (!(await TN.confirm({ title: "Cancel this giveaway?", message: state && state.paid_out ? "It ends without winners. What viewers paid to enter goes back to them, and coins that were already paid to winners are taken back."
      : "It ends without winners. What viewers paid to enter goes back to them." }))) return;
    render((await post("/api/giveaway/cancel")).state);
  });
  TN.on("giveaway.winner", async function (button) {
    if (button.dataset.do === "redraw" && state.phase === "done" && !(await TN.confirm({ title: "Draw somebody else?", message: "This giveaway is over. Coins the winner was paid are taken back; a rule that ran for them cannot be undone.",
      confirmText: "Draw again" }))) return;
    render((await post("/api/giveaway/" + button.dataset.do, { username: button.closest("[data-username]").dataset.username })).state);
  });
  TN.on("giveaway.remove", async function (button) { render((await post("/api/giveaway/remove", { username: button.closest("[data-username]").dataset.username })).state); entrants(); });
  TN.on("giveaway.entrants", entrants);
  TN.on("giveaway.handed", async function (box) { await post("/api/giveaway/history/" + box.closest("[data-number]").dataset.number, { handed: box.checked }); });
  TN.on("giveaway.keep", async function () {
    const name = $("#giveaway-preset-name").value.trim();
    if (!name) { TN.toast("Give the preset a name.", "error"); return; }
    await presets((await post("/api/giveaway/presets", { name: name })).presets);
    $("#giveaway-presets").value = name;
    TN.toast("Preset saved.", "success");
  });
  TN.on("giveaway.load", async function () {
    const name = $("#giveaway-presets").value;
    if (!name) return;
    const data = await post("/api/giveaway/presets", { name: name, load: true });
    await TN.fillRules("#giveaway-rule", data.config.rule_id);
    TN.form.fill("#giveaway-settings", data.config);
    TN.fanField("#giveaway-fan-field");
    TN.toast("Preset loaded.", "success");
  });
  TN.on("giveaway.forget", async function () {
    const name = $("#giveaway-presets").value;
    if (name) await presets((await post("/api/giveaway/presets", { name: name, remove: true })).presets);
  });
  TN.on("giveaway.test", async function (button) {
    const word = (state && state.word) || "!win", kind = button.dataset.kind;
    if (kind === "answer") {
      const winner = state && state.winners.find(function (entry) { return entry.status === "waiting"; });
      if (!winner) { TN.toast("No winner is waiting to answer right now.", "error"); return; }
      await post("/api/simulate", { type: "chat", username: winner.username, nickname: winner.nickname, message: "I am here!" });
      return;
    }
    if (!state || state.phase !== "open") { TN.toast("Open the giveaway first.", "error"); return; }
    const names = kind === "many" ? NAMES : [NAMES[Math.floor(Math.random() * NAMES.length)] + "_" + Math.floor(Math.random() * 900 + 100)];
    for (const [index, name] of names.entries()) {
      await post("/api/simulate", { type: "chat", username: name, nickname: name.replace(/_/g, " ").replace(/\b\w/g, function (letter) { return letter.toUpperCase(); }),
        message: word, follower: index % 2 === 0, subscriber: index % 5 === 0 });
    }
  });
})();
