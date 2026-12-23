/* Games tab: Gift Battle, Coin Match, Win Goal, Points Drop, Penalty Battle, Chat Poll and the Likeathon.
   The overlays show the same state. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, post, fmt, avatar } = TN;
  const known = {};                                                  // each game's settings as the server has them
  let filled = false;

  function badge(id, on, text) { const node = $(id); node.textContent = text; node.className = "tn-badge " + (on ? "bg-emerald-500/20 text-emerald-300" : ""); }
  function ranking(target, rows, value) {
    setHTML(target, html`${rows.slice(0, 5).map(function (row, index) {
      return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index === 0 ? "bg-amber-500/10" : ""}"><span class="w-5 text-gray-400 font-bold">${index + 1}</span>
        ${avatar(row.avatar_url, row.nickname, 26)}<span class="font-bold text-white truncate flex-1">${row.nickname}</span><span class="text-amber-300 font-bold tabular-nums">${value(row)}</span></div>`; })}`);
  }
  function paint(game, state, fill) {
    known[game] = state;
    $("#games-held").classList.toggle("hidden", !Object.keys(known).some(function (name) { return known[name].held; }));
    if (fill && game !== "poll") TN.form.fill("#" + game + "-form", state);
    $$('[data-do="start"]', $("#" + game + "-form")).forEach(function (button) { button.disabled = !!state.running; });      // a second press would wipe the round
    if (game === "battle") {
      $("#battle-left").textContent = fmt.num(state.left); $("#battle-right").textContent = fmt.num(state.right);
      badge("#battle-state", state.running, state.running ? "running" : state.winner ? TN.t("{0} won", [state[state.winner + "_label"]]) : "stopped");
    } else if (game === "coinmatch") {
      badge("#coinmatch-state", state.running, state.held ? "paused" : state.running ? "running" : state.winner ? TN.t("won by {0}", [state.winner.nickname]) : "stopped");
      ranking("#coinmatch-ranking", state.ranking, function (bid) { return fmt.num(bid.coins); });
    } else if (game === "wingoal") {
      $("#wingoal-wins").textContent = state.wins;
    } else if (game === "pointsdrop") {
      badge("#pointsdrop-state", state.running, state.held ? "paused" : state.running ? TN.t("{0} left", [state.left]) : "waiting");
      $("#pointsdrop-winners").textContent = state.winners.length ? TN.t("Caught last time: {0}", [state.winners.map(function (w) { return w.nickname; }).join(", ")]) : "";
    } else if (game === "penalty") {
      badge("#penalty-state", state.running, state.running ? "running" : "stopped");
      $("#penalty-goals").textContent = fmt.num(state.goals); $("#penalty-saves").textContent = fmt.num(state.saves);
      $("#penalty-keeper").textContent = state.keeper ? TN.t("In goal: {0} ({1} saves)", [state.keeper.nickname, state.keeper.saves]) : "Nobody in goal";
      ranking("#penalty-ranking", state.ranking, function (row) { return row.goals + " / " + row.shots; });
    } else if (game === "poll") {
      if (fill) {
        TN.form.fill("#poll-form", { question: state.question, seconds: state.seconds });
        $$("[data-poll-option]").forEach(function (input, index) { input.value = state.options[index] || ""; });
      }
      badge("#poll-state", state.running, state.held ? "paused" : state.running ? "voting" : state.winner !== null ? "decided" : "closed");
      setHTML("#poll-results", html`${state.options.map(function (option, index) {
        const share = state.total ? Math.round(state.counts[index] / state.total * 100) : 0;
        return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${state.winner === index ? "bg-amber-500/10" : ""}"><span class="w-5 text-gray-400 font-bold">${index + 1}</span>
          <span class="font-bold text-white truncate flex-1">${option}</span><span class="text-gray-400 tabular-nums">${fmt.num(state.counts[index])}</span><span class="text-cyan-300 font-bold tabular-nums w-12 text-right">${share}%</span></div>`; })}`);
    } else if (game === "likeathon") {
      ranking("#likeathon-ranking", state.ranking, function (row) { return fmt.num(row.value); });
    }
  }
  function settings(game) {
    const data = TN.form.read("#" + game + "-form");
    if (game === "poll") data.options = $$("[data-poll-option]").map(function (input) { return input.value.trim(); }).filter(Boolean);
    return data;
  }
  // The field that was changed shows what was stored: a limit may have cut it. The others are left alone, somebody may be typing there.
  function writeBack(input, typed) {
    const stored = known[input.dataset.game][input.name];
    if (input.type !== "checkbox" && input.type !== "color" && stored !== undefined && input.value === typed) input.value = stored;
  }
  let likeathonTimer = null;
  TN.tab("games", {
    init() { TN.socket.on("game_updated", function (data) { paint(data.game, data.state, false); }); },
    async show() {
      const games = (await api("/api/games")).games;
      Object.keys(games).forEach(function (game) { paint(game, games[game], true); });
      filled = true;
      clearInterval(likeathonTimer);                                  // the Likeathon melts without sending events
      likeathonTimer = setInterval(async function () { paint("likeathon", (await api("/api/games/likeathon", { quiet: true })).state, false); }, 5000);
    },
    hide() { clearInterval(likeathonTimer); },
  });
  TN.on("games.config", async function (input) {
    if (!filled) return;
    const game = input.dataset.game;
    if (game === "poll" && settings(game).options.length < 2) throw TN.refuse("A poll needs at least two options.");
    const typed = input.value;
    paint(game, (await post("/api/games/" + game + "/config", settings(game))).state, false);
    writeBack(input, typed);
  });
  TN.on("games.do", async function (button) {
    const game = button.dataset.game, action = button.dataset.do;
    if (action === "reset" && !(await TN.confirm({ title: "Reset this game?", message: "Its score goes back to zero.", confirmText: "Reset" }))) return;
    paint(game, (await post("/api/games/" + game + "/" + action)).state, false);
  });
  TN.on("games.win", async function (button) { paint("wingoal", (await post("/api/games/wingoal/add", { amount: Number(button.dataset.amount) })).state, false); });
})();
