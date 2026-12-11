/* Settings tab and the welcome guide. */
"use strict";
(function () {
  const { $, html, setHTML, api, post } = TN;
  function paintProfiles(profiles) {
    setHTML("#profiles-list", profiles.length ? html`${profiles.map(function (p) {
      return html`<div class="flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg border border-gray-800" data-profile="${p.name}">
        <span class="font-bold text-white flex-1 min-w-0 truncate">${p.name}</span>
        <span class="tn-hint !text-xs">${p.rules} rules · ${p.commands} commands · ${p.goals} goals</span>
        <button type="button" class="tn-btn-primary tn-btn-sm" data-action="settings.loadProfile"><i class="fa-solid fa-right-left"></i> Switch to it</button>
        <button type="button" class="tn-btn-ghost tn-btn-sm" data-action="settings.overwriteProfile" title="Store the current setup under this name">Update</button>
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="settings.dropProfile" title="Delete this profile"><i class="fa-solid fa-trash"></i></button></div>`; })}`
      : html`<p class="tn-hint">No profiles yet.</p>`);
  }
  async function load() {
    paintProfiles((await api("/api/profiles")).profiles);
    const data = await api("/api/settings");
    $("#settings-username").value = data.tiktok_username;
    $("#settings-signkey-state").textContent = data.has_sign_api_key ? "(a key is saved)" : "";
    return data;
  }
  TN.tab("settings", {
    async init() {
      const about = await api("/api/app");
      $("#about-version").textContent = about.version;
      $("#about-data").textContent = about.data_dir;
      $("#about-origin").textContent = window.location.origin;
    },
    show: load,
  });
  TN.on("settings.save", async function () {
    const body = { tiktok_username: $("#settings-username").value.trim().replace(/^@/, ""), reconnect: true };
    const key = $("#settings-signkey").value.trim();
    if (key) body.sign_api_key = key;
    await post("/api/settings", body);
    $("#settings-signkey").value = "";
    await load();
    await TN.loadStatus();
    TN.toast(body.tiktok_username ? "Saved. Connecting to @" + body.tiktok_username + "…" : "Saved. No TikTok user is set.", "success");
  });
  TN.on("settings.tutorial", function () { TN.modal.open("welcome-modal"); });
  TN.on("settings.license", function () { return post("/api/open_url", { url: window.location.origin + "/license" }); });
  TN.on("settings.saveProfile", async function () {
    const name = await TN.prompt({ title: "Save as a profile", label: "Name of the profile", value: "", confirmText: "Save" });
    if (name === null || !name.trim()) return;
    paintProfiles((await post("/api/profiles", { name: name.trim() })).profiles);
    TN.toast("Profile saved.", "success");
  });
  TN.on("settings.overwriteProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: "Update “" + name + "”?", message: "The profile is replaced by your current setup.", confirmText: "Update", danger: false }))) return;
    paintProfiles((await post("/api/profiles", { name: name })).profiles);
    TN.toast("Profile updated.", "success");
  });
  TN.on("settings.loadProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: "Switch to “" + name + "”?", message: "Your current rules, chat commands and goals are replaced by the ones of this profile. Save the current setup as a profile first if you want to keep it.", confirmText: "Switch", danger: false }))) return;
    const result = (await post("/api/profiles/load", { name: name })).imported;
    TN.toast("Now using “" + name + "”: " + result.rules + " rules, " + result.commands + " commands, " + result.goals + " goals.", "success");
  });
  TN.on("settings.dropProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: "Delete the profile “" + name + "”?", message: "Your current setup is not touched." }))) return;
    await post("/api/profiles/delete", { name: name });
    paintProfiles((await api("/api/profiles")).profiles);
  });
  TN.on("settings.export", function () { window.location.href = "/api/backup/export"; });
  TN.on("settings.pickImport", function () { $("#import-file").click(); });
  TN.on("settings.import", async function (input) {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    const replace = $("#import-replace").checked;
    if (replace && !(await TN.confirm({ title: "Replace your current setup?", message: "All your rules, chat commands and goals are taken out and the ones from the file take their place.", confirmText: "Replace" }))) return;
    const data = new FormData();
    data.append("file", file); data.append("mode", replace ? "replace" : "add");
    const result = (await TN.api("/api/backup/import", { method: "POST", body: data })).imported;
    TN.toast("Loaded: " + result.rules + " rules, " + result.commands + " commands, " + result.goals + " goals.", "success");
  });
  TN.on("welcome.save", async function () {
    const username = $("#welcome-username").value.trim().replace(/^@/, "");
    if (!username) { TN.toast("Enter your TikTok username first.", "error"); return; }
    await post("/api/settings", { tiktok_username: username, reconnect: true });
    TN.modal.close("welcome-modal");
    await TN.loadStatus();
    TN.toast("Connecting to @" + username + "…", "success");
    TN.show("overlays");
  });
  // First start: no username yet, so greet the streamer.
  document.addEventListener("tn:status", function once(event) {
    document.removeEventListener("tn:status", once);
    let seen = false;
    try { seen = localStorage.getItem("tiknova_welcome_seen") === "1"; localStorage.setItem("tiknova_welcome_seen", "1"); } catch (error) { /* private mode */ }
    if (!event.detail.username && !seen) TN.modal.open("welcome-modal");
  });
})();
