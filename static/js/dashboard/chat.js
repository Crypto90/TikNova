/* Chat Log tab: everything written in chat, searchable, updated live. */
"use strict";
(function () {
  const { $, html, raw, api, post, fmt, avatar } = TN;
  const PAGE = 60;
  let page = 1;

  function row(m) {
    const name = m.nickname || m.username;
    const bot = m.username === "TikNova";
    return html`<div class="flex gap-3 p-2 rounded-lg ${m.is_command ? "bg-pink-500/10 border border-pink-500/20" : "hover:bg-gray-800/50"}" data-id="${m.id}"
        data-chat-id="${bot ? "" : m.id}" data-user="${bot ? "" : m.username}" data-name="${name}" data-language="${m.language || ""}">
      ${avatar(m.avatar_url, name, 36)}
      <div class="min-w-0 flex-1"><div class="flex items-baseline gap-2 flex-wrap">
        ${bot ? html`<span class="font-bold text-sm text-brand-300 inline-flex items-center gap-1">${raw(ART.svg("bot", 16))} TikNova</span>`
              : html`<a href="https://www.tiktok.com/@${m.username}" data-action="app.open" data-url="https://www.tiktok.com/@${m.username}" class="font-bold text-sm ${m.is_command ? "text-pink-400" : "text-gray-100"} hover:underline">${name}</a>`}
        <span class="text-[11px] text-gray-500">${fmt.date(m.created_at)}</span>
        ${m.is_command ? html`<span class="tn-badge bg-pink-500/20 text-pink-300">command</span>` : ""}</div>
        <div data-chat-body><div class="text-sm text-gray-300 break-words whitespace-pre-wrap" data-chat-text>${m.message}</div>${m.translated ? TN.translation.line(m.translated, m.language) : ""}</div></div>
      ${bot || m.is_command ? "" : TN.translation.arrow()}</div>`;
  }
  const filtered = function () { return $("#chat-search").value.trim() !== "" || $("#chat-commands").checked; };
  async function load(reset) {
    if (reset) page = 1;
    const data = await api("/api/chat?page=" + page + "&limit=" + PAGE + "&search=" + encodeURIComponent($("#chat-search").value.trim()) + "&commands_only=" + $("#chat-commands").checked);
    const list = $("#chat-list");
    const markup = html`${data.messages.slice().reverse().map(row)}`.value;  // the API returns newest first
    if (reset) { list.innerHTML = markup; list.scrollTop = list.scrollHeight; }
    else { const before = list.scrollHeight; list.insertAdjacentHTML("afterbegin", markup); list.scrollTop = list.scrollHeight - before; }
    $("#chat-more-bar").classList.toggle("hidden", page * PAGE >= data.total);
    $("#chat-empty").classList.toggle("hidden", list.children.length > 0);
    list.classList.toggle("hidden", list.children.length === 0);
  }
  function append(message) {
    if ($("#section-chat").classList.contains("hidden") || filtered()) return;  // a filtered view is refreshed by its own search
    const list = $("#chat-list");
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.classList.remove("hidden"); $("#chat-empty").classList.add("hidden");
    list.insertAdjacentHTML("beforeend", row(message).value);
    while (list.children.length > 600) list.firstElementChild.remove();
    if (stick) list.scrollTop = list.scrollHeight;
  }
  TN.tab("chat", {
    init() {
      TN.socket.on("chat_message", append);
      TN.socket.on("chatbot_message", function (m) { append({ id: m.id, username: "TikNova", nickname: "TikNova", avatar_url: "/static/icon.png", message: m.text, created_at: m.created_at }); });
    },
    show() { return load(true); },
  });
  TN.on("chat.reload", function () { return load(true); });
  TN.on("chat.search", TN.debounce(function () { load(true).catch(function () {}); }, 300));
  TN.on("chat.more", function () { page += 1; return load(false); });
  TN.on("chat.clear", async function () {
    if (!(await TN.confirm({ title: "Clear the chat log?", message: "All stored chat messages are deleted. This cannot be undone.", confirmText: "Clear" }))) return;
    await post("/api/chat/clear");
    await load(true);
  });
})();
