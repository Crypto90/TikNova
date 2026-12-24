/* Wheel of Fortune tab. Segment edits are saved a moment after typing stops. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, overlayUrl, linkUrl } = TN;
  const CHANCE_MOST = 100000;                                         // the same limit as in tiknova/wheel.py
  let rules = [], currency = "Coins";
  const COLORS = ["#f5b301", "#0ea5a4", "#2563eb", "#e11d48", "#7c3aed", "#0891b2", "#db2777", "#65a30d"];

  function segmentRow(segment) {
    return html`<div class="grid grid-cols-[1fr_52px_92px_84px_1fr_32px] gap-2 items-center pb-2" data-segment>
      <input class="tn-input" name="label" value="${segment.label}" maxlength="40" data-input="wheel.changed" aria-label="Segment text">
      <input type="color" name="color" value="${segment.color}" data-input="wheel.changed" class="w-full h-10 rounded-lg bg-black border border-gray-700 cursor-pointer" aria-label="Segment colour">
      <div class="relative"><input class="tn-input" name="weight" type="number" min="0" max="100000" step="any" value="${segment.weight === undefined ? 1 : segment.weight}" data-input="wheel.changed" data-change="wheel.changed" aria-label="Chance">
        <span class="absolute left-0 right-0 top-full text-center text-[10px] leading-3 text-gray-400 tabular-nums" data-share></span></div>
      <input class="tn-input" name="coins" type="number" min="0" value="${segment.coins || 0}" data-input="wheel.changed" aria-label="Coin prize">
      <select class="tn-input" name="rule_id" data-change="wheel.changed" aria-label="Rule to run"><option value="">Nothing</option>${rules.map(function (r) {
        return html`<option data-notranslate value="${r.id}" ${r.id === segment.rule_id ? raw("selected") : ""}>${r.name}</option>`; })}</select>
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="wheel.removeSegment" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>`;
  }
  function usedRows() { return $$("#wheel-segments [data-segment]").filter(function (row) { return $('[name="label"]', row).value.trim(); }); }
  function readSegments() {
    return usedRows().map(function (row) { return TN.form.read(row); })
      .map(function (s) { return { label: s.label.trim(), color: s.color, weight: s.weight === null ? 1 : s.weight, rule_id: Number(s.rule_id) || null, coins: s.coins || 0 }; });
  }
  /** How often each segment comes up. A chance of one in a thousand is too thin to see on the wheel. */
  function shares() {
    const read = readSegments(), chance = function (s) { return Math.min(CHANCE_MOST, Math.max(0, s.weight)); };
    const total = read.reduce(function (sum, s) { return sum + chance(s); }, 0);
    usedRows().forEach(function (row, index) {
      const percent = total ? chance(read[index]) / total * 100 : 0;
      $("[data-share]", row).textContent = percent === 0 ? TN.t("never") : (percent < 0.01 ? "< 0.01" : percent > 99.9 && percent < 100 ? "> 99.9" : percent < 1 ? percent.toFixed(2) : percent.toFixed(1)) + " %";
    });
    const empty = read.find(function (s) { const label = s.label.toLowerCase(); return !s.coins && !s.rule_id && /\d/.test(label) && (label.includes("coin") || label.includes(currency.toLowerCase())); });
    $("#wheel-empty").textContent = empty ? TN.t("“{0}” has no coin prize, so whoever wins it gets no coins. Enter the number under “Coin prize”.", [empty.label]) : "";
  }
  async function save() {
    const rows = usedRows(), body = Object.assign(TN.form.read("#wheel-settings"), { segments: readSegments() });
    if (body.segments.length < 2) throw TN.refuse("The wheel needs at least two segments.");
    const typed = rows.map(function (row) { return $('[name="weight"]', row).value; }), stored = (await post("/api/wheel", body)).wheel.segments;
    rows.forEach(function (row, index) {                              // a chance beyond the limits: the field shows what counts
      const field = $('[name="weight"]', row);
      if (field.value === typed[index] && field !== document.activeElement && stored[index]) field.value = stored[index].weight;
    });
    shares();
  }
  function waiting(queue) {
    $("#wheel-queue").classList.toggle("hidden", !queue.count && !queue.left_over);
    $("#wheel-waiting").textContent = queue.count ? TN.count(queue.count, "{0} spin is waiting", "{0} spins are waiting") : "";
    $("#wheel-left").classList.toggle("hidden", !queue.left_over);
    $("#wheel-left-text").textContent = !queue.left_over ? "" : TN.count(queue.left_over, "{0} spin is left over from the last time.", "{0} spins are left over from the last time.")
      + (queue.names.length ? " " + queue.names.join(", ") : "");
  }
  const unsaved = new Set();                       // fields of the segments that were changed and are not stored yet
  const saveSoon = TN.debounce(function () {
    const sent = Array.from(unsaved), stored = function (yes) { sent.forEach(function (field) { TN.mark(field, !yes); if (yes) { unsaved.delete(field); TN.typing(field, false); } }); };
    save().then(function () { stored(true); }, function () { stored(false); });
  }, 600);

  TN.tab("wheel", {
    init() {
      $("#wheel-url").value = linkUrl("/overlay/wheel");
      TN.socket.on("wheel_waiting", waiting);
      TN.socket.on("wheel_result", function (result) {
        $("#wheel-last").textContent = TN.t(result.triggered_by ? "Last result: {0} (spun by {1})" : "Last result: {0}", [result.label, result.triggered_by]);
      });
    },
    async show() {
      rules = (await api("/api/actions")).rules;
      const answer = await api("/api/wheel"), data = answer.wheel;
      currency = answer.currency;
      setHTML("#wheel-segments", html`${data.segments.map(segmentRow)}`);
      shares();
      waiting(answer.waiting);
      TN.form.fill("#wheel-settings", data);
      $("#wheel-preview").src = overlayUrl("/overlay/wheel", { preview: 1 });
    },
    hide() { $("#wheel-preview").removeAttribute("src"); },
  });
  TN.on("wheel.changed", function (field) { unsaved.add(field); TN.typing(field, true); shares(); saveSoon(); });
  TN.on("wheel.save", save);
  TN.on("wheel.add", function () {
    const count = $$("#wheel-segments [data-segment]").length;
    if (count >= 24) { TN.toast("A wheel can have up to 24 segments.", "error"); return; }
    $("#wheel-segments").insertAdjacentHTML("beforeend", segmentRow({ label: "New prize", color: COLORS[count % COLORS.length], weight: 1 }).value);
    const input = $("#wheel-segments [data-segment]:last-child input"); input.focus(); input.select();
    shares();
    saveSoon();
  });
  TN.on("wheel.removeSegment", function (button) {
    if ($$("#wheel-segments [data-segment]").length <= 2) { TN.toast("The wheel needs at least two segments.", "error"); return; }
    button.closest("[data-segment]").remove();
    shares();
    saveSoon();
  });
  TN.on("wheel.spin", async function () { await post("/api/wheel/spin", {}); });
  TN.on("wheel.clear", async function () {
    if (!(await TN.confirm({ title: "Clear the waiting spins?", message: "They will not be spun any more. Viewers who paid coins for a spin get their coins back.", confirmText: "Clear" }))) return;
    waiting((await post("/api/wheel/waiting/clear")).waiting);
  });
  TN.on("wheel.spinLeft", async function () { waiting((await post("/api/wheel/waiting/spin")).waiting); });
})();
