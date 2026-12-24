/* Song Requests tab: queue, manual search, limits and the player's look. */
"use strict";
(function () {
  const { $, html, raw, setHTML, api, post, fmt, overlayUrl, linkUrl } = TN;

  let noted = "";
  /** Why no song is heard although one waits, with the way out: the same words as in the music panel of the Live page (music.js). */
  function paintNote() {
    const note = TN.whyQuiet(), next = note ? note.value : "";
    if (next === noted) return;                               // a new node would swallow a click on its button
    noted = next;
    $("#songs-note").classList.toggle("hidden", !note);
    if (note) setHTML("#songs-note", note);
  }
  function paintQueue(data) {
    const queue = data.queue || [];
    const current = queue.find(function (s) { return s.is_playing; });
    const waiting = queue.filter(function (s) { return !s.is_playing; });
    const paused = data.playback_state === "paused";
    $("#songs-pause").innerHTML = paused ? '<i class="fa-solid fa-play"></i> Resume' : '<i class="fa-solid fa-pause"></i> Pause';
    setHTML("#songs-now", current
      ? html`<div class="flex items-center gap-4 w-full"><img src="${current.thumbnail_url}" alt="" class="w-32 aspect-video object-cover rounded-lg shadow-lg">
          <div class="min-w-0"><div class="font-bold text-white text-lg leading-tight line-clamp-2">${current.title}</div>
          <div class="text-sm text-gray-400 mt-1">Requested by <b class="text-purple-300">@${current.requester}</b>${current.duration ? " · " + fmt.duration(current.duration) : ""}${paused ? html` · <span class="text-amber-400 font-bold">paused</span>` : ""}</div></div>
          <button type="button" class="tn-icon-btn hover:!text-red-400 ml-auto shrink-0" data-id="${current.id}" data-action="songs.block" title="Never play this song again"><i class="fa-solid fa-ban"></i></button></div>`
      : html`<p class="text-gray-400">${paused ? html`Paused. Requests wait until you press play.` : waiting.length ? html`Nothing is playing` : html`Nothing is playing. The next request starts automatically.`}</p>`);
    paintNote();
    $("#songs-count").textContent = waiting.length ? "(" + waiting.length + ")" : "";
    setHTML("#songs-queue", html`${waiting.map(function (s, index) {
      return html`<tr data-id="${s.id}"><td class="w-10 text-gray-500 font-bold">${index + 1}</td>
        <td><div class="flex items-center gap-3"><img src="${s.thumbnail_url}" alt="" class="w-16 aspect-video object-cover rounded" loading="lazy">
          <div class="min-w-0"><div class="font-bold text-white truncate max-w-md">${s.title}</div><div class="text-xs text-gray-400">${s.channel || ""}</div></div></div></td>
        <td class="text-purple-300">@${s.requester}</td><td class="tabular-nums text-gray-400">${s.duration ? fmt.duration(s.duration) : ""}</td>
        <td class="text-right whitespace-nowrap"><button type="button" class="tn-icon-btn ${index ? "" : "opacity-20"}" aria-disabled="${!index}" data-action="songs.first" title="Play next" aria-label="Play next"><i class="fa-solid fa-arrow-up"></i></button>
          <button type="button" class="tn-icon-btn" data-action="songs.play" title="Play now" aria-label="Play now"><i class="fa-solid fa-play"></i></button>
          <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="songs.block" title="Never play this song again"><i class="fa-solid fa-ban"></i></button>
          <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="songs.remove" title="Remove from queue"><i class="fa-solid fa-xmark"></i></button></td></tr>`; })}`);
    $("#songs-empty").classList.toggle("hidden", waiting.length > 0);
  }
  function paintBlocked(config) {
    if (!$("#songs-blocked").contains(document.activeElement)) TN.form.fill("#songs-blocked", Object.assign({}, config, { blocked_words: config.blocked_words.join("\n"), blocked_viewers: config.blocked_viewers.join("\n") }));
    setHTML("#songs-blocked-list", config.blocked_songs.length ? html`${config.blocked_songs.slice().reverse().map(function (s) {
      return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg odd:bg-gray-800/40" data-video="${s.video_id}"><span class="text-gray-300 truncate flex-1" data-notranslate dir="auto">${s.title}</span>
        <button type="button" class="tn-icon-btn" data-action="songs.allow" title="May be requested again"><i class="fa-solid fa-xmark"></i></button></div>`; })}`
      : html`<p class="tn-hint">No song is blocked. Every song in the queue and in the history has a button for it.</p>`);
  }
  async function loadConfig() {
    const [config, settings] = await Promise.all([api("/api/songs/config"), api("/api/settings")]);
    paintBlocked(config.config);
    $("#songs-enabled").checked = config.config.enabled;
    $("#songs-here").checked = config.config.here;
    $("#songs-own").checked = config.config.show_spotify;
    TN.form.fill("#songs-config", Object.assign({}, config.config, { max_minutes: Math.round(config.config.max_duration / 60) }));
    TN.fanField("#songs-fan-field");
    $("#songs-example").textContent = TN.t("{0} song name", [config.config.command]);
    $("#songs-theme").value = settings.theme;
    $("#songs-url").value = linkUrl("/widget");
    $("#songs-preview").src = overlayUrl("/widget", { preview: 1, theme: settings.theme });
  }
  TN.tab("songs", {
    init() {
      TN.socket.on("queue_update", paintQueue);
      document.addEventListener("tn:music", paintNote);
      TN.socket.on("music_settings", function (next) { $("#songs-here").checked = next.here; $("#songs-own").checked = next.show_spotify; paintBlocked(next); });
      TN.socket.on("song_request_result", function (r) { if (!r.success) TN.toast(TN.t("Request by @{0}: {1}", [r.requester, TN.t(r.message)]), "info"); });
    },
    async show() { await Promise.all([loadConfig(), api("/api/queue").then(paintQueue)]); },
    hide() { $("#songs-preview").removeAttribute("src"); },
  });
  TN.on("songs.config", async function () {
    TN.fanField("#songs-fan-field");
    const f = TN.form.read("#songs-config");
    const result = await post("/api/songs/config", { enabled: $("#songs-enabled").checked, command: f.command, max_per_user: f.max_per_user || 0, who: f.who, fan_level: f.fan_level || 1, cost: f.cost || 0,
      max_duration: (f.max_minutes || 0) * 60, queue_limit: f.queue_limit || 0 });
    $("#songs-command").value = result.config.command;
    $("#songs-example").textContent = TN.t("{0} song name", [result.config.command]);
  });
  TN.on("songs.here", function (box) { return post("/api/songs/config", { here: box.checked }); });
  TN.on("songs.own", function (box) { return post("/api/songs/config", { show_spotify: box.checked }); });
  TN.on("songs.play", function (button) { if (!TN.idle(button)) return post("/api/music/play_now", { value: Number(button.closest("[data-id]").dataset.id) }); });
  TN.on("songs.first", function (button) { if (!TN.idle(button)) return post("/api/action", { action: "first", id: Number(button.closest("[data-id]").dataset.id) }); });
  TN.on("songs.control", function (button) { return post("/api/action", { action: button.dataset.do }); });
  TN.on("songs.remove", function (button) { if (!TN.idle(button)) return post("/api/action", { action: "remove", id: Number(button.closest("[data-id]").dataset.id) }); });
  TN.on("songs.block", function (button) { if (!TN.idle(button)) return post("/api/songs/block", { id: Number(button.closest("[data-id]").dataset.id) }); });
  TN.on("songs.allow", function (button) { return post("/api/songs/block", { video_id: button.closest("[data-video]").dataset.video, allow: true }); });
  TN.on("songs.blocked", function () { return post("/api/songs/config", TN.form.read("#songs-blocked")); });
  TN.on("songs.clear", async function () {
    if (!(await TN.confirm({ title: "Clear the queue?", message: "All waiting songs and the current one are removed.", confirmText: "Clear" }))) return;
    await post("/api/action", { action: "clear" });
  });
  TN.on("songs.theme", async function (select) {
    await post("/api/settings", { theme: select.value });
    $("#songs-preview").src = overlayUrl("/widget", { preview: 1, theme: select.value });
  });
  let results = [];
  TN.on("songs.search", async function () {
    const query = $("#songs-query").value.trim();
    if (!query) return;
    const button = $("#songs-search-btn");
    button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Searching';
    try {
      results = (await post("/api/search", { query: query })).results;
      const box = $("#songs-results");
      box.classList.remove("hidden");
      setHTML(box, results.length ? html`${results.map(function (r, index) {
        return html`<div class="bg-black/40 border border-gray-800 rounded-lg overflow-hidden flex flex-col">
          <img src="${r.thumbnail_url}" alt="" class="w-full aspect-video object-cover" loading="lazy">
          <div class="p-2 flex flex-col gap-1 flex-1"><div class="text-xs font-bold text-white line-clamp-2" title="${r.title}" data-own-title>${r.title}</div>
            <div class="text-[11px] text-gray-400 truncate">${r.channel}${r.duration ? " · " + fmt.duration(r.duration) : ""}</div>
            <button type="button" class="tn-btn-primary tn-btn-sm mt-auto" data-action="songs.add" data-index="${index}"><i class="fa-solid fa-plus"></i> Add</button></div></div>`; })}`
        : html`<p class="text-gray-500 col-span-full">Nothing found. Try other words or a direct link.</p>`);
    } finally { button.disabled = false; button.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i> Search'; }
  });
  TN.on("songs.add", async function (button) {
    await post("/api/add_manual", results[Number(button.dataset.index)]);
    button.disabled = true; button.innerHTML = '<i class="fa-solid fa-check"></i> Added';
  });
})();
