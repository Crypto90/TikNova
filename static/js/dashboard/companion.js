/* Phone & Tablet tab: switches the Companion on, shows the code for the next device, and lists the devices. */
"use strict";
(function () {
  const { $, $$, api, post, html, setHTML } = TN;
  const NAMES = { "Android phone": "Android phone", "Android tablet": "Android tablet", "Device": "Device" };      // the others are names of products
  let state = null, until = 0, timer = 0;

  /** The QR code as one path: a module is one unit, with the light edge of four that has to be around it. */
  function draw(rows) {
    const size = rows.length + 8;
    let path = "";
    rows.forEach(function (row, y) { for (const run of row.matchAll(/1+/g)) path += ["M", run.index + 4, " ", y + 4, "h", run[0].length, "v1h-", run[0].length, "z"].join(""); });
    $("#companion-qr").innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + " " + size + '" width="100%" height="100%" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 0h' + size + "v" + size + 'H0z"/><path fill="#000" d="' + path + '"/></svg>';
  }
  function nameOf(device) {
    const parts = device.name.match(/^(.*?)( \d+)?$/);
    return TN.t(NAMES[parts[1]] || parts[1]) + (parts[2] || "");
  }
  function hideCode() {
    until = 0; clearInterval(timer);
    $("#companion-code").classList.add("hidden"); $("#companion-show").classList.remove("hidden");
    $("#companion-qr").textContent = ""; $("#companion-typed").textContent = "";
  }
  function tick() {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left <= 0) hideCode(); else $("#companion-left").textContent = TN.t("Valid for {0} more.", [TN.fmt.duration(left)]);
  }
  function paint(next) {
    state = next;
    const open = state.on && !state.problem;
    $("#companion-state").textContent = !state.on ? "Off" : state.problem ? "Problem" : "On";
    $("#companion-state").className = "tn-badge " + (open ? "bg-emerald-500/20 text-emerald-300" : state.on ? "bg-red-500/20 text-red-300" : "");
    $("#companion-off").classList.toggle("hidden", state.on);
    ["#companion-on", "#companion-help", "#companion-tips"].forEach(function (id) { $(id).classList.toggle("hidden", !state.on); });
    $("#companion-problem").textContent = state.problem; $("#companion-problem").classList.toggle("hidden", !state.problem);
    $("#companion-ready").classList.toggle("hidden", !open);
    $("#companion-port").textContent = state.port || "";
    $$("[data-system]", $("#section-companion")).forEach(function (node) { node.classList.toggle("hidden", !state.system.startsWith(node.dataset.system)); });
    if (until && !state.code) hideCode();                   // it was used, or the door closed; the app itself says who came in
    const several = state.addresses.length > 1;
    $("#companion-networks").classList.toggle("hidden", !several);
    if (several) setHTML($("#companion-network"), html`${state.addresses.map(function (one) { return html`<option value="${one.address}">${one.address}${one.card ? " · " + one.card : ""}${one.virtual ? " · " + TN.t("VPN or virtual") : ""}</option>`; })}`);
    if (several && state.address) $("#companion-network").value = state.address;
    setHTML($("#companion-devices"), state.devices.length ? html`${state.devices.map(function (device) {
      return html`<div class="flex items-center gap-3 p-3 rounded-lg bg-gray-900/50 border border-gray-700/60"><i class="fa-solid ${/iPad|tablet/.test(device.name) ? "fa-tablet-screen-button" : /iPhone|phone/.test(device.name) ? "fa-mobile-screen-button" : "fa-display"} text-gray-400 w-5 text-center"></i>
        <div class="min-w-0 flex-1"><b class="text-white" data-notranslate>${nameOf(device)}</b>
          <p class="tn-hint${device.here ? " !text-emerald-300" : ""}">${device.here ? "Connected now" : TN.t("Last used {0}", [TN.fmt.date(new Date(device.seen * 1000).toISOString())])}</p></div>
        <button type="button" class="tn-btn-ghost tn-btn-sm hover:!text-red-400" data-action="companion.remove" data-id="${device.id}"><i class="fa-solid fa-xmark"></i> Remove</button></div>`;
    })}` : html`<p class="tn-hint">No device is connected yet.</p>`);
  }
  async function code() {
    const next = await post("/api/companion/code");
    draw(next.rows);
    $("#companion-address").textContent = next.address; $("#companion-typed").textContent = next.code;
    until = Date.now() + next.seconds * 1000;
    if (state) state.code = true;
    $("#companion-code").classList.remove("hidden"); $("#companion-show").classList.add("hidden");
    clearInterval(timer); timer = setInterval(tick, 1000); tick();
  }
  TN.tab("companion", {
    init() { TN.socket.on("companion_updated", function (data) { if (state) paint(data); }); },
    async show() { paint(await api("/api/companion")); },
    hide: hideCode,                                          // a code is not left standing behind another tab
  });
  TN.on("companion.on", async function () { paint(await post("/api/companion/config", { on: true })); if (!state.problem) await code(); });
  TN.on("companion.off", async function () {
    if (state.devices.some(function (device) { return device.here; }) && !(await TN.confirm({ title: "Switch the Companion off?", message: "The devices that are connected now lose TikNova at once. They stay in the list and are back when you switch it on again.", confirmText: "Switch off" }))) return;
    paint(await post("/api/companion/config", { on: false }));
  });
  TN.on("companion.code", code);
  TN.on("companion.network", async function (field) { paint(await post("/api/companion/config", { address: field.value })); if (!state.problem) await code(); });
  TN.on("companion.remove", async function (button) {
    const device = state.devices.find(function (one) { return one.id === button.dataset.id; });
    if (!device || !(await TN.confirm({ title: TN.t("Remove {0}?", [nameOf(device)]), message: "It is cut off at once. To use it again, scan a new code with it.", confirmText: "Remove" }))) return;
    paint(await post("/api/companion/remove", { id: device.id }));
  });
})();
