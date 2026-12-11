/* Live tab: connection, this stream's numbers, the running feed, test events. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, avatar } = TN;
  const FEED_LIMIT = 80;
  const KINDS = {
    follow: ["fa-heart", "text-cyan-400", function () { return TN.t("followed"); }],
    gift: ["fa-gift", "text-amber-400", function (e) { return TN.t(e.diamonds_total ? "sent {0} · {1} coins" : "sent {0}", [(e.count > 1 ? e.count + "× " : "") + e.gift, fmt.num(e.diamonds_total)]); }],
    share: ["fa-share", "text-violet-400", function () { return TN.t("shared the stream"); }],
    subscribe: ["fa-star", "text-yellow-300", function () { return TN.t("subscribed"); }],
    like: ["fa-thumbs-up", "text-rose-400", function (e) { return TN.t("sent {0} likes", [fmt.num(e.count)]); }],
    join: ["fa-right-to-bracket", "text-emerald-400", function () { return TN.t("joined"); }],
    wheel: ["fa-dharmachakra", "text-teal-400", function (e) { return TN.t("wheel landed on {0}", [e.label]); }],
  };

  function paintStats(stats) {
    $$("#live-stats [data-stat]").forEach(function (node) { node.textContent = fmt.num(stats[node.dataset.stat]); });
  }
  function push(container, row) {
    const box = $(container);
    const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    const wrapper = document.createElement("div");
    wrapper.innerHTML = row.value;
    box.appendChild(wrapper.firstElementChild);
    while (box.children.length > FEED_LIMIT) box.firstElementChild.remove();
    if (stick) box.scrollTop = box.scrollHeight;
  }
  function feedRow(e) {
    const kind = KINDS[e.type];
    if (!kind) return null;
    const name = e.nickname || e.username || "TikNova";
    return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-gray-800/60 tn-fade">
      <i class="fa-solid ${kind[0]} ${kind[1]} w-4 text-center"></i>${avatar(e.avatar_url, name, 26)}
      <span class="text-sm min-w-0 truncate"><b class="text-white">${name}</b> <span class="text-gray-400">${kind[2](e)}</span></span>
      <span class="ml-auto text-[11px] text-gray-600 shrink-0">${fmt.clock(e.created_at || new Date().toISOString())}</span></div>`;
  }
  function chatRow(m) {
    const name = m.nickname || m.username;
    const badge = m.bot ? "bot" : m.roles && m.roles.moderator ? "shield" : m.roles && m.roles.subscriber ? "star" : "";
    return html`<div class="flex items-start gap-3 px-2 py-1.5 rounded-lg hover:bg-gray-800/60 tn-fade" data-chat-id="${m.bot ? "" : m.id || ""}" data-user="${m.bot ? "" : m.username || ""}" data-name="${name}" data-language="${m.language || ""}">
      ${avatar(m.avatar_url, name, 26)}
      <div class="text-sm min-w-0 flex-1 break-words" data-chat-body><b class="${m.bot ? "text-brand-300" : m.is_command ? "text-pink-400" : "text-white"} inline-flex items-center gap-1 align-middle">${badge ? raw(ART.svg(badge, 14)) : ""}${name}</b>
      <span class="text-gray-300" data-chat-text>${m.message}</span>${m.translated ? TN.translation.line(m.translated, m.language) : ""}</div>
      ${m.bot || m.is_command ? "" : TN.translation.arrow()}</div>`;
  }
  function paintState() {
    const status = TN.status;
    const labels = { connected: "Connected", connecting: "Connecting…", offline: "Offline", error: "Problem", idle: "Not connected" };
    const badge = $("#live-state");
    badge.textContent = labels[status.state] || status.state;
    badge.className = "tn-badge " + (status.state === "connected" ? "bg-emerald-500/20 text-emerald-300" : status.state === "error" ? "bg-red-500/20 text-red-300" : "");
    const active = status.state === "connected" || status.state === "connecting" || status.state === "offline";
    $("#live-connect").classList.toggle("hidden", active || !status.username);
    $("#live-disconnect").classList.toggle("hidden", !active);
    $("#live-setup").classList.toggle("hidden", !!status.username);
  }

  TN.tab("live", {
    async init() {
      document.addEventListener("tn:status", paintState);
      TN.socket.on("stats", paintStats);
      TN.socket.on("live_event", function (e) { const row = feedRow(e); if (row) push("#live-feed", row); });
      TN.socket.on("chat_message", function (m) { push("#live-chat", chatRow(m)); });
      TN.socket.on("chatbot_message", function (m) { push("#live-chat", chatRow({ nickname: "TikNova", avatar_url: "/static/icon.png", message: m.text, bot: true })); });
      paintState();
      const [stats, events, chat] = await Promise.all([api("/api/stats"), api("/api/events?limit=40"), api("/api/chat?limit=40")]);
      paintStats(stats.stats);
      setHTML("#live-feed", html`${events.events.reverse().map(function (e) {
        return feedRow(Object.assign({ type: e.type, username: e.username, avatar_url: e.avatar_url, created_at: e.created_at,
          gift: e.data.gift, count: e.data.repeat_count, diamonds_total: (e.data.diamonds || 0) * (e.data.repeat_count || 1), label: e.data.label }));
      })}`);
      setHTML("#live-chat", html`${chat.messages.reverse().map(function (m) { return chatRow(Object.assign({ bot: m.username === "TikNova" }, m)); })}`);
      ["#live-feed", "#live-chat"].forEach(function (id) { $(id).scrollTop = $(id).scrollHeight; });
    },
  });

  TN.on("live.connect", async function () { await post("/api/tiktok/connect"); TN.toast("Connecting to TikTok…"); });
  TN.on("live.disconnect", async function () { await post("/api/tiktok/disconnect"); await TN.loadStatus(); });
  TN.on("live.resetStats", async function () {
    if (!(await TN.confirm({ title: "Reset this stream's counters?", message: "Viewers, likes, gift coins and the top lists of this stream start again at zero. Coins of viewers are not touched.", confirmText: "Reset" }))) return;
    paintStats((await post("/api/stats/reset")).stats);
  });
  TN.on("live.sim", async function (button) {
    const fields = TN.form.read("#sim-fields");
    const payload = { type: button.dataset.type, username: fields.username.trim(), follower: $("#sim-follower").checked,
      subscriber: $("#sim-subscriber").checked, moderator: $("#sim-moderator").checked };
    if (payload.type === "gift") Object.assign(payload, { gift: fields.gift || "Rose", diamonds: fields.diamonds || 0, count: fields.count || 1 });
    if (payload.type === "like") payload.count = (fields.count || 1) * 5;
    if (payload.type === "chat") payload.message = fields.message || "Hello!";
    await post("/api/simulate", payload);
  });
})();
