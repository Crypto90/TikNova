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
  async function loadLanguages() {
    const data = await api("/api/i18n", { quiet: true });
    // Each language is listed by its own name, so it can be found whatever the app is set to right now.
    setHTML("#settings-language", html`<option value="">${TN.t("Like this computer")}</option>${data.languages.map(function (l) { return html`<option value="${l.code}">${l.name}</option>`; })}`);
    $("#settings-language").value = data.chosen;
  }
  async function load() {
    loadLanguages().catch(function () {});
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
    const body = { tiktok_username: $("#settings-username").value.trim(), reconnect: true };
    const key = $("#settings-signkey").value.trim();
    if (key) body.sign_api_key = key;
    const saved = (await post("/api/settings", body)).tiktok_username;   // as TikTok writes it: no @, small letters
    $("#settings-signkey").value = "";
    await load();
    await TN.loadStatus();
    TN.toast(saved ? TN.t("Saved. Connecting to @{0}…", [saved]) : "Saved. No TikTok user is set.", "success");
  });
  TN.on("settings.tutorial", function () { TN.modal.open("welcome-modal"); });
  TN.on("settings.language", async function (select) {
    await post("/api/i18n", { language: select.value });
    window.location.reload();                                // the whole page comes back in the new language
  });
  TN.on("settings.quit", async function () {
    if (!(await TN.confirm({ title: "Quit TikNova?", message: "Alerts, overlays and everything else stop until you start TikNova again.", confirmText: "Quit" }))) return;
    await post("/api/app/quit");
    TN.toast("TikNova has stopped. You can close this page.", "info", 60000);
  });
  TN.on("settings.license", function () { return post("/api/open_url", { url: window.location.origin + "/license" }); });
  TN.on("settings.saveProfile", async function () {
    const name = await TN.prompt({ title: "Save as a profile", label: "Name of the profile", value: "", confirmText: "Save" });
    if (name === null || !name.trim()) return;
    paintProfiles((await post("/api/profiles", { name: name.trim() })).profiles);
    TN.toast("Profile saved.", "success");
  });
  TN.on("settings.overwriteProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: TN.t("Update “{0}”?", [name]), message: "The profile is replaced by your current setup.", confirmText: "Update", danger: false }))) return;
    paintProfiles((await post("/api/profiles", { name: name })).profiles);
    TN.toast("Profile updated.", "success");
  });
  TN.on("settings.loadProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: TN.t("Switch to “{0}”?", [name]), message: "Your current rules, chat commands and goals are replaced by the ones of this profile. Save the current setup as a profile first if you want to keep it.", confirmText: "Switch", danger: false }))) return;
    const result = (await post("/api/profiles/load", { name: name })).imported;
    TN.toast(TN.t("Now using “{0}”: {1} rules, {2} commands, {3} goals.", [name, result.rules, result.commands, result.goals]), "success");
  });
  TN.on("settings.dropProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: TN.t("Delete the profile “{0}”?", [name]), message: "Your current setup is not touched." }))) return;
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
    TN.toast(TN.t("Loaded: {0} rules, {1} commands, {2} goals.", [result.rules, result.commands, result.goals]), "success");
  });
  TN.on("welcome.save", async function () {
    const typed = $("#welcome-username").value.trim();
    if (!typed.replace(/^@/, "")) { TN.toast("Enter your TikTok username first.", "error"); return; }
    const username = (await post("/api/settings", { tiktok_username: typed, reconnect: true })).tiktok_username;
    if ($("#welcome-starter").checked && !(await api("/api/actions")).rules.length) await TN.starterRules();
    TN.modal.close("welcome-modal");
    await TN.loadStatus();
    TN.toast(TN.t("Connecting to @{0}…", [username]), "success");
    TN.show("overlays");
  });
  // ── Updates ─────────────────────────────────────────────────────────────
  // The server looks for a newer release and installs it; this only shows where it stands.
  const STAGES = { downloading: "Downloading", checking: "Checking the download", installing: "Installing", restarting: "Restarting TikNova" };
  let update = null, startedAt = null, waiting = false;
  function paintUpdate(next) {
    update = next;
    const busy = STAGES[next.stage];
    const pill = $("#update-pill");
    pill.classList.toggle("hidden", !next.available);
    pill.classList.toggle("flex", next.available);
    $("#update-pill-text").textContent = busy ? TN.t(busy) + "…" : TN.t("Version {0} is available", [next.latest]);
    $("#update-status").textContent = next.available ? TN.t("Version {0} is available", [next.latest])
      : next.error ? next.error : next.checked_at ? "You have the newest version" : "Not checked yet";
    $("#update-open").classList.toggle("hidden", !next.available);
    $("#update-auto").checked = next.auto_check;
    $("#update-title").textContent = TN.t("TikNova {0} is available", [next.latest]);
    $("#update-summary").textContent = TN.t("You have version {0}.", [next.current]) + " " + (next.can_install && next.has_download
      ? TN.t("TikNova downloads the update, checks it and restarts. Your settings stay as they are, and overlays in OBS reconnect by themselves after a few seconds.")
      : TN.t(next.reason || "This release has no download for your system.") + " " + TN.t("You can get the new version from the download page."));
    $("#update-notes").textContent = next.notes || "No notes were published for this version.";
    $("#update-progress").classList.toggle("hidden", !busy);
    $("#update-stage").textContent = busy || "";
    $("#update-percent").textContent = next.stage === "downloading" ? next.percent + "%" : "";
    $("#update-bar").style.width = (next.stage === "downloading" ? next.percent : busy ? 100 : 0) + "%";
    const failed = next.stage === "failed" && next.error;
    $("#update-problem").textContent = failed ? next.error : "";
    $("#update-problem").classList.toggle("hidden", !failed);
    const button = $("#update-install");
    button.classList.toggle("hidden", !(next.can_install && next.has_download));
    button.disabled = Boolean(busy);
    if (next.stage === "restarting") waitForRestart();
  }
  // The new version answers on the same address; reload once it does.
  function waitForRestart() {
    if (waiting) return;
    waiting = true;
    const timer = setInterval(async function () {
      try {
        const data = await (await fetch("/api/app", { cache: "no-store" })).json();
        if (startedAt !== null && data.started_at !== startedAt) { clearInterval(timer); window.location.reload(); }
      } catch (error) { /* the app is between its two versions */ }
    }, 1500);
  }
  async function loadUpdate() {
    const [about, data] = await Promise.all([api("/api/app", { quiet: true }), api("/api/update", { quiet: true })]);
    startedAt = about.started_at;
    paintUpdate(data.update);
    if (data.update.just_updated) TN.toast(TN.t("TikNova was updated to version {0}.", [data.update.current]), "success", 6000);
  }
  TN.socket.on("update_status", paintUpdate);
  loadUpdate().catch(function () {});
  TN.on("update.open", function () { if (update && update.available) TN.modal.open("update-modal"); });
  TN.on("update.page", function () { return post("/api/open_url", { url: update.page }); });
  TN.on("update.config", function (input) { return post("/api/update/config", { auto_check: input.checked }); });
  TN.on("update.check", async function () {
    const next = (await post("/api/update/check")).update;
    paintUpdate(next);
    if (next.error) TN.toast(next.error, "error");
    else if (next.available) TN.modal.open("update-modal");
    else TN.toast(TN.t("You have the newest version ({0}).", [next.current]), "success");
  });
  TN.on("update.install", async function () {
    if (TN.status.state === "connected" && !(await TN.confirm({ title: "Update while you are live?", danger: false, confirmText: "Update now",
      message: "TikNova restarts. Alerts and overlays pause for a few seconds and then carry on." }))) return;
    paintUpdate((await post("/api/update/install")).update);
  });

  // First start: no username yet, so greet the streamer.
  document.addEventListener("tn:status", function once(event) {
    document.removeEventListener("tn:status", once);
    let seen = false;
    try { seen = localStorage.getItem("tiknova_welcome_seen") === "1"; localStorage.setItem("tiknova_welcome_seen", "1"); } catch (error) { /* private mode */ }
    if (!event.detail.username && !seen) TN.modal.open("welcome-modal");
  });
})();
