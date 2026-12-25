/* What has to go from the stream: the buttons next to every chat message (the first of them reads it aloud, see tts.js), the list of
   ignored viewers, and the buttons that stop a sound or speech. The server tells every page (tiknova/moderation.py). */
"use strict";
(function () {
  const { $$, html, api, post } = TN;

  /** The buttons of a chat message. The row carries its number and who wrote it. */
  function tools() {
    return html`<span class="tn-mod"><button type="button" class="tn-icon-btn" data-action="tts.readMessage" title="Read this message aloud" aria-label="Read this message aloud"><i class="fa-solid fa-volume-high"></i></button>
      <button type="button" class="tn-icon-btn" data-action="moderation.hide" title="Take this message off the stream" aria-label="Take this message off the stream"><i class="fa-solid fa-eye-slash"></i></button>
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="moderation.ignore" title="Ignore this viewer" aria-label="Ignore this viewer"><i class="fa-solid fa-user-slash"></i></button></span>`;
  }
  TN.moderation = { tools: tools };

  // The line stays in the streamer's own lists, struck out: they still see what it was and who wrote it.
  TN.socket.on("chat_removed", function (gone) {
    TN.flushRows();                                 // the message may have come a moment ago and wait for its place
    $$("[data-chat-id]").forEach(function (row) {
      if (gone.ids.includes(Number(row.dataset.chatId)) || (row.dataset.user && gone.usernames.includes(row.dataset.user))) row.classList.add("tn-gone");
    });
  });

  // ── Ignored viewers ──────────────────────────────────────────────────────
  function show(viewers) {
    const rows = viewers.map(function (viewer) {
      return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg odd:bg-gray-800/40" data-user="${viewer.username}"><span class="min-w-0 truncate"><b class="text-white" data-notranslate dir="auto">${viewer.nickname}</b>
        <span class="text-gray-500" data-notranslate>@${viewer.username}</span></span><button type="button" class="tn-btn-ghost tn-btn-sm ml-auto shrink-0" data-action="moderation.allow">No longer ignore</button></div>`;
    });
    rows.unshift(html`<form class="flex gap-2 pb-2" data-submit="moderation.add"><input class="tn-input" name="username" placeholder="@username" aria-label="TikTok username" autocomplete="off" spellcheck="false">
      <button type="submit" class="tn-btn-primary shrink-0">Ignore</button></form>`);
    TN.showList("Ignored viewers", "Nothing of these viewers reaches your stream: no chat, no speech, no commands, songs, games, rules or alerts, and their gifts and likes are not counted here.", rows);
  }
  TN.on("moderation.list", async function () { show((await api("/api/ignored")).viewers); });
  TN.on("moderation.add", async function (form) { show((await post("/api/ignored", { username: TN.form.read(form).username })).viewers); });
  TN.on("moderation.allow", async function (button) { show((await post("/api/ignored", { username: button.closest("[data-user]").dataset.user, remove: true })).viewers); });
  TN.on("moderation.ignore", async function (button) {
    const row = button.closest("[data-user]").dataset;
    if (!(await TN.confirm({ title: TN.t("Ignore {0}?", [row.name]), confirmText: "Ignore",
      message: "What this viewer wrote leaves the stream, and nothing they do reaches it any more. You can take it back in the Chat Log under Ignored viewers." }))) return;
    await post("/api/ignored", { username: row.user, nickname: row.name });
    TN.toast(TN.t("{0} is ignored from now on.", [row.name]), "success");
  });

  // ── Off the stream ───────────────────────────────────────────────────────
  TN.on("moderation.hide", function (button) { return post("/api/chat/remove", { id: Number(button.closest("[data-chat-id]").dataset.chatId) }); });
  TN.on("moderation.clear", async function () { await post("/api/chat/remove", { all: true }); TN.toast("The chat on your stream is empty.", "success"); });
  TN.on("moderation.audio", function (button) { return post("/api/audio/" + button.dataset.what); });
})();
