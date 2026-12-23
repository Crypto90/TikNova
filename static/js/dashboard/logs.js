/* App Logs tab. Refreshes by itself while it is open. */
"use strict";
(function () {
  const { $, api } = TN;
  let timer = null;
  async function load() {
    const data = await api("/api/logs", { quiet: true });
    const box = $("#logs-display");
    const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.textContent = data.logs.join("") || "The log is empty.";
    $("#logs-file").textContent = data.file;
    if (stick) box.scrollTop = box.scrollHeight;
  }
  TN.tab("logs", {
    show() { clearInterval(timer); timer = setInterval(function () { load().catch(function () {}); }, 4000); return load().then(function () { $("#logs-display").scrollTop = 1e9; }); },
    hide() { clearInterval(timer); },
  });
  TN.on("logs.refresh", load);
  TN.on("logs.copy", function () { return TN.copy($("#logs-display").textContent); });
})();
