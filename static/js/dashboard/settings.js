/* Settings tab and the welcome guide. */
"use strict";
(function () {
  const { $, html, setHTML, api, post } = TN;
  function paintProfiles(data) {
    const profiles = data.profiles, before = data.before;
    $("#profiles-before").classList.toggle("hidden", !before);
    $("#profiles-before").classList.toggle("flex", !!before);
    if (before) setHTML("#profiles-before", html`<span class="flex-1 min-w-0 text-sm text-gray-300">Your setup from before the last profile or file was loaded</span>
      <span class="tn-hint !text-xs">${before.rules} rules · ${before.commands} commands · ${before.goals} goals</span>
      <button type="button" class="tn-btn-ghost tn-btn-sm" data-action="settings.goBack"><i class="fa-solid fa-rotate-left"></i> Go back to it</button>`);
    setHTML("#profiles-list", profiles.length ? html`${profiles.map(function (p) {
      return html`<div class="flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg border border-gray-800" data-profile="${p.name}">
        <span class="font-bold text-white flex-1 min-w-0 truncate">${p.name}</span>
        <span class="tn-hint !text-xs">${p.rules} rules · ${p.commands} commands · ${p.goals} goals</span>
        <button type="button" class="tn-btn-primary tn-btn-sm" data-action="settings.loadProfile"><i class="fa-solid fa-right-left"></i> Switch to it</button>
        <button type="button" class="tn-btn-ghost tn-btn-sm" data-action="settings.overwriteProfile" title="Store the current setup under this name">Update</button>
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="settings.dropProfile" title="Delete this profile"><i class="fa-solid fa-trash"></i></button>
        ${p.old ? html`<p class="tn-hint !text-xs basis-full">Saved by an older version. Switch to it, check which rules its wheel, hotkeys, timer and rule groups run, then press “Update”.</p>` : ""}</div>`; })}`
      : html`<p class="tn-hint">No profiles yet.</p>`);
  }
  async function loadLanguages() {
    const data = await api("/api/i18n", { quiet: true });
    // Each language is listed by its own name, so it can be found whatever the app is set to right now.
    setHTML("#settings-language", html`<option value="">${TN.t("Like this computer")}</option>${data.languages.map(function (l) { return html`<option value="${l.code}">${l.name}</option>`; })}`);
    $("#settings-language").value = data.chosen;
    setHTML("#settings-audience", html`<option value="">${TN.t("On stream: like the app")}</option>${data.languages.map(function (l) { return html`<option value="${l.code}">${TN.t("On stream: {0}", [l.name])}</option>`; })}`);
    $("#settings-audience").value = data.chosen_audience;
  }
  async function load() {
    loadLanguages().catch(function () {});
    paintProfiles(await api("/api/profiles"));
    const data = await api("/api/settings");
    $("#settings-username").value = data.tiktok_username;
    $("#settings-signkey-state").textContent = data.has_sign_api_key ? "(a key is saved)" : "";
    $("#settings-signkey-remove").classList.toggle("hidden", !data.has_sign_api_key);
    $("#settings-guests").checked = data.guest_gifts;
    paintLogbook(await api("/api/logbook"));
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
  TN.on("settings.removeKey", async function () {
    if (!(await TN.confirm({ title: "Remove the key?", message: "TikNova then connects without a key, which works for a few connections per hour.", confirmText: "Remove" }))) return;
    await post("/api/settings", { sign_api_key: "", reconnect: true });
    await load();
    await TN.loadStatus();
    TN.toast("The key was removed.", "success");
  });
  TN.on("settings.guests", function (box) { return post("/api/settings", { guest_gifts: box.checked }); });
  function paintLogbook(data) {
    $("#logbook-days").value = String(data.days);
    $("#logbook-size").textContent = TN.t("{0} MB", [data.megabytes]);
  }
  TN.on("settings.logbook", async function (select) {
    if (Number(select.value) && !(await TN.confirm({ title: "Delete older chat and events?", confirmText: "Delete older ones",
      message: "Everything older than the time you chose is deleted within a few minutes, and from now on as soon as it gets that old. It cannot be brought back. Viewers, coins and your setup stay." }))) {
      paintLogbook(await api("/api/logbook"));
      return;
    }
    paintLogbook(await post("/api/logbook", { days: Number(select.value) }));
    TN.toast("Saved.", "success");
  });
  TN.on("settings.report", function () { return post("/api/app/report"); });
  TN.on("settings.tutorial", function () { TN.modal.open("welcome-modal"); });
  TN.on("settings.audience", function (select) { return post("/api/i18n", { audience: select.value }); });      // what is open in OBS follows by itself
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
    let saved = await api("/api/profiles", { body: { name: name }, allowFail: true });
    if (saved.exists) {
      if (!(await mayReplace(saved.exists))) return;
      saved = await post("/api/profiles", { name: name, replace: true });
    }
    if (!saved.success) { TN.toast(saved.error, "error"); return; }
    paintProfiles(saved);
    TN.toast("Profile saved.", "success");
  });
  function mayReplace(name) {
    return TN.confirm({ title: TN.t("Update “{0}”?", [name]), message: "The profile is replaced by your current setup.", confirmText: "Update", danger: false });
  }
  TN.on("settings.overwriteProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await mayReplace(name))) return;
    paintProfiles(await post("/api/profiles", { name: name, replace: true }));
    TN.toast("Profile updated.", "success");
  });
  TN.on("settings.loadProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: TN.t("Switch to “{0}”?", [name]), message: "This profile replaces your whole setup: rules, chat commands, goals, wheel, timer, games and their options. Afterwards you can go back with one click.", confirmText: "Switch", danger: false }))) return;
    const result = (await post("/api/profiles/load", { name: name })).imported;
    TN.toast(TN.t("Now using “{0}”: {1} rules, {2} commands, {3} goals.", [name, result.rules, result.commands, result.goals]), "success");
    needLook(result);
    paintProfiles(await api("/api/profiles"));
  });
  // On stream a dialog would be in the way, so a profile only names the first rule that cannot do its work.
  function needLook(result) { if (result.look.length) TN.toast(TN.t("Rule “{0}”: {1}", [result.look[0].name, TN.t(result.look[0].problem)]), "error"); }
  TN.on("settings.goBack", async function () {
    if (!(await TN.confirm({ title: "Go back to the setup from before?", message: "It takes the place of your current setup. If you change your mind, go back once more.", confirmText: "Go back", danger: false }))) return;
    const result = (await post("/api/profiles/back")).imported;
    TN.toast(TN.t("Your earlier setup is back: {0} rules, {1} commands, {2} goals.", [result.rules, result.commands, result.goals]), "success");
    needLook(result);
    paintProfiles(await api("/api/profiles"));
  });
  TN.on("settings.dropProfile", async function (button) {
    const name = button.closest("[data-profile]").dataset.profile;
    if (!(await TN.confirm({ title: TN.t("Delete the profile “{0}”?", [name]), message: "Your current setup is not touched." }))) return;
    await post("/api/profiles/delete", { name: name });
    paintProfiles(await api("/api/profiles"));
  });
  TN.on("settings.export", function () { window.location.href = "/api/backup/export"; });
  TN.on("settings.pickImport", function () { $("#import-file").click(); });
  // A setup file may come from anybody: the streamer sees what is in it and what it would do before anything is loaded.
  const REACHES = { keystroke: ["fa-keyboard", "Press keys"], webhook: ["fa-link", "Call a webhook"], minecraft: ["fa-cube", "Minecraft"], streamerbot: ["fa-plug", "Streamer.bot"],
    obs_scene: ["fa-clapperboard", "Switch OBS scene"], obs_source: ["fa-eye", "Show / hide OBS source"], discord: ["fa-paper-plane", "Send to Discord"], live_alert: ["fa-paper-plane", "Discord message when you go live"], ignored: ["fa-user-slash", "Ignore viewers, so that nothing of theirs is shown or counted"] };
  let chosen = null, loading = false;
  function sent(fields) {
    const data = new FormData();
    data.append("file", chosen);
    Object.keys(fields || {}).forEach(function (key) { data.append(key, fields[key]); });
    return data;
  }
  TN.on("settings.import", async function (input) {
    chosen = input.files[0];
    if (!chosen) return;
    const file = (await api("/api/backup/check", { method: "POST", body: sent() }).finally(function () { input.value = ""; })).file;
    $("#import-about").textContent = file.created ? TN.t("{0} rules, {1} commands, {2} goals, saved on {3}", [file.rules, file.commands, file.goals, file.created])
      : TN.t("{0} rules, {1} commands, {2} goals", [file.rules, file.commands, file.goals]);
    $("#import-skipped").textContent = TN.count(file.skipped, "{0} entry is not understood by this version and stays out.", "{0} entries are not understood by this version and stay out.");
    $("#import-skipped").classList.toggle("hidden", !file.skipped);
    ["#import-replace", "#import-settings", "#import-trust"].forEach(function (id) { $(id).checked = false; });
    $("#import-settings-row").classList.remove("hidden");
    $("#import-reaches").classList.toggle("hidden", !file.reaches.length);
    $("#import-reaches-title").textContent = TN.count(file.reaches.length, "This file wants to do {0} thing outside TikNova", "This file wants to do {0} things outside TikNova");      // the list scrolls, so it says how long it is
    setHTML("#import-reaches-list", html`${file.reaches.map(function (one) {
      return html`<div class="flex items-start gap-3 text-sm"><i class="fa-solid ${REACHES[one.kind][0]} text-amber-300 mt-1 w-5 text-center shrink-0"></i>
        <div class="min-w-0"><p class="text-white">${TN.t(REACHES[one.kind][1])}${one.name ? " · " + one.name : ""}</p>
          <p class="font-mono text-xs text-gray-300 break-all whitespace-pre-wrap">${one.what || (one.kind === "webhook" ? TN.t("The address was left out of the file.") : "")}</p></div></div>`; })}`);
    TN.modal.open("import-modal");
  });
  TN.on("settings.importMode", function (input) { $("#import-settings-row").classList.toggle("hidden", input.checked); });
  TN.on("settings.importLoad", async function () {
    if (loading) return;                 // a double click would add everything twice
    loading = true;
    const result = (await api("/api/backup/import", { method: "POST", body: sent({ mode: $("#import-replace").checked ? "replace" : "add",
      settings: $("#import-settings").checked ? "1" : "", trust: $("#import-trust").checked ? "1" : "" }) }).finally(function () { loading = false; })).imported;
    TN.modal.close("import-modal");
    TN.toast(TN.t("Loaded: {0} rules, {1} commands, {2} goals.", [result.rules, result.commands, result.goals]), "success");
    if (result.settings) TN.toast("The options of the wheel, timer, speech, hotkeys, games and everything else come from the file now.", "info", 6000);
    if (result.left_out) TN.toast(TN.count(result.left_out, "{0} entry that does something outside TikNova was left out.", "{0} entries that do something outside TikNova were left out."), "info", 6000);
    if (result.no_room) TN.toast(TN.count(result.no_room, "{0} gift preset was left out: there can be up to 30.", "{0} gift presets were left out: there can be up to 30."), "info", 6000);
    if (result.look.length) TN.showList("These rules need a look", "They are loaded, but cannot do their work yet. Sounds and pictures do not travel with a setup file: add them under Sounds and Alert Media.", result.look.map(function (one) {
      return html`<div class="flex flex-wrap gap-x-3 py-2 border-b border-gray-800"><span class="font-bold text-white">${one.name}</span><span class="text-gray-300">${TN.t(one.problem)}</span><span class="text-gray-400 break-all">${one.file}</span></div>`; }));
    paintProfiles(await api("/api/profiles"));
  });
  // Another window loaded a setup. What this one shows is out of date, and the next field saved here would bring a part of the old setup back.
  TN.socket.on("setup_loaded", function () {
    const id = $("[data-section]:not(.hidden)").dataset.section, tab = TN.tabs[id];
    if (id === "settings") { api("/api/profiles", { quiet: true }).then(paintProfiles).catch(function () {}); return; }
    if (tab.hide) tab.hide();
    if (tab.show) Promise.resolve(tab.show()).catch(function () {});
    TN.toast("Another setup was loaded.", "info");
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
  const STAGES = { downloading: "Downloading", checking: "Checking the download", installing: "Installing", testing: "Trying out the new version", restarting: "Restarting TikNova" };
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
        if (startedAt !== null && data.started_at !== startedAt) { clearInterval(timer); TN.modal.close("update-modal"); TN.renew(); }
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
    if (["connected", "paused"].includes(TN.status.state) && !(await TN.confirm({ title: "Update while you are live?", danger: false, confirmText: "Update now",
      message: "TikNova restarts. Alerts and overlays pause for a few seconds and then carry on." }))) return;
    paintUpdate((await post("/api/update/install")).update);
  });

  document.addEventListener("tn:dialog", function (event) {
    if (event.detail.id === "welcome-modal" && !event.detail.open) try { localStorage.setItem("tiknova_welcome_seen", "1"); } catch (error) { /* private mode */ }
  });
  // First start: no username yet, so greet the streamer.
  document.addEventListener("tn:status", function once(event) {
    document.removeEventListener("tn:status", once);
    let seen = false;
    try { seen = localStorage.getItem("tiknova_welcome_seen") === "1"; } catch (error) { /* private mode */ }
    if (!event.detail.username && !seen) TN.modal.open("welcome-modal");
  });
})();
