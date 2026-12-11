/* Wheel of Fortune tab. Segment edits are saved a moment after typing stops. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, overlayUrl } = TN;
  let rules = [];
  const COLORS = ["#f59e0b", "#10b981", "#3b82f6", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16"];

  function segmentRow(segment) {
    return html`<div class="grid grid-cols-[1fr_52px_64px_84px_1fr_32px] gap-2 items-center" data-segment>
      <input class="tn-input" name="label" value="${segment.label}" maxlength="40" data-input="wheel.changed" aria-label="Segment text">
      <input type="color" name="color" value="${segment.color}" data-input="wheel.changed" class="w-full h-10 rounded-lg bg-black border border-gray-700 cursor-pointer" aria-label="Segment colour">
      <input class="tn-input" name="weight" type="number" min="1" max="100" value="${segment.weight || 1}" data-input="wheel.changed" aria-label="Chance">
      <input class="tn-input" name="coins" type="number" min="0" value="${segment.coins || 0}" data-input="wheel.changed" aria-label="Coin prize">
      <select class="tn-input" name="rule_id" data-change="wheel.changed" aria-label="Rule to run"><option value="">Nothing</option>${rules.map(function (r) {
        return html`<option value="${r.id}" ${r.id === segment.rule_id ? raw("selected") : ""}>${r.name}</option>`; })}</select>
      <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="wheel.removeSegment" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>`;
  }
  function readSegments() {
    return $$("#wheel-segments [data-segment]").map(function (row) { return TN.form.read(row); })
      .filter(function (s) { return s.label.trim(); }).map(function (s) { return { label: s.label.trim(), color: s.color, weight: s.weight || 1, rule_id: Number(s.rule_id) || null, coins: s.coins || 0 }; });
  }
  async function save() {
    const body = Object.assign(TN.form.read("#wheel-settings"), { segments: readSegments() });
    if (body.segments.length < 2) { TN.toast("The wheel needs at least two segments.", "error"); return; }
    await post("/api/wheel", body);
  }
  const saveSoon = TN.debounce(function () { save().catch(function () {}); }, 600);

  TN.tab("wheel", {
    init() {
      $("#wheel-url").value = overlayUrl("/overlay/wheel");
      TN.socket.on("wheel_result", function (result) {
        $("#wheel-last").textContent = TN.t(result.triggered_by ? "Last result: {0} (spun by {1})" : "Last result: {0}", [result.label, result.triggered_by]);
      });
    },
    async show() {
      rules = (await api("/api/actions")).rules;
      const data = (await api("/api/wheel")).wheel;
      setHTML("#wheel-segments", html`${data.segments.map(segmentRow)}`);
      TN.form.fill("#wheel-settings", data);
      $("#wheel-preview").src = overlayUrl("/overlay/wheel", { preview: 1 });
    },
    hide() { $("#wheel-preview").removeAttribute("src"); },
  });
  TN.on("wheel.changed", saveSoon);
  TN.on("wheel.save", save);
  TN.on("wheel.add", function () {
    const count = $$("#wheel-segments [data-segment]").length;
    if (count >= 24) { TN.toast("A wheel can have up to 24 segments.", "error"); return; }
    $("#wheel-segments").insertAdjacentHTML("beforeend", segmentRow({ label: "New prize", color: COLORS[count % COLORS.length], weight: 1 }).value);
    const input = $("#wheel-segments [data-segment]:last-child input"); input.focus(); input.select();
    saveSoon();
  });
  TN.on("wheel.removeSegment", function (button) {
    if ($$("#wheel-segments [data-segment]").length <= 2) { TN.toast("The wheel needs at least two segments.", "error"); return; }
    button.closest("[data-segment]").remove();
    saveSoon();
  });
  TN.on("wheel.spin", async function () { await post("/api/wheel/spin", {}); });
})();
