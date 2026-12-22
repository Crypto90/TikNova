/* Song Requests tab: queue, manual search, limits and the player's look. */
"use strict";
(function () {
  const { $, html, raw, setHTML, api, post, fmt, overlayUrl } = TN;

  function paintQueue(data) {
    const queue = data.queue || [];
    const current = queue.find(function (s) { return s.is_playing; });
    const waiting = queue.filter(function (s) { return !s.is_playing; });
    const paused = data.playback_state === "paused";
    $("#songs-pause").innerHTML = paused ? '<i class="fa-solid fa-play"></i> Resume' : '<i class="fa-solid fa-pause"></i> Pause';
    setHTML("#songs-now", current
      ? html`<div class="flex items-center gap-4 w-full"><img src="${current.thumbnail_url}" alt="" class="w-32 aspect-video object-cover rounded-lg shadow-lg">
          <div class="min-w-0"><div class="font-bold text-white text-lg leading-tight line-clamp-2">${current.title}</div>
          <div class="text-sm text-gray-400 mt-1">Requested by <b class="text-purple-300">@${current.requester}</b>${current.duration ? " · " + fmt.duration(current.duration) : ""}${paused ? html` · <span class="text-amber-400 font-bold">paused</span>` : ""}</div></div></div>`
      : html`<p class="text-gray-500">Nothing is playing. The next request starts automatically.</p>`);
    $("#songs-count").textContent = waiting.length ? "(" + waiting.length + ")" : "";
    setHTML("#songs-queue", html`${waiting.map(function (s, index) {
      return html`<tr data-id="${s.id}"><td class="w-10 text-gray-500 font-bold">${index + 1}</td>
        <td><div class="flex items-center gap-3"><img src="${s.thumbnail_url}" alt="" class="w-16 aspect-video object-cover rounded" loading="lazy">
          <div class="min-w-0"><div class="font-bold text-white truncate max-w-md">${s.title}</div><div class="text-xs text-gray-500">${s.channel || ""}</div></div></div></td>
        <td class="text-purple-300">@${s.requester}</td><td class="tabular-nums text-gray-400">${s.duration ? fmt.duration(s.duration) : ""}</td>
        <td class="text-right"><button type="button" class="tn-icon-btn hover:!text-red-400" data-action="songs.remove" title="Remove from queue"><i class="fa-solid fa-xmark"></i></button></td></tr>`; })}`);
    $("#songs-empty").classList.toggle("hidden", waiting.length > 0);
  }
  async function loadConfig() {
    const [config, settings] = await Promise.all([api("/api/songs/config"), api("/api/settings")]);
    $("#songs-enabled").checked = config.config.enabled;
    $("#songs-here").checked = config.config.here;
    TN.form.fill("#songs-config", Object.assign({}, config.config, { max_minutes: Math.round(config.config.max_duration / 60) }));
    $("#songs-example").textContent = TN.t("{0} song name", [config.config.command]);
    $("#songs-theme").value = settings.theme;
    $("#songs-url").value = overlayUrl("/widget");
    $("#songs-preview").src = overlayUrl("/widget", { preview: 1, theme: settings.theme });
  }
  TN.tab("songs", {
    init() { TN.socket.on("queue_update", paintQueue); TN.socket.on("music_settings", function (next) { $("#songs-here").checked = next.here; }); TN.socket.on("song_request_result", function (r) { if (!r.success) TN.toast(TN.t("Request by @{0}: {1}", [r.requester, TN.t(r.message)]), "info"); }); },
    async show() { await Promise.all([loadConfig(), api("/api/queue").then(paintQueue)]); },
    hide() { $("#songs-preview").removeAttribute("src"); },
  });
  TN.on("songs.config", async function () {
    const f = TN.form.read("#songs-config");
    const result = await post("/api/songs/config", { enabled: $("#songs-enabled").checked, command: f.command, max_per_user: f.max_per_user || 0, who: f.who, cost: f.cost || 0,
      max_duration: (f.max_minutes || 0) * 60, queue_limit: f.queue_limit || 0 });
    $("#songs-command").value = result.config.command;
    $("#songs-example").textContent = TN.t("{0} song name", [result.config.command]);
  });
  TN.on("songs.here", function (box) { return post("/api/songs/config", { here: box.checked }); });
  TN.on("songs.control", function (button) { return post("/api/action", { action: button.dataset.do }); });
  TN.on("songs.remove", function (button) { return post("/api/action", { action: "remove", id: Number(button.closest("[data-id]").dataset.id) }); });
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
            <div class="text-[11px] text-gray-500 truncate">${r.channel}${r.duration ? " · " + fmt.duration(r.duration) : ""}</div>
            <button type="button" class="tn-btn-primary tn-btn-sm mt-auto" data-action="songs.add" data-index="${index}"><i class="fa-solid fa-plus"></i> Add</button></div></div>`; })}`
        : html`<p class="text-gray-500 col-span-full">Nothing found. Try other words or a direct link.</p>`);
    } finally { button.disabled = false; button.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i> Search'; }
  });
  TN.on("songs.add", async function (button) {
    await post("/api/add_manual", results[Number(button.dataset.index)]);
    button.disabled = true; button.innerHTML = '<i class="fa-solid fa-check"></i> Added';
  });
})();
