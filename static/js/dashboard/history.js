/* Song History tab. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt } = TN;
  const PAGE = 50;
  let page = 1, rows = [], asked = 0;

  function paint() {
    setHTML("#history-body", html`${rows.map(function (s) {
      return html`<tr data-id="${s.id}"><td><input type="checkbox" data-change="history.select" aria-label="Select"></td>
        <td><div class="flex items-center gap-3"><img src="${s.thumbnail_url}" alt="" class="w-16 aspect-video object-cover rounded" loading="lazy">
          <div class="min-w-0"><div class="font-bold text-white truncate max-w-[15rem] 2xl:max-w-md">${s.title}</div><div class="text-xs text-gray-400">${s.platform === "spotify" ? raw('<i class="fa-brands fa-spotify text-green-400 mr-1"></i>') : ""}<span data-notranslate>${s.channel || ""}${s.duration ? " · " + fmt.duration(s.duration) : ""}</span></div></div></div></td>
        <td>${s.requester ? html`<span class="text-purple-300" data-notranslate>@${s.requester}</span>` : html`<span class="text-gray-500">You, in Spotify</span>`}</td><td class="text-gray-400 whitespace-nowrap">${fmt.date(s.played_at)}</td>
        <td class="text-right whitespace-nowrap">${s.requester ? html`<button type="button" class="tn-icon-btn hover:!text-red-400" data-action="history.block" title="Never play this song again"><i class="fa-solid fa-ban"></i></button> ` : ""}<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="history.readd"><i class="fa-solid fa-rotate-right"></i> Play again</button></td></tr>`; })}`);
    $("#history-empty").classList.toggle("hidden", rows.length > 0);
    $("#history-all").checked = false;
    $("#history-delete").disabled = true;
  }
  async function load(reset) {
    if (reset) { page = 1; asked += 1; }
    const mine = asked;
    const data = await api("/api/history?page=" + page + "&limit=" + PAGE + "&search=" + encodeURIComponent($("#history-search").value.trim()));
    if (mine !== asked) return;                               // a newer list was asked for meanwhile
    rows = reset ? data.history : rows.concat(data.history);
    $("#history-more").classList.toggle("hidden", rows.length >= data.total);
    paint();
  }
  const selected = function () { return $$("#history-body input:checked").map(function (box) { return Number(box.closest("[data-id]").dataset.id); }); };
  TN.tab("history", {
    init() {
      // A song that starts or ends is added while the page is open, unless something is ticked or the list was scrolled further.
      const again = TN.debounce(function () { if (!$("#section-history").classList.contains("hidden") && !selected().length && page === 1) load(true).catch(function () {}); }, 400);
      TN.socket.on("queue_update", again);
      TN.socket.on("history_update", again);
      TN.socket.on("music_settings", function (next) { $("#history-spotify").checked = next.log_spotify; });
    },
    async show() { $("#history-spotify").checked = (await api("/api/songs/config")).config.log_spotify; await load(true); },
  });
  TN.on("history.spotify", function (box) { return post("/api/songs/config", { log_spotify: box.checked }); });
  TN.on("history.search", TN.debounce(function () { load(true).catch(function () {}); }, 300));
  TN.on("history.more", function () { page += 1; return load(false); });
  TN.on("history.select", function () { $("#history-delete").disabled = selected().length === 0; });
  TN.on("history.selectAll", function (box) { $$("#history-body input[type=checkbox]").forEach(function (b) { b.checked = box.checked; }); $("#history-delete").disabled = selected().length === 0; });
  TN.on("history.deleteSelected", async function () {
    const ids = selected();
    if (!(await TN.confirm({ title: TN.count(ids.length, "Delete {0} song from the history?", "Delete {0} songs from the history?"), message: "This cannot be undone." }))) return;
    await post("/api/history/delete", { ids: ids });
    await load(true);
  });
  TN.on("history.clear", async function () {
    if (!(await TN.confirm({ title: "Clear the whole history?", message: "The list is emptied. The charts keep their numbers.", confirmText: "Clear" }))) return;
    await post("/api/history/clear");
    await load(true);
  });
  TN.on("history.block", async function (button) {
    await post("/api/songs/block", { id: Number(button.closest("[data-id]").dataset.id) });
    TN.toast("Viewers cannot request this song any more.", "success");
  });
  TN.on("history.readd", async function (button) {
    const id = Number(button.closest("[data-id]").dataset.id);
    await post("/api/history/readd", { id: id });
    TN.toast("Added to the queue.", "success");
  });
})();
