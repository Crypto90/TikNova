/* Song Charts tab. */
"use strict";
(function () {
  const { $, html, setHTML, api, post, fmt } = TN;
  function bar(label, sub, value, max, image) {
    return html`<div class="flex items-center gap-3">${image ? html`<img src="${image}" alt="" class="w-14 aspect-video object-cover rounded shrink-0" loading="lazy">` : ""}
      <div class="flex-1 min-w-0"><div class="flex justify-between gap-3 text-sm"><span class="font-bold text-white truncate">${label}</span><span class="tabular-nums text-brand-300 font-bold">${fmt.num(value)}</span></div>
      ${sub ? html`<div class="text-[11px] text-gray-500 truncate">${sub}</div>` : ""}
      <div class="h-1.5 rounded-full bg-gray-800 mt-1 overflow-hidden"><div class="h-full bg-brand-500 rounded-full" style="width:${Math.round(value / Math.max(1, max) * 100)}%"></div></div></div></div>`;
  }
  async function load() {
    const data = await api("/api/charts?timeframe=" + encodeURIComponent($("#charts-timeframe").value));
    $("#charts-plays").textContent = fmt.num(data.total_plays);
    $("#charts-users").textContent = fmt.num(data.unique_requesters);
    const empty = html`<p class="text-gray-500 text-sm">Nothing in this time range yet.</p>`;
    const songMax = data.top_songs.length ? data.top_songs[0].plays : 1, userMax = data.top_requesters.length ? data.top_requesters[0].count : 1;
    setHTML("#charts-songs", data.top_songs.length ? html`${data.top_songs.map(function (s) { return bar(s.title, s.channel, s.plays, songMax, s.thumbnail_url); })}` : empty);
    setHTML("#charts-requesters", data.top_requesters.length ? html`${data.top_requesters.map(function (r) { return bar("@" + r.name, "", r.count, userMax, ""); })}` : empty);
  }
  TN.tab("charts", { show: load });
  TN.on("charts.load", load);
  TN.on("charts.reset", async function () {
    if (!(await TN.confirm({ title: "Reset the charts?", message: "All played songs are forgotten, including the history. Songs waiting in the queue stay.", confirmText: "Reset" }))) return;
    await post("/api/charts/reset");
    await load();
  });
})();
