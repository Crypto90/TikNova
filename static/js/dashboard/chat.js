/* Chat Log tab: everything written in chat, searchable, updated live. */
"use strict";
(function () {
  const { $, html, raw, api, post, fmt, avatar } = TN;
  const PAGE = 60;

  function row(m) {
    const name = m.nickname || m.username;
    const bot = m.username === "TikNova";
    return html`<div class="relative flex gap-3 p-2 rounded-lg ${m.is_command ? "bg-pink-500/10 border border-pink-500/20" : "hover:bg-gray-800/50"}" data-id="${m.id}" data-key="${m.id}"
        data-chat-id="${bot ? "" : m.id}" data-user="${bot ? "" : m.username}" data-name="${name}" data-language="${m.language || ""}">
      ${avatar(m.avatar_url, name, 36)}
      <div class="min-w-0 flex-1"><div class="flex items-baseline gap-2 flex-wrap">
        ${bot ? html`<span class="font-bold text-sm text-brand-300 inline-flex items-center gap-1">${raw(ART.svg("bot", 16))} TikNova</span>`
              : html`<a href="https://www.tiktok.com/@${m.username}" data-action="app.open" data-url="https://www.tiktok.com/@${m.username}" class="font-bold text-sm ${m.is_command ? "text-pink-400" : "text-gray-100"} hover:underline">${raw(ART.badges(m.badges, "left", TN.t))}${name}${raw(ART.badges(m.badges, "right", TN.t))}</a>`}
        <span class="text-[11px] text-gray-400">${fmt.date(m.created_at)}</span>
        ${m.is_command ? html`<span class="tn-badge bg-pink-500/20 text-pink-300">command</span>` : ""}</div>
        <div data-chat-body><div class="text-sm text-gray-300 break-words whitespace-pre-wrap" dir="auto" data-chat-text>${m.message}</div>${m.translated ? TN.translation.line(m.translated, m.language) : ""}</div></div>
      ${bot ? "" : TN.moderation.tools()}${bot || m.is_command ? "" : TN.translation.arrow()}</div>`;
  }
  const lines = TN.gather("#chat-list", { keep: 600, reading: 5000, added: function (cut) {      // nothing is taken away where the streamer reads
    $("#chat-list").classList.remove("hidden"); $("#chat-empty").classList.add("hidden");
    if (cut) $("#chat-more-bar").classList.remove("hidden");
  } });
  const filtered = function () { return $("#chat-search").value.trim() !== "" || $("#chat-commands").checked; };
  let asked = 0;
  async function load(reset) {
    const mine = ++asked, list = $("#chat-list"), first = reset ? null : $("[data-id]", list);      // older than the first one shown, however much was written meanwhile
    if (!first) lines.mark();
    const data = await api("/api/chat?limit=" + PAGE + (first ? "&before=" + first.dataset.id : "") + "&search=" + encodeURIComponent($("#chat-search").value.trim()) + "&commands_only=" + $("#chat-commands").checked);
    if (mine !== asked) return;                                               // an older search that took longer than the one after it
    const rows = html`${data.messages.slice().reverse().map(row)}`;          // the API returns newest first
    if (!first) lines.fill(rows);
    else { const before = list.scrollHeight; list.insertAdjacentHTML("afterbegin", rows.value); list.scrollTop = list.scrollHeight - before; }
    $("#chat-more-bar").classList.toggle("hidden", !data.more);
    $("#chat-empty").classList.toggle("hidden", list.children.length > 0);
    list.classList.toggle("hidden", list.children.length === 0);
  }
  function append(message) {
    if ($("#section-chat").classList.contains("hidden") || filtered()) return;  // a filtered view is refreshed by its own search
    lines.add(row(message));
  }
  TN.tab("chat", {
    init() {
      TN.socket.on("chat_message", append);
      TN.socket.on("chatbot_message", function (m) { append({ id: m.id, username: "TikNova", nickname: "TikNova", avatar_url: "/static/icon-96.png", message: m.text, created_at: m.created_at }); });
    },
    show() { return load(true); },
  });
  TN.on("chat.reload", function () { return load(true); });
  TN.on("chat.search", TN.debounce(function () { load(true).catch(function () {}); }, 300));
  TN.on("chat.more", function () { return load(false); });
  TN.on("chat.clear", async function () {
    if (!(await TN.confirm({ title: "Clear the chat log?", message: "All stored chat messages are deleted. This cannot be undone.", confirmText: "Clear" }))) return;
    await post("/api/chat/clear");
    await load(true);
  });
})();
