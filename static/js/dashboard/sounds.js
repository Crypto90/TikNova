/* Sounds tab: the sound library with waveforms and a soundboard button. */
"use strict";
(function () {
  const { $, html, setHTML, api, post, fmt } = TN;
  let sounds = [];
  const players = new Map();  // filename -> WaveSurfer

  function destroyPlayers() { players.forEach(function (ws) { ws.destroy(); }); players.clear(); }
  function visible() {
    const term = $("#sound-search").value.trim().toLowerCase();
    const list = sounds.filter(function (s) { return s.filename.toLowerCase().includes(term); });
    const sort = $("#sound-sort").value;
    list.sort(function (a, b) {
      if (sort === "short") return a.duration - b.duration;
      if (sort === "long") return b.duration - a.duration;
      const order = a.filename.localeCompare(b.filename, undefined, { sensitivity: "base" });
      return sort === "name_desc" ? -order : order;
    });
    return list;
  }
  function render() {
    destroyPlayers();
    const list = visible();
    setHTML("#sounds-list", html`${list.map(function (s, index) {
      return html`<div class="tn-card !p-3 flex items-center gap-3" data-file="${s.filename}">
        <button type="button" class="tn-btn-ghost w-10 h-10 !p-0 rounded-full shrink-0" data-action="sounds.toggle" title="Play here"><i class="fa-solid fa-play"></i></button>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-3 mb-1"><span class="font-bold text-sm text-white truncate">${s.filename}</span>
            <span class="text-xs text-gray-400 tabular-nums shrink-0" data-duration>${s.duration ? fmt.duration(s.duration) : ""}</span></div>
          <div class="h-10 rounded bg-black/40 overflow-hidden" id="wave-${index}"></div>
        </div>
        <button type="button" class="tn-icon-btn" data-action="sounds.stream" title="Play on stream now"><i class="fa-solid fa-tower-broadcast text-red-400"></i></button>
        <button type="button" class="tn-icon-btn" data-action="sounds.rename" title="Rename"><i class="fa-solid fa-pen"></i></button>
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="sounds.remove" title="Delete"><i class="fa-solid fa-trash"></i></button>
      </div>`; })}`);
    $("#sounds-empty").classList.toggle("hidden", sounds.length > 0);
    list.forEach(function (s, index) {
      const ws = WaveSurfer.create({ container: "#wave-" + index, waveColor: "#4b5563", progressColor: "#34d399", cursorColor: "#6ee7b7",
        barWidth: 2, barGap: 1, barRadius: 2, height: 40, normalize: true });
      const url = "/user/sounds/" + encodeURIComponent(s.filename);
      const cached = s.peaks && s.peaks.length && s.peaks[0].length;
      if (cached) ws.load(url, s.peaks, s.duration); else ws.load(url);
      ws.on("ready", function () {
        if (cached) return;
        // Remember the waveform so the file is not decoded again next time.
        s.duration = ws.getDuration(); s.peaks = ws.exportPeaks({ maxLength: 600 });
        post("/api/sounds/peaks", { filename: s.filename, peaks: s.peaks, duration: s.duration }).catch(function () {});
        const row = document.querySelector('[data-file="' + CSS.escape(s.filename) + '"] [data-duration]');
        if (row) row.textContent = fmt.duration(s.duration);
      });
      const icon = function (name) { const node = document.querySelector('[data-file="' + CSS.escape(s.filename) + '"] [data-action="sounds.toggle"] i'); if (node) node.className = "fa-solid " + name; };
      ws.on("play", function () { icon("fa-pause"); });
      ws.on("pause", function () { icon("fa-play"); });
      ws.on("finish", function () { icon("fa-play"); });
      players.set(s.filename, ws);
    });
  }
  async function load() { sounds = (await api("/api/sounds")).sounds; render(); }
  const fileOf = function (element) { return element.closest("[data-file]").dataset.file; };

  TN.tab("sounds", { show: load, hide() { players.forEach(function (ws) { ws.pause(); }); } });
  TN.on("sounds.render", TN.debounce(render, 200));
  TN.on("sounds.pick", function () { $("#sound-upload").click(); });
  TN.on("sounds.upload", async function (input) {
    let added = 0;
    for (const file of Array.from(input.files)) {
      const data = new FormData(); data.append("file", file);
      try { await api("/api/sounds/upload", { method: "POST", body: data }); added += 1; } catch (error) { /* the reason was shown */ }
    }
    input.value = "";
    if (added) TN.toast(TN.count(added, "{0} sound added.", "{0} sounds added."), "success");
    await load();
  });
  TN.on("sounds.toggle", function (element) {
    const name = fileOf(element);
    players.forEach(function (ws, key) { if (key !== name && ws.isPlaying()) ws.pause(); });
    players.get(name).playPause();
  });
  TN.on("sounds.stream", async function (element) { await post("/api/sounds/play", { filename: fileOf(element) }); TN.toast("Playing on stream.", "success", 1500); });
  TN.on("sounds.rename", async function (element) {
    const old = fileOf(element);
    const wanted = await TN.prompt({ title: "Rename sound", label: "New name", value: old.replace(/\.[^.]+$/, "") });
    if (!wanted || !wanted.trim()) return;
    const used = (await post("/api/sounds/rename", { old_name: old, new_name: wanted.trim() })).rules;
    if (used) TN.toast(TN.count(used, "Renamed. {0} rule uses the new name.", "Renamed. {0} rules use the new name."), "success");
    await load();
  });
  TN.on("sounds.remove", async function (element) {
    const name = fileOf(element);
    if (!(await TN.confirm({ title: "Delete this sound?", message: TN.t("{0} will be removed. Rules that use it will stop playing it.", [name]) }))) return;
    await post("/api/sounds/delete", { filename: name });
    await load();
  });
})();
