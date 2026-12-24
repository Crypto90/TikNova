/* Goals tab. The table follows the live values over the socket. */
"use strict";
(function () {
  const { $, html, raw, setHTML, api, post, put, del, fmt, overlayUrl, linkUrl } = TN;
  const TYPES = { follow: "New followers", like: "Likes", gift: "Gift coins", share: "Shares", subscribe: "New subscribers",
    viewers: "Viewers now", points: "Coins earned", custom: "By hand or rules" };
  let goals = [], drawn = "", filled = null;      // drawn: which rows the table has; filled: what the editor was opened with
  const goalOf = function (element) { const id = Number(element.closest("[data-id]").dataset.id); return goals.find(function (g) { return g.id === id; }); };

  const percentOf = function (g) { return Math.min(100, Math.round(g.current_value / Math.max(1, g.target_value) * 100)); };
  /** The numbers move with every like. Only they are changed then: a row that is built anew swallows the click that is just on
      its way, and takes the focus from whoever uses the keyboard. */
  function render() {
    const rows = goals.map(function (g) { return [g.id, g.name, g.goal_type].join(" "); }).join("\n");
    if (rows === drawn) goals.forEach(function (g) {
      const row = $('#goals-body [data-id="' + g.id + '"]');
      $("[data-bar]", row).style.width = percentOf(g) + "%";
      $("[data-numbers]", row).textContent = fmt.num(g.current_value) + " / " + fmt.num(g.target_value);
      $("input[type=checkbox]", row).checked = g.active;
    });
    else { drawn = rows; build(); }
  }
  function build() {
    setHTML("#goals-body", html`${goals.map(function (g) {
      return html`<tr data-id="${g.id}">
        <td><label class="tn-switch"><input type="checkbox" data-change="goals.toggle" ${g.active ? raw("checked") : ""} aria-label="Goal active"><span></span></label></td>
        <td class="font-bold text-white">${g.name}</td>
        <td>${TN.t(TYPES[g.goal_type] || g.goal_type)}</td>
        <td style="min-width: 190px"><div class="flex items-center gap-3"><div class="flex-1 h-2 rounded-full bg-gray-800 overflow-hidden"><div class="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-700" data-bar style="width:${percentOf(g)}%"></div></div>
          <span class="tabular-nums text-xs whitespace-nowrap" data-numbers data-notranslate>${fmt.num(g.current_value)} / ${fmt.num(g.target_value)}</span></div></td>
        <td><button type="button" class="tn-btn-ghost tn-btn-sm" data-action="goals.copy"><i class="fa-solid fa-copy"></i> Copy link</button></td>
        <td class="text-right whitespace-nowrap">
          <button type="button" class="tn-icon-btn" data-action="goals.step" data-mode="subtract" title="One less"><i class="fa-solid fa-minus"></i></button>
          <button type="button" class="tn-icon-btn" data-action="goals.step" data-mode="add" title="One more"><i class="fa-solid fa-plus"></i></button>
          <button type="button" class="tn-icon-btn" data-action="goals.reset" title="Set back to zero"><i class="fa-solid fa-rotate-left"></i></button>
          <button type="button" class="tn-icon-btn" data-action="goals.edit" title="Edit"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="goals.remove" title="Delete"><i class="fa-solid fa-trash"></i></button></td></tr>`; })}`);
    $("#goals-empty").classList.toggle("hidden", goals.length > 0);
    $("#goals-reset-all").classList.toggle("hidden", goals.length < 2);
  }
  async function load() { goals = (await api("/api/goals")).goals; render(); }
  function preview() { $("#goal-preview").src = overlayUrl("/overlay/goals", { preview: 1, preview_style: $("#goal-style").value }); }
  /** The viewer count is a number that is, not one that adds up, so it cannot start again from zero. */
  function fields() {
    const viewers = $("#goal-type").value === "viewers", again = $('#goal-complete option[value="repeat"]');
    again.hidden = again.disabled = viewers;
    if (viewers && $("#goal-complete").value === "repeat") $("#goal-complete").value = "stay";
  }
  async function openEditor(goal) {
    $("#goal-modal-title").textContent = goal ? "Edit goal" : "New goal";
    $("#goal-id").value = goal ? goal.id : "";
    await TN.fillRules("#goal-rule", goal ? goal.rule_id : 0);
    TN.form.fill("#goal-form", goal || { name: "Follower Goal", goal_type: "follow", target_value: 100, current_value: 0, style: "modern_cyan", on_complete: "stay", rule_id: 0, hide_done: false, each_stream: false });
    fields();
    filled = goal ? TN.form.read("#goal-form") : null;
    preview();
    TN.modal.open("goal-modal");
  }
  TN.tab("goals", {
    init() { TN.socket.on("goals_updated", function (data) { goals = data.goals; if (!$("#section-goals").classList.contains("hidden")) render(); }); },
    show: load,
  });
  TN.on("goals.create", function () { return openEditor(null); });
  TN.on("goals.edit", function (el) { return openEditor(goalOf(el)); });
  TN.on("goals.step", function (el) { return post("/api/goals/" + goalOf(el).id + "/change", { mode: el.dataset.mode, amount: 1 }); });
  TN.on("goals.preview", preview);
  TN.on("goals.fields", fields);
  TN.on("goals.save", async function () {
    const id = $("#goal-id").value, body = TN.form.read("#goal-form");
    // Only what was changed here: the goal has been counting on since the editor was opened.
    if (id && filled) Object.keys(filled).forEach(function (name) { if (body[name] === filled[name]) delete body[name]; });
    if ("rule_id" in body) body.rule_id = Number(body.rule_id) || 0;
    if (id) await put("/api/goals/" + id, body); else await post("/api/goals", body);
    TN.modal.close("goal-modal");
    TN.toast("Goal saved.", "success");
    await load();
  });
  TN.on("goals.toggle", function (el) { return put("/api/goals/" + goalOf(el).id, { active: el.checked }); });
  TN.on("goals.copy", function (el) { return TN.copy(linkUrl("/overlay/goals", { goal: goalOf(el).id })); });
  TN.on("goals.reset", async function (el) {
    const g = goalOf(el);
    if (!(await TN.confirm({ title: "Set this goal back to zero?", message: TN.t('"{0}" stands at {1}. This cannot be undone.', [g.name, fmt.num(g.current_value)]), confirmText: "Set to zero" }))) return;
    await post("/api/goals/" + g.id + "/reset");
  });
  TN.on("goals.resetAll", async function () {
    if (!(await TN.confirm({ title: "Set all goals back to zero?", message: "Every goal starts again at zero, also one you gave a starting value yourself. Raised targets go back to where they began.", confirmText: "Set back" }))) return;
    await post("/api/goals/reset");
    TN.toast("All goals are back at zero.", "success");
  });
  TN.on("goals.remove", async function (el) {
    const g = goalOf(el);
    if (!(await TN.confirm({ title: "Delete this goal?", message: TN.t('"{0}" and its progress will be removed.', [g.name]) }))) return;
    await del("/api/goals/" + g.id);
    await load();
  });
})();
