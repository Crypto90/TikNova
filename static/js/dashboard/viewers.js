/* Viewers & Coins tab. */
"use strict";
(function () {
  const { $, html, setHTML, api, post, fmt, avatar } = TN;
  async function load() {
    const data = await api("/api/economy/users?limit=200&sort=" + encodeURIComponent($("#viewers-sort").value) + "&search=" + encodeURIComponent($("#viewers-search").value.trim()));
    $("#viewers-total").textContent = fmt.num(data.total);
    $("#viewers-currency").textContent = data.currency;
    $("#viewers-tests").classList.toggle("hidden", !data.tests);
    setHTML("#viewers-body", html`${data.users.map(function (u, index) {
      const hours = Math.floor(u.watch_time / 60), minutes = u.watch_time % 60;
      return html`<tr data-user="${u.username}">
        <td class="font-bold ${index === 0 ? "text-yellow-400" : index === 1 ? "text-gray-200" : index === 2 ? "text-amber-600" : "text-gray-500"}">${index + 1}</td>
        <td><div class="flex items-center gap-3">${avatar(u.avatar_url, u.nickname, 32)}<div class="min-w-0"><div class="font-bold text-white truncate">${u.nickname}${u.made_up ? html` <span class="tn-badge" title="Only ever seen in test events">Test</span>` : ""}</div><div class="text-xs text-gray-400 truncate">@${u.username}</div></div></div></td>
        <td><span class="tn-badge bg-violet-500/20 text-violet-300">Level ${u.level}</span></td>
        <td class="font-bold text-yellow-400 tabular-nums">${fmt.num(u.coins)}</td>
        <td class="tabular-nums">${hours ? hours + " h " : ""}${minutes} min</td>
        <td class="tabular-nums text-pink-300">${fmt.num(u.total_gifts_coins)}</td>
        <td class="tabular-nums">${fmt.num(u.total_likes)}</td>
        <td class="tabular-nums">${fmt.num(u.total_messages)}</td>
        <td class="text-right whitespace-nowrap">
          <button type="button" class="tn-icon-btn" data-action="viewers.log" title="This viewer's coin log"><i class="fa-solid fa-receipt"></i></button>
          <button type="button" class="tn-icon-btn" data-action="viewers.give" title="Give or take coins"><i class="fa-solid fa-plus-minus"></i></button>
          <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="viewers.remove" title="Remove this viewer"><i class="fa-solid fa-trash"></i></button></td></tr>`; })}`);
    $("#viewers-empty").classList.toggle("hidden", data.users.length > 0);
  }
  TN.tab("viewers", {
    async show() { TN.form.fill("#economy-config", (await api("/api/economy/config")).config); await load(); },
  });
  TN.on("viewers.load", load);
  TN.on("viewers.search", TN.debounce(function () { load().catch(function () {}); }, 300));
  TN.on("viewers.config", async function (field) {
    const config = (await post("/api/economy/config", TN.form.read("#economy-config"))).config;
    TN.form.fill(field.parentNode, config);           // what was really stored: a number out of range is brought into it
    await load();
  });
  TN.on("viewers.remove", async function (button) {
    const username = button.closest("[data-user]").dataset.user;
    if (!(await TN.confirm({ title: TN.t("Remove @{0}?", [username]), message: "Their coins, level, messages and events are deleted, also from the rankings. If they come back, they start from zero.", confirmText: "Remove" }))) return;
    await post("/api/economy/users/forget", { username: username });
    await load();
  });
  TN.on("viewers.removeTests", async function () {
    if (!(await TN.confirm({ title: "Remove the test viewers?", message: "Everybody who was only ever seen in test events is deleted, with their coins, messages and events.", confirmText: "Remove" }))) return;
    const removed = (await post("/api/economy/users/forget", { tests: true })).removed;
    TN.toast(TN.count(removed, "{0} viewer removed.", "{0} viewers removed."), "success");
    await load();
  });
  TN.on("viewers.give", async function (button) {
    const username = button.closest("[data-user]").dataset.user;
    const amount = await TN.prompt({ title: TN.t("Coins for @{0}", [username]), label: "Amount to add (use a minus sign to take coins away)", value: 100, type: "number", confirmText: "Apply" });
    if (amount === null || !Number(amount)) return;
    await post("/api/economy/users/" + encodeURIComponent(username) + "/coins", { delta: Math.round(Number(amount)) });
    await load();
  });
  TN.on("viewers.log", async function (button) {
    const row = button.closest("[data-user]"), username = row ? row.dataset.user : "";
    const data = await api("/api/economy/transactions?limit=200" + (username ? "&username=" + encodeURIComponent(username) : ""));
    TN.showList(username ? TN.t("Coin log of @{0}", [username]) : "Coin log", "The newest entries first. Coins for watching are not listed.", data.transactions.map(function (t) {
      return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg odd:bg-gray-800/40"><span class="text-gray-400 text-xs w-32 shrink-0">${fmt.date(t.created_at)}</span>
        <span class="font-bold text-white truncate w-36 shrink-0">${t.username === "*" ? "Everyone" : "@" + t.username}</span><span class="text-gray-400 truncate flex-1">${t.why}</span>
        <span class="font-bold tabular-nums ${t.delta < 0 ? "text-red-300" : "text-emerald-300"}">${t.delta > 0 ? "+" : ""}${t.delta ? fmt.num(t.delta) : ""}</span></div>`; }), "No coins have moved yet.");
  });
  TN.on("viewers.halve", async function () {
    const percent = await TN.prompt({ title: "Reduce all balances", label: "How many percent should every viewer lose? Levels stay as they are.", value: 50, type: "number", confirmText: "Reduce" });
    if (percent === null || !(Number(percent) >= 1 && Number(percent) <= 100)) return;
    if (!(await TN.confirm({ title: TN.t("Take {0}% from every balance?", [Math.round(Number(percent))]), message: "This cannot be undone.", confirmText: "Reduce" }))) return;
    await post("/api/economy/halve", { percent: Math.round(Number(percent)) });
    await load();
  });
  TN.on("viewers.resetCoins", async function () {
    if (!(await TN.confirm({ title: "Set all balances to zero?", message: "Every viewer keeps their statistics but loses their coins. This cannot be undone.", confirmText: "Set to zero" }))) return;
    await post("/api/economy/reset", {});
    await load();
  });
  TN.on("viewers.forget", async function () {
    if (!(await TN.confirm({ title: "Forget all viewers?", message: "Coins, watch time and statistics of every viewer are deleted. This cannot be undone.", confirmText: "Forget everyone" }))) return;
    await post("/api/economy/reset", { everything: true });
    await load();
  });
})();
