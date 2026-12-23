/* Live tab: connection, this stream's numbers with the viewers behind them, activity, chat, test events. The music is in music.js. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, avatar } = TN;
  const FEED_LIMIT = 80;
  const KINDS = {
    follow: ["fa-heart", "text-cyan-400", function () { return TN.t("followed"); }],
    gift: ["fa-gift", "text-amber-400", function (e) {
      const gift = (e.count > 1 ? e.count + "× " : "") + e.gift, coins = fmt.num(e.diamonds_total);
      if (e.to_guest) return TN.t(e.diamonds_total ? "sent {0} to {1} · {2} coins" : "sent {0} to {1}", [gift, e.to_guest.nickname, coins]);
      return TN.t(e.diamonds_total ? "sent {0} · {1} coins" : "sent {0}", [gift, coins]); }],
    share: ["fa-share", "text-violet-400", function () { return TN.t("shared the stream"); }],
    subscribe: ["fa-star", "text-yellow-300", function () { return TN.t("subscribed"); }],
    like: ["fa-thumbs-up", "text-rose-400", function (e) { return TN.t("sent {0} likes", [fmt.num(e.count)]); }],
    join: ["fa-right-to-bracket", "text-emerald-400", function () { return TN.t("joined"); }],
    wheel: ["fa-dharmachakra", "text-teal-400", function (e) { return TN.t("wheel landed on {0}", [e.label]); }],
  };

  // ── The numbers, each with the viewer who did most for it ────────────────
  const span = function (seconds) { const minutes = Math.floor((seconds || 0) / 60); return minutes < 60 ? TN.t("{0} min", [minutes]) : Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + " h"; };
  const RANKS = ["coins", "likes", "messages", "shares", "time"];
  const shown = {};
  function best(name, content) { const next = content || html``; if (shown[name] !== next.value) { shown[name] = next.value; setHTML('#live-stats [data-best="' + name + '"]', next); } }
  function paintStats(stats) {
    $$("#live-stats [data-stat]").forEach(function (node) { node.textContent = fmt.num(stats[node.dataset.stat]); });
    const leaders = stats.leaders || {};
    followers = stats.followers;
    if (!followers) best("followers", null);
    if (!stats.gifts) best("gifts", null);
    RANKS.forEach(function (kind) {
      const who = leaders[kind];
      best(kind, who ? html`${avatar(who.avatar_url, who.nickname, 16)}<b data-notranslate dir="auto">${who.nickname}</b>${kind === "time" ? "" : html`<span class="shrink-0" data-notranslate>${fmt.num(who.value)}</span>`}` : null);
    });
    $("#live-stats [data-longest]").textContent = leaders.time ? span(leaders.time.value) : "–";
    const here = stats.here || { count: 0, faces: [] };
    best("viewers", here.count ? html`<span class="lv-faces">${here.faces.map(function (who) { return avatar(who.avatar_url, who.nickname, 16); })}</span>${here.count > here.faces.length ? html`<span data-notranslate>+${here.count - here.faces.length}</span>` : ""}` : null);
    if (rank && !$("#top-modal").classList.contains("hidden")) refreshRank();
  }
  function paintGift(gifts) {
    const top = gifts && gifts.top_gift;
    best("gifts", top ? html`<span class="lv-gift" data-notranslate>${top.gift}</span><b data-notranslate dir="auto">${top.nickname || top.username}</b>` : null);
  }
  let followers = 0;
  function paintFollower(lastx) {
    const last = followers && lastx ? lastx.follower : null;       // it is remembered from the last stream, the count is not
    best("followers", last ? html`${avatar(last.avatar_url, last.nickname || last.username, 16)}<b data-notranslate dir="auto">${last.nickname || last.username}</b>` : null);
  }

  const did = function (sign) {
    return { chat: TN.t("wrote"), emote: TN.t("wrote"), gift: TN.t("sent a gift"), like: TN.t("liked"), follow: TN.t("followed"), share: TN.t("shared the stream"), subscribe: TN.t("subscribed"), join: TN.t("joined") }[sign] || TN.t("was active");
  };
  function lastSign(who) {
    if (who.ago === null) return TN.t("in TikTok's own viewer list");
    return did(who.sign) + " · " + (who.ago < 60 ? TN.t("just now") : TN.t("{0} min ago", [Math.floor(who.ago / 60)]));
  }

  /** The names of the numbers are longer in some languages: a little smaller instead of cut off. */
  function fitLabels() {
    $$("#live-stats .tn-stat-label").forEach(function (label) {
      label.style.fontSize = "";
      if (label.clientWidth && label.scrollWidth > label.clientWidth) label.style.fontSize = Math.max(9, 11.4 * label.clientWidth / label.scrollWidth) + "px";
    });
  }
  window.addEventListener("resize", TN.debounce(fitLabels, 150));

  // ── The ranking behind a number ──────────────────────────────────────────
  let rank = "";
  async function loadRank() {
    const data = await api("/api/stats/top?limit=" + (rank === "here" ? 200 : 30) + "&by=" + rank, { quiet: true });
    if (data.by !== rank) return;
    const now = rank === "here";
    $("#top-summary").textContent = !now ? "" : data.total > data.known ? TN.t("{0} are watching, {1} of them are known by name. The others watch silently.", [fmt.num(data.total), fmt.num(data.known)])
      : TN.t("{0} are here and known by name.", [fmt.num(data.known)]);
    $("#top-summary").classList.toggle("hidden", !now);
    $$("#top-tabs button").forEach(function (tab) { tab.classList.toggle("active", tab.dataset.by === rank); tab.setAttribute("aria-pressed", String(tab.dataset.by === rank)); });
    $$("#top-table [data-col]").forEach(function (cell) { cell.classList.toggle("text-white", cell.dataset.col === rank); });
    const row = function (who, index, under) {
      const cell = function (kind) { return html`<td class="text-right tabular-nums ${kind === rank ? "font-bold text-white" : "text-gray-400"}" data-notranslate>${kind === "time" ? span(who.time) : fmt.num(who[kind])}</td>`; };
      return html`<tr><td class="w-10 text-gray-500 font-bold">${index === null ? "" : index + 1}</td><td><div class="flex items-center gap-2 min-w-0">${avatar(who.avatar_url, who.nickname, 28)}<b class="text-white truncate max-w-[180px]" data-notranslate dir="auto">${who.nickname}</b>
        <span class="tn-badge shrink-0 ${who.new ? "bg-brand-500/20 text-brand-300" : ""}">${who.new ? TN.t("new") : TN.t("regular")}</span></div>
        ${under ? html`<div class="text-xs text-gray-400 mt-0.5 pl-9">${under}</div>` : ""}</td>${RANKS.map(cell)}</tr>`;
    };
    setHTML("#top-rows", html`${data.viewers.map(function (who, index) { return row(who, index, now ? lastSign(who) : ""); })}`);
    // Who went quiet, folded away: they may have left or just watch.
    const recent = now ? data.recent : [];
    $("#top-recent-head").classList.toggle("hidden", !recent.length);
    $("#top-recent-count").textContent = recent.length;
    $("#top-recent-rows").classList.toggle("hidden", !recent.length || $("#top-recent").getAttribute("aria-expanded") !== "true");
    setHTML("#top-recent-rows", html`${recent.map(function (who) { return row(who, null, TN.t("last seen {0} min ago", [Math.max(1, Math.floor(who.ago / 60))])); })}`);
    const nobody = !data.viewers.length && !recent.length;
    $("#top-empty").classList.toggle("hidden", !nobody);
    $("#top-table").classList.toggle("hidden", nobody);
  }
  let rankTimer = null;                                       // not a debounce: in a busy stream the numbers change every second
  function refreshRank() { if (!rankTimer) rankTimer = setTimeout(function () { rankTimer = null; loadRank().catch(function () {}); }, 1500); }
  TN.on("live.recent", function (button) {
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    $("#top-recent-rows").classList.toggle("hidden", !open);
  });
  TN.on("live.top", function (tile) { rank = tile.dataset.by; TN.modal.open("top-modal"); return loadRank(); });
  const feed = TN.gather("#live-feed", { keep: FEED_LIMIT, added: paintEmpty }), said = TN.gather("#live-chat", { keep: FEED_LIMIT, added: paintEmpty });
  function paintEmpty() { ["#live-feed", "#live-chat"].forEach(function (id) { $(id + "-empty").classList.toggle("hidden", $(id).children.length > 0); }); }
  function feedRow(e) {
    const kind = KINDS[e.type];
    if (!kind) return null;
    const name = e.nickname || e.username || "TikNova";
    const time = fmt.clock(e.created_at || new Date().toISOString());
    return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-gray-800/60 tn-fade" title="${time}" data-key="${[e.type, e.username, e.gift || e.label, e.gift && e.count, time].join("|")}">
      <i class="fa-solid ${kind[0]} ${kind[1]} w-4 text-center"></i>${avatar(e.avatar_url, name, 26)}
      <span class="text-sm min-w-0 truncate" title="${name + " " + kind[2](e)}"><b class="text-white"><bdi>${name}</bdi></b> <span class="text-gray-400">${kind[2](e)}</span></span>
      <span class="ml-auto text-[11px] text-gray-400 shrink-0">${time}</span></div>`;
  }
  function chatRow(m) {
    const name = m.nickname || m.username;
    const badge = m.bot ? "bot" : m.roles && m.roles.moderator ? "shield" : m.roles && m.roles.subscriber ? "star" : "";
    return html`<div class="relative flex items-start gap-3 px-2 py-1.5 rounded-lg hover:bg-gray-800/60 tn-fade" data-key="${m.id || ""}" data-chat-id="${m.bot ? "" : m.id || ""}" data-user="${m.bot ? "" : m.username || ""}" data-name="${name}" data-language="${m.language || ""}">
      ${avatar(m.avatar_url, name, 26)}
      <div class="text-sm min-w-0 flex-1 break-words" data-chat-body><b class="${m.bot ? "text-brand-300" : m.is_command ? "text-pink-400" : "text-white"} inline-flex items-center gap-1 align-middle max-w-full [overflow-wrap:anywhere]">${badge ? raw(ART.svg(badge, 14)) : ""}<bdi>${name}</bdi></b>
      <span class="text-gray-300" dir="auto" data-chat-text>${m.message}</span>${m.translated ? TN.translation.line(m.translated, m.language) : ""}</div>
      ${m.bot ? "" : TN.moderation.tools()}${m.bot || m.is_command ? "" : TN.translation.arrow()}</div>`;
  }
  function paintState() {
    const status = TN.status;
    const labels = { connected: "Connected", paused: "Paused", connecting: "Connecting…", offline: "Offline", error: "Problem", idle: "Not connected" };
    const badge = $("#live-state");
    badge.textContent = labels[status.state] || status.state;
    badge.className = "tn-badge " + (status.state === "connected" ? "bg-emerald-500/20 text-emerald-300" : status.state === "error" ? "bg-red-500/20 text-red-300" : status.state === "paused" ? "bg-amber-500/20 text-amber-300" : "");
    const active = status.state === "connected" || status.state === "paused" || status.state === "connecting" || status.state === "offline";
    $("#live-connect").classList.toggle("hidden", active || !status.username);
    $("#live-disconnect").classList.toggle("hidden", !active);
    $("#live-setup").classList.toggle("hidden", !!status.username);
  }

  async function fill() {
    feed.mark(); said.mark();
    const [stats, events, chat] = await Promise.all([api("/api/stats"), api("/api/events?limit=40&live=1"), api("/api/chat?limit=40&live=1")]);
    paintStats(stats.stats); paintGift(stats.gifts); paintFollower(stats.lastx);
    feed.fill(html`${events.events.reverse().map(function (e) {
      return feedRow({ type: e.type, username: e.username, nickname: e.nickname, avatar_url: e.avatar_url, created_at: e.created_at,
        gift: e.data.gift, count: e.data.repeat_count, diamonds_total: (e.data.diamonds || 0) * (e.data.repeat_count || 1), to_guest: e.data.to_guest, label: e.data.label });
    })}`);
    said.fill(html`${chat.messages.reverse().map(function (m) { return chatRow(Object.assign({ bot: m.username === "TikNova" }, m)); })}`);
    paintEmpty();
  }

  TN.tab("live", {
    async init() {
      document.addEventListener("tn:status", paintState);
      $$("#live-stats .tn-stat-label").forEach(function (label) { label.title = label.textContent; });      // in a small window a long word is cut
      ["#live-feed", "#live-chat"].forEach(function (id) {      // the newest line stays in view when the list gets smaller
        const box = $(id);
        let end = true;
        box.addEventListener("scroll", function () { end = box.scrollHeight - box.scrollTop - box.clientHeight < 60; });
        new ResizeObserver(function () { if (end) box.scrollTop = box.scrollHeight; }).observe(box);
      });
      TN.socket.on("stats", paintStats);
      TN.socket.on("gift_stats", paintGift);
      TN.socket.on("last_x_update", function (entry) { if (entry.slot !== "follower") return; if (entry.username) followers = followers || 1; paintFollower({ follower: entry.username ? entry : null }); });      // nobody: that viewer was removed
      TN.socket.on("live_cleared", function (data) { (data.what === "chat" ? said : feed).clear(); paintEmpty(); });
      TN.socket.on("live_event", function (e) { const row = feedRow(e); if (row) feed.add(row); });
      TN.socket.on("chat_message", function (m) { said.add(chatRow(m)); });
      TN.socket.on("chatbot_message", function (m) { said.add(chatRow({ id: m.id, nickname: "TikNova", avatar_url: "/static/icon-96.png", message: m.text, bot: true })); });
      const again = function () { return fill().catch(function () {}); };      // the reason was shown
      document.addEventListener("tn:back", again);             // what happened while the app was away
      paintState();
      setInterval(async function () {                          // the time people have been here goes on without any event
        if (!document.hidden && !$("#section-live").classList.contains("hidden")) try { paintStats((await api("/api/stats", { quiet: true })).stats); } catch (error) { /* the app is restarting */ }
      }, 30000);
      await again();
    },
    show() { fitLabels(); ["#live-feed", "#live-chat"].forEach(function (id) { $(id).scrollTop = $(id).scrollHeight; }); },
  });

  TN.on("live.connect", async function () { await post("/api/tiktok/connect"); TN.toast("Connecting to TikTok…"); });
  TN.on("live.disconnect", async function () { await post("/api/tiktok/disconnect"); await TN.loadStatus(); });
  TN.on("live.resetStats", async function () {
    if (!(await TN.confirm({ title: "Reset this stream's counters?", message: "All numbers and rankings of this stream start again at zero. Coins of viewers are not touched.", confirmText: "Reset" }))) return;
    paintStats((await post("/api/stats/reset")).stats);
    paintGift(null);
  });
  TN.on("live.clear", function (button) { return post("/api/live/clear", { what: button.dataset.what }); });
  function openTest(open) {
    $("#live-test-panel").classList.toggle("hidden", !open);
    $("#live-test").setAttribute("aria-expanded", String(open));
    $("#live-test").classList.toggle("!border-brand-500", open);
    if (open) $("#sim-username").focus(); else $("#live-test").focus();
  }
  TN.on("live.test", function () { openTest($("#live-test-panel").classList.contains("hidden")); });
  $("#live-test-panel").addEventListener("keydown", function (event) { if (event.key === "Escape") openTest(false); });
  TN.on("live.sim", async function (button) {
    const fields = TN.form.read("#sim-fields");
    const payload = { type: button.dataset.type, username: fields.username.trim(), follower: $("#sim-follower").checked,
      subscriber: $("#sim-subscriber").checked, moderator: $("#sim-moderator").checked, fan_level: Number($("#sim-fan").value) || 0 };
    if (payload.type === "gift") Object.assign(payload, { gift: fields.gift || "Rose", diamonds: fields.diamonds || 0, count: fields.count || 1 });
    if (payload.type === "like") payload.count = (fields.count || 1) * 5;
    if (payload.type === "chat") payload.message = fields.message || "Hello!";
    await post("/api/simulate", payload);
  });
})();
