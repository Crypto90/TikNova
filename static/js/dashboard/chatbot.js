/* Chatbot tab: commands and where their answers go. */
"use strict";
(function () {
  const { $, html, raw, setHTML, api, post, put, del, fmt } = TN;
  let commands = [];
  const commandOf = function (element) { const id = Number(element.closest("[data-id]").dataset.id); return commands.find(function (c) { return c.id === id; }); };

  function paintStatus(config) {
    $("#chatbot-session-state").textContent = config.has_session ? "· saved" : "· not set";
    $("#chatbot-session-state").className = "font-normal " + (config.has_session ? "text-emerald-400" : "text-gray-500");
    const last = config.last_post;
    $("#chatbot-post-status").textContent = last && last.at ? (last.ok ? "Last post worked." : TN.t("Last post failed: {0}", [TN.t(last.message)])) : "";
    $("#chatbot-post-status").className = "mt-2 text-xs " + (last && last.ok ? "text-emerald-400" : "text-red-400");
  }
  async function load() {
    const [list, config] = await Promise.all([api("/api/commands"), api("/api/chatbot/config")]);
    commands = list.commands;
    setHTML("#commands-body", html`${commands.map(function (c) {
      return html`<tr data-id="${c.id}">
        <td><label class="tn-switch"><input type="checkbox" data-change="chatbot.toggle" ${c.enabled ? raw("checked") : ""} aria-label="Command enabled"><span></span></label></td>
        <td class="font-mono font-bold text-brand-300">!${c.command}</td>
        <td class="max-w-sm truncate" title="${c.response_template}">${c.speak ? html`<i class="fa-solid fa-volume-high text-sky-400 mr-2" title="Spoken aloud"></i>` : ""}${c.response_template}</td>
        <td>${c.cooldown_seconds ? c.cooldown_seconds + " s" : "–"}</td>
        <td>${c.coin_cost ? fmt.num(c.coin_cost) : "free"}</td>
        <td class="text-right whitespace-nowrap">
          <button type="button" class="tn-icon-btn" data-action="chatbot.edit" title="Edit"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="chatbot.remove" title="Delete"><i class="fa-solid fa-trash"></i></button></td></tr>`; })}`);
    $("#commands-empty").classList.toggle("hidden", commands.length > 0);
    TN.form.fill("#chatbot-settings", config.config);
    paintStatus(config.config);
  }
  function openEditor(command) {
    $("#command-modal-title").textContent = command ? "Edit command" : "New command";
    $("#command-id").value = command ? command.id : "";
    TN.form.fill("#command-form", command || { command: "", response_template: "", cooldown_seconds: 5, coin_cost: 0, speak: false });
    TN.modal.open("command-modal");
  }
  TN.tab("chatbot", {
    init() { TN.socket.on("chatbot_post_status", function (last) { paintStatus({ has_session: true, last_post: last }); }); },
    show: load,
  });
  TN.on("chatbot.create", function () { openEditor(null); });
  TN.on("chatbot.edit", function (el) { openEditor(commandOf(el)); });
  TN.on("chatbot.save", async function () {
    const id = $("#command-id").value, body = TN.form.read("#command-form");
    if (id) await put("/api/commands/" + id, body); else await post("/api/commands", body);
    TN.modal.close("command-modal");
    TN.toast("Command saved.", "success");
    await load();
  });
  TN.on("chatbot.toggle", async function (el) { await put("/api/commands/" + commandOf(el).id, { enabled: el.checked }); });
  TN.on("chatbot.remove", async function (el) {
    const c = commandOf(el);
    if (!(await TN.confirm({ title: "Delete this command?", message: TN.t("!{0} will be removed.", [c.command]) }))) return;
    await del("/api/commands/" + c.id);
    await load();
  });
  TN.on("chatbot.config", async function () { paintStatus((await post("/api/chatbot/config", TN.form.read("#chatbot-settings"))).config); });
  TN.on("chatbot.session", async function () {
    const session = $("#chatbot-session").value.trim();
    if (!session) { TN.toast("Paste the sessionid first.", "error"); return; }
    paintStatus((await post("/api/chatbot/config", { session_id: session, tt_target_idc: $("#chatbot-idc").value.trim() })).config);
    $("#chatbot-session").value = "";
    TN.toast("Session saved on this computer.", "success");
  });
  TN.on("chatbot.forget", async function () {
    paintStatus((await post("/api/chatbot/config", { session_id: "", tt_target_idc: "", post_to_tiktok: false })).config);
    $('#chatbot-settings [name="post_to_tiktok"]').checked = false;
    TN.toast("Session removed.", "success");
  });
  TN.on("chatbot.say", async function () {
    const input = $("#chatbot-say-text");
    if (!input.value.trim()) return;
    await post("/api/chatbot/say", { text: input.value.trim() });
    input.value = "";
  });
})();
