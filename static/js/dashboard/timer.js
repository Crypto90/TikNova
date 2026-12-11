/* Subathon Timer tab. The server owns the time; this page only draws it. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, post, overlayUrl } = TN;
  function giftRow(entry) {
    return html`<div class="grid grid-cols-[1fr_110px_32px] gap-2 items-center" data-gift-time>
      <input class="tn-input" data-field="gift" list="gift-names" value="${entry.gift}" placeholder="Gift name" data-change="timer.save" aria-label="Gift">
      <input class="tn-input" data-field="seconds" type="number" value="${entry.seconds}" data-change="timer.save" aria-label="Seconds per gift">
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="timer.dropGift" title="Take this gift off the list"><i class="fa-solid fa-xmark"></i></button></div>`;
  }
  function readGifts() {
    return $$("#timer-gifts [data-gift-time]").map(function (row) {
      return { gift: $('[data-field="gift"]', row).value.trim(), seconds: Number($('[data-field="seconds"]', row).value) || 0 };
    }).filter(function (g) { return g.gift; });
  }
  let state = { running: false, remaining: 0, ends_at: 0 }, offset = 0, ticker = null;

  function left() { return state.running ? Math.max(0, state.ends_at - (Date.now() / 1000 + offset)) : Math.max(0, state.remaining); }
  function clock(seconds) {
    const s = Math.ceil(seconds), pad = function (n) { return String(n).padStart(2, "0"); };
    return pad(Math.floor(s / 3600)) + ":" + pad(Math.floor(s % 3600 / 60)) + ":" + pad(s % 60);
  }
  function draw() { $("#timer-display").textContent = clock(left()); }
  function apply(next, fillForm) {
    state = next;
    offset = next.server_time - Date.now() / 1000;
    $("#timer-state").textContent = next.running ? "Running" : left() <= 0 ? "Finished" : "Paused";
    $("#timer-state").className = "text-[11px] font-bold uppercase tracking-[.3em] mb-1 " + (next.running ? "text-emerald-400" : "text-gray-500");
    $("#timer-toggle").innerHTML = next.running ? '<i class="fa-solid fa-pause"></i> Pause' : '<i class="fa-solid fa-play"></i> Start';
    if (fillForm) {
      setHTML("#timer-gifts", html`${(next.gift_times || []).map(giftRow)}`);
      TN.form.fill("#timer-config", Object.assign({}, next, { default_minutes: Math.round(next.default_seconds / 60), max_minutes: Math.round(next.max_seconds / 60) }));
    }
    draw();
  }
  TN.tab("timer", {
    init() {
      $("#timer-url").value = overlayUrl("/overlay/timer");
      TN.socket.on("timer_updated", function (next) { apply(next, false); });
      TN.socket.on("timer_ended", function () { TN.toast("The subathon timer reached zero.", "info"); });
    },
    async show() {
      const timer = (await api("/api/timer")).timer;
      await TN.fillRules("#timer-end-rule", timer.on_end_rule);
      apply(timer, true);
      $("#timer-preview").src = overlayUrl("/overlay/timer", { preview: 1 });
      ticker = setInterval(draw, 250);
    },
    hide() { clearInterval(ticker); $("#timer-preview").removeAttribute("src"); },
  });
  TN.on("timer.toggle", async function () { apply((await post("/api/timer/" + (state.running ? "pause" : "start"))).timer, false); });
  TN.on("timer.reset", async function () {
    if (!(await TN.confirm({ title: "Reset the timer?", message: "It goes back to its starting time and stops.", confirmText: "Reset" }))) return;
    apply((await post("/api/timer/reset")).timer, false);
  });
  TN.on("timer.add", async function (button) { apply((await post("/api/timer/add", { seconds: Number(button.dataset.seconds) })).timer, false); });
  TN.on("timer.addCustom", async function () {
    const minutes = await TN.prompt({ title: "Add or remove time", label: "Minutes (use a minus sign to remove time)", value: 10, type: "number", confirmText: "Apply" });
    if (minutes === null || !Number(minutes)) return;
    apply((await post("/api/timer/add", { seconds: Math.round(Number(minutes) * 60) })).timer, false);
  });
  TN.on("timer.addGift", function () {
    $("#timer-gifts").insertAdjacentHTML("beforeend", giftRow({ gift: "", seconds: 60 }).value);
    $("#timer-gifts [data-gift-time]:last-child input").focus();
  });
  TN.on("timer.dropGift", function (button) {
    const row = button.closest("[data-gift-time]");
    row.parentNode.removeChild(row);
    return TN.handlers["timer.save"]();
  });
  TN.on("timer.save", async function () {
    const f = TN.form.read("#timer-config");
    const body = { gift_times: readGifts(), add_follow: f.add_follow, add_coin: f.add_coin, add_share: f.add_share, add_subscribe: f.add_subscribe, add_likes_100: f.add_likes_100,
      add_message: f.add_message, multiplier: Number(f.multiplier) || 1, on_end_rule: Number(f.on_end_rule) || 0, hide_done: f.hide_done,
      default_seconds: Math.max(1, f.default_minutes || 60) * 60, max_seconds: Math.max(0, f.max_minutes || 0) * 60, theme: f.theme };
    apply((await post("/api/timer/config", body)).timer, false);
  });
})();
