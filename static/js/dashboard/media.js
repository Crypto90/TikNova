/* Alert Media tab: pictures, GIFs and clips for visual alerts. */
"use strict";
(function () {
  const { $, html, setHTML, api, post } = TN;
  async function load() {
    const files = (await api("/api/media")).files;
    setHTML("#media-grid", html`${files.map(function (name) {
      const url = "/user/media/" + encodeURIComponent(name);
      const isVideo = /\.(mp4|webm)$/i.test(name);
      return html`<div class="tn-card !p-3 flex flex-col gap-2 group" data-file="${name}">
        <div class="h-28 rounded-lg bg-black/50 flex items-center justify-center overflow-hidden">
          ${isVideo ? html`<video src="${url}" class="max-h-full max-w-full" muted loop playsinline onmouseenter="this.play()" onmouseleave="this.pause()"></video>`
                    : html`<img src="${url}" alt="" class="max-h-full max-w-full object-contain" loading="lazy">`}</div>
        <div class="flex items-center gap-1"><span class="text-xs font-bold text-gray-300 truncate flex-1" title="${name}">${name}</span>
          <button type="button" class="tn-icon-btn" data-action="media.rename" title="Rename"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="media.remove" title="Delete"><i class="fa-solid fa-trash"></i></button></div>
      </div>`; })}`);
    $("#media-empty").classList.toggle("hidden", files.length > 0);
  }
  const fileOf = function (element) { return element.closest("[data-file]").dataset.file; };
  TN.tab("media", { show: load });
  TN.on("media.pick", function () { $("#media-upload").click(); });
  TN.on("media.upload", async function (input) {
    let added = 0;
    for (const file of Array.from(input.files)) {
      const data = new FormData(); data.append("file", file);
      try { await api("/api/media/upload", { method: "POST", body: data }); added += 1; } catch (error) { /* the reason was shown */ }
    }
    input.value = "";
    if (added) TN.toast(TN.count(added, "{0} file added.", "{0} files added."), "success");
    await load();
  });
  TN.on("media.rename", async function (element) {
    const old = fileOf(element);
    const wanted = await TN.prompt({ title: "Rename file", label: "New name", value: old.replace(/\.[^.]+$/, "") });
    if (!wanted || !wanted.trim()) return;
    const used = (await post("/api/media/rename", { old_name: old, new_name: wanted.trim() })).rules;
    if (used) TN.toast(TN.count(used, "Renamed. {0} rule uses the new name.", "Renamed. {0} rules use the new name."), "success");
    await load();
  });
  TN.on("media.remove", async function (element) {
    const name = fileOf(element);
    if (!(await TN.confirm({ title: "Delete this file?", message: TN.t("{0} will be removed. Alerts that use it will show without a picture.", [name]) }))) return;
    await post("/api/media/delete", { filename: name });
    await load();
  });
})();
