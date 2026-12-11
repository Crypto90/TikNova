/* Stream Key tab: start a TikTok stream through Streamlabs and show the key for OBS. */
"use strict";
(function () {
  const { $, html, setHTML, api, post } = TN;
  let canGoLive = false, running = false;

  function paint() {
    $("#stream-go").disabled = !canGoLive || running;
    $("#stream-end").disabled = !running;
    $("#stream-creds").classList.toggle("hidden", !running);
    $("#stream-hint").classList.toggle("hidden", canGoLive || running);
    $("#stream-state").textContent = running ? "Stream started" : "Not live";
    $("#stream-state").className = "tn-badge " + (running ? "bg-red-500/20 text-red-300" : "");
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
      const data = await api(url, { allowFail: true, quiet: true });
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
      $("#stream-mature").checked = details.mature;
      running = status.running;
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
  TN.on("stream.searchCategory", TN.debounce(async function () {
    const query = $("#stream-category").value.trim(), token = $("#stream-token").value.trim(), box = $("#stream-categories");
    if (!query || !token) { box.classList.add("hidden"); return; }
    const data = await api("/api/stream/category/search?token=" + encodeURIComponent(token) + "&q=" + encodeURIComponent(query), { quiet: true });
    setHTML(box, html`${(data.categories || []).map(function (c) {
      return html`<button type="button" class="block w-full text-left px-3 py-2 text-sm text-gray-200 hover:bg-indigo-600 border-b border-gray-700 last:border-0" data-action="stream.pickCategory" data-id="${c.game_mask_id}" data-name="${c.full_name}">${c.full_name}</button>`; })}`);
    box.classList.toggle("hidden", !(data.categories || []).length);
  }, 350));
  TN.on("stream.pickCategory", function (button) {
    $("#stream-category").value = button.dataset.name;
    $("#stream-category-id").value = button.dataset.id;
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
      running = true;
      TN.toast("Stream started. Paste the server and key into OBS.", "success");
    } finally { button.innerHTML = original; paint(); }
  });
  TN.on("stream.end", async function () {
    if (!(await TN.confirm({ title: "End the stream?", message: "TikTok closes the stream. Stop OBS as well.", confirmText: "End stream" }))) return;
    const data = await api("/api/stream/end", { method: "POST", body: {}, allowFail: true, quiet: true });
    if (!data.success) { TN.toast(data.error, "error"); return; }
    running = false; $("#stream-url").value = ""; $("#stream-key").value = "";
    paint();
    TN.toast("Stream ended.", "success");
  });
  document.addEventListener("click", function (event) { if (!event.target.closest("#stream-categories, #stream-category")) $("#stream-categories").classList.add("hidden"); });
})();
