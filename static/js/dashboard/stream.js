/* Stream Key tab: start a TikTok stream through Streamlabs and show the key for OBS. */
"use strict";
(function () {
  const { $, html, setHTML, api, post } = TN;
  const LONG = 12 * 3600;                                     // seconds: a stream this old goes on for days, or it is over and nobody ended it here
  let canGoLive = false, running = false, since = 0;

  /** A category counts once it was picked from the list: TikTok wants its number, and typed text has none. */
  function paintCategory() {
    const text = $("#stream-category").value.trim();
    $("#stream-category-open").classList.toggle("hidden", !text || text === "Other" || !!$("#stream-category-id").value);
  }

  function paint() {
    const old = running && since > 0 && Date.now() / 1000 - since > LONG;
    $("#stream-go").disabled = !canGoLive || (running && !old);
    $("#stream-end").disabled = !running;
    $("#stream-creds").classList.toggle("hidden", !running);
    const started = since ? [TN.fmt.date(new Date(since * 1000).toISOString())] : [];
    $("#stream-since").textContent = old ? TN.t("This stream was started on {0} and not ended here. If it is over, just start a new one.", started) : running && since ? TN.t("This stream was started on {0}.", started) : "";
    $("#stream-hint").classList.toggle("hidden", canGoLive || running);
    $("#stream-state").textContent = old ? "Not ended" : running ? "Stream started" : "Not live";
    $("#stream-state").className = "tn-badge " + (old ? "bg-amber-500/20 text-amber-300" : running ? "bg-red-500/20 text-red-300" : "");
  }
  async function account() {
    const token = $("#stream-token").value.trim();
    canGoLive = false;
    if (!token) { ["#stream-account", "#stream-access", "#stream-can"].forEach(function (id) { $(id).textContent = "–"; }); paint(); return; }
    const info = await api("/api/stream/info", { method: "POST", body: { token: token }, allowFail: true, quiet: true });
    if (!info.success) { $("#stream-account").textContent = "Not accepted"; $("#stream-access").textContent = "–"; $("#stream-can").textContent = "–"; paint(); TN.toast(info.error, "error"); return; }
    canGoLive = info.can_be_live;
    $("#stream-account").textContent = info.username;
    $("#stream-access").textContent = info.status;
    $("#stream-can").textContent = info.can_be_live ? "Yes" : "No";
    $("#stream-can").className = "font-bold " + (info.can_be_live ? "text-emerald-400" : "text-red-400");
    paint();
  }
  async function loadToken(button, url, working, failed) {
    const original = button.innerHTML;
    button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + working;
    try {
      const data = await api(url, { method: "POST", body: {}, allowFail: true, quiet: true });
      if (!data.success) { TN.toast(data.error || failed, "error"); return; }
      $("#stream-token").value = data.token;
      TN.toast("Login loaded.", "success");
      await account();
    } finally { button.disabled = false; button.innerHTML = original; }
  }
  TN.tab("stream", {
    async show() {
      const [token, details, status] = await Promise.all([api("/api/stream/token/saved"), api("/api/stream/settings"), api("/api/stream/status")]);
      $("#stream-token").value = token.token;
      $("#stream-title").value = details.title;
      $("#stream-category").value = details.category;
      $("#stream-category-id").value = details.category_id;
      paintCategory();
      $("#stream-mature").checked = details.mature;
      running = status.running; since = status.since;
      if (running) { $("#stream-url").value = status.url; $("#stream-key").value = status.key; }
      paint();
      await account();
    },
  });
  TN.on("stream.reveal", function (button) { const input = $(button.dataset.target); input.type = input.type === "password" ? "text" : "password"; });
  TN.on("stream.tokenChanged", async function () { await post("/api/stream/token/saved", { token: $("#stream-token").value.trim() }); await account(); });
  TN.on("stream.loadLocal", function (button) { return loadToken(button, "/api/stream/token/local", "Looking…", "No login found."); });
  TN.on("stream.loadWeb", function (button) { return loadToken(button, "/api/stream/token/web", "Waiting for the browser login…", "The login did not finish."); });
  TN.on("stream.saveDetails", function () {
    return post("/api/stream/settings", { title: $("#stream-title").value, category: $("#stream-category").value, category_id: $("#stream-category-id").value, mature: $("#stream-mature").checked });
  });
  const search = TN.debounce(async function () {
    const query = $("#stream-category").value.trim(), box = $("#stream-categories");
    if (!query || !$("#stream-token").value.trim() || $("#stream-category-id").value) { box.classList.add("hidden"); return; }
    const data = await api("/api/stream/category/search?q=" + encodeURIComponent(query), { quiet: true });
    if (query !== $("#stream-category").value.trim() || $("#stream-category-id").value) return;         // typed on, or picked meanwhile
    setHTML(box, html`${(data.categories || []).map(function (c) {
      return html`<button type="button" class="block w-full text-left px-3 py-2 text-sm text-gray-200 hover:bg-indigo-600 border-b border-gray-700 last:border-0" data-action="stream.pickCategory" data-id="${c.game_mask_id}" data-name="${c.full_name}">${c.full_name}</button>`; })}`);
    box.classList.toggle("hidden", !(data.categories || []).length);
  }, 350);
  TN.on("stream.searchCategory", function () { $("#stream-category-id").value = ""; paintCategory(); search(); });      // what was picked before does not count any more
  // Pressing an entry must not take the focus out of the field: leaving it saves, and the pick saves as well.
  $("#stream-categories").addEventListener("mousedown", function (event) { event.preventDefault(); });
  TN.on("stream.pickCategory", function (button) {
    $("#stream-category").value = button.dataset.name;
    $("#stream-category-id").value = button.dataset.id;
    paintCategory();
    $("#stream-categories").classList.add("hidden");
    return TN.handlers["stream.saveDetails"]();
  });
  TN.on("stream.go", async function (button) {
    const original = button.innerHTML;
    button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Starting…';
    try {
      const data = await api("/api/stream/generate", { method: "POST", allowFail: true, quiet: true,
        body: { token: $("#stream-token").value.trim(), title: $("#stream-title").value, category: $("#stream-category-id").value, mature_content: $("#stream-mature").checked } });
      if (!data.success) { TN.toast(data.error, "error"); return; }
      $("#stream-url").value = data.url; $("#stream-key").value = data.key;
      running = true; since = data.since;
      TN.toast("Stream started. Paste the server and key into OBS.", "success");
    } finally { button.innerHTML = original; paint(); }
  });
  TN.on("stream.end", async function () {
    if (!(await TN.confirm({ title: "End the stream?", message: "TikTok closes the stream. Stop OBS as well.", confirmText: "End stream" }))) return;
    const data = await api("/api/stream/end", { method: "POST", body: {}, allowFail: true, quiet: true });
    if (!data.success) {
      if (!(await TN.confirm({ title: "The stream was not ended", message: TN.t(data.error) + " " + TN.t("You can try again. If the stream is over anyway, take it off this page."), confirmText: "Take it off this page" }))) return;
      await post("/api/stream/end", { forget: true });
    }
    running = false; $("#stream-url").value = ""; $("#stream-key").value = "";
    paint();
    TN.toast(data.success ? "Stream ended." : "Taken off this page.", "success");
  });
  document.addEventListener("click", function (event) { if (!event.target.closest("#stream-categories, #stream-category")) $("#stream-categories").classList.add("hidden"); });
})();
