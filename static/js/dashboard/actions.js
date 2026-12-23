/* Actions & Events tab: the rule list and the rule editor. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, put, del, fmt } = TN;
  const TRIGGERS = { gift: ["fa-gift", "Gift"], follow: ["fa-heart", "Follow"], like: ["fa-thumbs-up", "Likes"], share: ["fa-share", "Share"],
    join: ["fa-right-to-bracket", "Join"], subscribe: ["fa-star", "New Super Fan"], chat: ["fa-comment", "Chat"], interval: ["fa-clock", "Repeats"],
    emote: ["fa-face-smile", "Subscriber emote"], first_activity: ["fa-hand", "First time in this stream"] };
  const ACTIONS = { sound: ["fa-volume-high", "Play a sound"], overlay: ["fa-image", "Show an alert"], tts: ["fa-comment-dots", "Speak a text"],
    keystroke: ["fa-keyboard", "Press keys"], obs_scene: ["fa-clapperboard", "Switch OBS scene"], obs_source: ["fa-eye", "Show / hide OBS source"],
    discord: ["fa-paper-plane", "Send to Discord"], webhook: ["fa-link", "Call a webhook"], wheel_spin: ["fa-dharmachakra", "Spin the wheel"], timer_add: ["fa-hourglass-half", "Change the timer"],
    chat: ["fa-robot", "Chatbot says"], coins: ["fa-coins", "Give coins"], goal: ["fa-trophy", "Change a goal"], group: ["fa-layer-group", "Run rules"],
    minecraft: ["fa-cube", "Minecraft"], streamerbot: ["fa-plug", "Streamer.bot"], titan: ["fa-dragon", "Titan Raid"], giveaway: ["fa-ticket", "Giveaway"],
    control: ["fa-gamepad", "Control"] };
  const CONTROLS = { wins_more: "One more win", wins_less: "One win less", poll_start: "Start the poll", poll_stop: "End the poll", coinmatch_start: "Start coin match", coinmatch_stop: "End coin match",
    pointsdrop_start: "Start a points drop", battle_start: "Start battle", battle_stop: "Stop battle", penalty_start: "Start penalty", penalty_stop: "Stop penalty", timer_toggle: "Start or pause the timer",
    timer_start: "Start the timer", timer_pause: "Pause the timer", timer_reset: "Reset the timer", song_skip: "Skip song" };
  const PER_GIFT = ["sound", "keystroke", "minecraft", "wheel_spin", "timer_add", "goal", "coins", "control", "group"];      // as in tiknova/actions.py
  /** Of what a rule can control, only the wins can be counted once for every gift: a poll is started once. */
  const perGift = function (type, what) { return PER_GIFT.includes(type) && (type !== "control" || /^wins_/.test(what)); };
  const GIVEAWAY = { open: "Open the giveaway", close: "Close the entries", draw: "Draw the winners" };
  const TRICKS = { rally: "Call the rally (double hits)", heal: "Heal everyone who is knocked out", shield: "Raise the shield", strike: "Let the Titan strike" };
  const WHO = { everyone: "", followers: "followers only", subscribers: "Super Fans only", moderators: "moderators only" };
  let rules = [], opened = 0;

  function when(rule) {
    const on = rule.trigger, say = TN.t;
    let text = say(TRIGGERS[rule.trigger_type][1]);
    if (rule.trigger_type === "gift") text = (on.gift_name || say("Any gift")) + (on.min_coins ? " " + say("≥ {0} coins", [fmt.num(on.min_coins)]) : "");
    if (rule.trigger_type === "chat") text = say(on.match === "exact" ? 'Message is "{0}"' : on.match === "command" ? 'Command "{0}"' : 'Message contains "{0}"', [on.keyword]);
    if (rule.trigger_type === "like") text = on.min_likes > 1 ? say("Every {0} likes of a viewer", [fmt.num(on.min_likes)]) : say("Any like");
    if (rule.trigger_type === "interval") return say(on.only_live ? "Every {0} min while live" : "Every {0} min", [on.minutes]);
    const extra = [on.who === "top_gifters" ? say("top {0} gifters", [on.top_n || 3]) : on.who === "fan_club" ? say("Fan Club, level {0}+", [on.fan_level || 1]) : say(WHO[on.who]), on.user ? "@" + on.user : "", on.min_level ? say("level {0}+", [on.min_level]) : "",
      on.cost ? say("costs {0}", [fmt.num(on.cost)]) : ""].filter(Boolean).join(", ");
    return text + (extra ? " (" + extra + ")" : "");
  }
  function then(rule) {
    const a = rule.action, say = TN.t;
    const detail = { sound: a.sound_file, overlay: a.text || a.media_file, tts: a.text, keystroke: a.keys, obs_scene: a.scene,
      obs_source: a.source ? a.source + " · " + ({ toggle: say("toggle"), show: say("show"), hide: say("hide"), show_for: say("show {0}s", [a.seconds]) })[a.mode] : "",
      discord: a.message, webhook: a.url, timer_add: (a.seconds > 0 ? "+" : "") + a.seconds + " s",
      chat: a.text, coins: (a.amount > 0 ? "+" : "") + a.amount, goal: ({ add: "+", subtract: "−", set: "= " })[a.mode] + a.amount,
      group: say(a.mode === "random" ? "{0} rules, one at random" : "{0} rules", [(a.rule_ids || []).length]), minecraft: a.command, streamerbot: a.action, titan: say(TRICKS[a.do]), giveaway: say(GIVEAWAY[a.do]), control: say(CONTROLS[a.do]) }[rule.action_type];
    const often = rule.trigger_type === "gift" && rule.trigger.per_gift && perGift(rule.action_type, a.do) ? " · " + say("per gift, up to {0}", [rule.trigger.per_gift_most]) : "";
    return say(ACTIONS[rule.action_type][1]) + (detail ? ": " + detail : "") + often;
  }
  function lastRun(rule) {
    if (!rule.last) return html`<span class="text-gray-400">never</span>`;
    return html`<span class="${rule.last.ok ? "text-emerald-400" : "text-red-400"}" title="${rule.last.message}">
      <i class="fa-solid ${rule.last.ok ? "fa-check" : "fa-triangle-exclamation"}"></i> ${fmt.clock(new Date(rule.last.at * 1000).toISOString())}</span>`;
  }
  function row(rule) {
    return html`<tr data-id="${rule.id}">
      <td><label class="tn-switch"><input type="checkbox" data-change="actions.toggle" ${rule.enabled ? raw("checked") : ""} aria-label="Rule enabled"><span></span></label></td>
      <td class="font-bold text-white">${rule.name}</td>
      <td><i class="fa-solid ${TRIGGERS[rule.trigger_type][0]} text-yellow-400 mr-2"></i>${when(rule)}</td>
      <td class="max-w-xs truncate"><i class="fa-solid ${ACTIONS[rule.action_type][0]} text-cyan-400 mr-2"></i>${then(rule)}</td>
      <td data-last>${lastRun(rule)}</td>
      <td class="text-right whitespace-nowrap">
        <button type="button" class="tn-icon-btn" data-action="actions.test" title="Run this rule now"><i class="fa-solid fa-play"></i></button>
        <button type="button" class="tn-icon-btn" data-action="actions.edit" title="Edit"><i class="fa-solid fa-pen"></i></button>
        <button type="button" class="tn-icon-btn" data-action="actions.duplicate" title="Duplicate"><i class="fa-solid fa-clone"></i></button>
        <button type="button" class="tn-icon-btn hover:!text-red-400" data-action="actions.remove" title="Delete"><i class="fa-solid fa-trash"></i></button>
      </td></tr>`;
  }
  async function load() {
    rules = (await api("/api/actions")).rules;
    setHTML("#actions-body", html`${rules.map(row)}`);
    $("#actions-empty").classList.toggle("hidden", rules.length > 0);
    $("#actions-search").classList.toggle("hidden", rules.length < 8 && !$("#actions-search").value);
    search();
  }
  /** Only the rules whose row has every word typed: the name, what starts it, what it does. */
  function search() {
    const words = $("#actions-search").value.toLowerCase().split(/\s+/).filter(Boolean);
    let found = 0;
    $$("#actions-body tr").forEach(function (line) {
      const text = line.textContent.toLowerCase(), fits = words.every(function (word) { return text.includes(word); });
      line.classList.toggle("hidden", !fits);
      if (fits) found++;
    });
    $("#actions-nothing").classList.toggle("hidden", found > 0 || !rules.length);
  }
  TN.on("actions.search", search);
  const ruleOf = function (element) { const id = Number(element.closest("[data-id]").dataset.id); return rules.find(function (r) { return r.id === id; }); };

  // ── Editor ──────────────────────────────────────────────────────────────
  function showFields() {
    const trigger = $("#rule-trigger").value, action = $("#rule-action").value;
    $$("#rule-modal [data-for-trigger]").forEach(function (n) { n.classList.toggle("hidden", !n.dataset.forTrigger.split(" ").includes(trigger)); });
    $$("#rule-modal [data-for-action]").forEach(function (n) { n.classList.toggle("hidden", !n.dataset.forAction.split(" ").includes(action)); });
    $("#rule-per-gift").classList.toggle("hidden", !perGift(action, $("#rule-control-do").value));
    $$("#rule-modal [data-for-who]").forEach(function (n) { n.classList.toggle("hidden", trigger === "interval" || n.dataset.forWho !== $("#rule-who").value); });
  }
  function options(select, values, selected, emptyLabel) {
    const list = values.slice();
    if (selected && !list.includes(selected)) list.unshift(selected);  // keep a value whose file or scene is gone, so it is visible
    setHTML(select, html`${emptyLabel !== undefined ? html`<option value="">${emptyLabel}</option>` : ""}${list.map(function (v) {
      return html`<option data-notranslate value="${v}" ${v === selected ? raw("selected") : ""}>${v}</option>`; })}`);
  }
  async function openEditor(rule) {
    const r = rule || { name: "", trigger_type: "gift", trigger: { who: "everyone" }, action_type: "overlay", action: { duration: 5, volume: 100, text: "{user} sent {count}x {gift}!" }, cooldown_seconds: 0, user_cooldown_seconds: 0 };
    const t = r.trigger, a = r.action;
    $("#rule-modal-title").textContent = rule && rule.id ? "Edit rule" : "New rule";
    $("#rule-id").value = rule && rule.id ? rule.id : "";
    TN.form.fill("#rule-form", {
      name: r.name, trigger_type: r.trigger_type, action_type: r.action_type, cooldown_seconds: r.cooldown_seconds, user_cooldown_seconds: r.user_cooldown_seconds,
      who: t.who || "everyone", user: t.user || "", gift_name: t.gift_name || "", min_coins: t.min_coins || 0, keyword: t.keyword || "", match: t.match || "command", min_likes: t.min_likes || 1,
      minutes: t.minutes || 10, only_live: t.only_live !== false, url: a.url || "", method: a.method || "POST",
      volume: a.volume === undefined ? 100 : a.volume, text: a.text || "", duration: a.duration || 5, style: a.style || "auto", tts_text: r.action_type === "tts" ? a.text || "" : "",
      keys: a.keys || "", hold_ms: a.hold_ms || 60, mode: a.mode || "toggle", seconds: r.action_type === "obs_source" ? a.seconds || 5 : 5,
      message: a.message || "", timer_seconds: r.action_type === "timer_add" ? a.seconds : 60,
      top_n: t.top_n || 3, fan_level: t.fan_level || 1, min_level: t.min_level || 0, cost: t.cost || 0, screen: a.screen || 1,
      chat_text: r.action_type === "chat" ? a.text || "" : "", coin_amount: r.action_type === "coins" ? a.amount : 10,
      goal_mode: r.action_type === "goal" ? a.mode : "add", goal_amount: r.action_type === "goal" ? a.amount : 1,
      group_mode: r.action_type === "group" ? a.mode : "all", mc_command: a.command || "", sb_action: r.action_type === "streamerbot" ? a.action || "" : "",
      titan_do: r.action_type === "titan" ? a.do : "rally",
      giveaway_do: r.action_type === "giveaway" ? a.do : "open", control_do: r.action_type === "control" ? a.do : "wins_more",
      per_gift: !!t.per_gift, per_gift_most: t.per_gift_most || 20,
    });
    // Other rules this one can run, and the goals it can move.
    const picked = r.action_type === "group" ? a.rule_ids || [] : [];
    const others = rules.filter(function (other) { return !rule || other.id !== rule.id; });
    setHTML("#rule-group-list", others.length ? html`${others.map(function (other) {
      return html`<label class="flex items-center gap-2 text-sm text-gray-200 cursor-pointer"><input type="checkbox" data-group-rule value="${other.id}" ${picked.includes(other.id) ? raw("checked") : ""}>
        <span class="truncate" data-notranslate>${other.name}</span><span class="text-gray-400 text-xs truncate">${then(other)}</span></label>`; })}` : html`<p class="tn-hint">There are no other rules yet.</p>`);
    showFields();
    TN.modal.open("rule-modal");
    // The rule's own choices are there at once; each list follows by itself when its answer comes.
    const mine = ++opened, now = function (id, stored, first) { return first ? stored || "" : $(id).value; };
    const sounds = function (names, first) {
      options($("#rule-sound"), names, now("#rule-sound", r.action_type === "sound" ? a.sound_file : "", first), "Choose a sound…");
      options($("#rule-alert-sound"), names, now("#rule-alert-sound", r.action_type === "overlay" ? a.sound_file : "", first), "No sound");
    };
    const media = function (names, first) { options($("#rule-media"), names, now("#rule-media", a.media_file, first), "No picture"); };
    const goals = function (list, first) {
      const chosen = Number(now("#rule-goal", r.action_type === "goal" ? a.goal_id : 0, first)) || 0;
      const all = chosen && !list.some(function (g) { return g.id === chosen; }) ? [{ id: chosen, name: "#" + chosen }].concat(list) : list;
      setHTML("#rule-goal", html`<option value="0">Choose a goal…</option>${all.map(function (g) { return html`<option data-notranslate value="${g.id}" ${g.id === chosen ? raw("selected") : ""}>${g.name}</option>`; })}`);
    };
    const voices = function (list, first) {
      const chosen = now("#rule-voice", a.voice, first), some = list.slice(0, 400);
      if (chosen && !some.some(function (v) { return v.id === chosen; })) some.unshift(list.find(function (v) { return v.id === chosen; }) || { id: chosen, label: chosen });
      setHTML("#rule-voice", html`<option value="">Default voice</option>${some.map(function (v) { return html`<option value="${v.id}" ${v.id === chosen ? raw("selected") : ""}>${v.label}</option>`; })}`);
    };
    const scenes = function (data, first) { options($("#rule-scene"), data.scenes || [], now("#rule-scene", a.scene, first), data.success ? "Choose a scene…" : "OBS is not connected"); };
    const sources = function (data, first) { options($("#rule-source"), data.sources || [], now("#rule-source", a.source, first), data.success ? "Choose a source…" : "OBS is not connected"); };
    sounds([], true); media([], true); goals([], true); voices([], true); scenes({ success: true }, true); sources({ success: true }, true);
    const ask = function (url, fill) {
      return api(url, { quiet: true, allowFail: true }).then(function (data) { if (mine === opened) fill(data); }, function () { /* the stored choice stays */ });
    };
    return Promise.all([
      ask("/api/sounds", function (d) { sounds(d.sounds.map(function (x) { return x.filename; })); }), ask("/api/media", function (d) { media(d.files); }),
      ask("/api/tts/voices", function (d) { voices(d.voices); }), ask("/api/goals", function (d) { goals(d.goals); }),
      ask("/api/obs/scenes", function (d) { scenes(d); $("#rule-obs-hint").classList.toggle("hidden", !!d.success); }), ask("/api/obs/sources", sources)]);
  }
  function collect() {
    const f = TN.form.read("#rule-form");
    const trigger = { who: f.who, user: f.user, top_n: f.top_n || 3, fan_level: f.fan_level || 1, min_level: f.min_level || 0, cost: f.cost || 0 };
    if (f.trigger_type === "gift") Object.assign(trigger, { gift_name: f.gift_name, min_coins: f.min_coins || 0, per_gift: f.per_gift, per_gift_most: f.per_gift_most || 20 });
    if (f.trigger_type === "chat") Object.assign(trigger, { keyword: f.keyword, match: f.match });
    if (f.trigger_type === "like") trigger.min_likes = f.min_likes || 1;
    if (f.trigger_type === "interval") Object.assign(trigger, { minutes: f.minutes || 10, only_live: f.only_live });
    const action = {
      sound: { sound_file: f.sound_file, volume: f.volume }, tts: { text: f.tts_text, voice: f.voice },
      overlay: { text: f.text, media_file: f.media_file, sound_file: f.alert_sound_file, duration: f.duration, volume: f.volume, style: f.style, screen: Number(f.screen) || 1 },
      chat: { text: f.chat_text }, coins: { amount: f.coin_amount || 0 }, goal: { goal_id: Number(f.goal_id) || 0, mode: f.goal_mode, amount: f.goal_amount || 0 },
      group: { mode: f.group_mode, rule_ids: $$("#rule-group-list [data-group-rule]:checked").map(function (box) { return Number(box.value); }) },
      minecraft: { command: f.mc_command }, streamerbot: { action: f.sb_action },
      keystroke: { keys: f.keys, hold_ms: f.hold_ms }, obs_scene: { scene: f.scene },
      obs_source: { source: f.source, mode: f.mode, seconds: f.seconds }, discord: { message: f.message }, webhook: { url: f.url, method: f.method },
      wheel_spin: {}, timer_add: { seconds: f.timer_seconds }, titan: { do: f.titan_do }, giveaway: { do: f.giveaway_do }, control: { do: f.control_do },
    }[f.action_type];
    return { name: f.name.trim() || when({ trigger_type: f.trigger_type, trigger: Object.assign({ who: "everyone", min_likes: 1, minutes: 10, only_live: true }, trigger) }),
      trigger_type: f.trigger_type, trigger: trigger, action_type: f.action_type, action: action,
      cooldown_seconds: f.cooldown_seconds || 0, user_cooldown_seconds: f.user_cooldown_seconds || 0 };
  }

  TN.tab("actions", {
    init() {
      TN.socket.on("action_fired", function (result) {
        const rule = rules.find(function (r) { return r.id === result.id; });
        const tr = $('#actions-body tr[data-id="' + result.id + '"]');
        if (!rule || !tr) return;
        rule.last = result;
        setHTML($("[data-last]", tr), lastRun(rule));
        tr.classList.remove("tn-flash"); void tr.offsetWidth; tr.classList.add("tn-flash");
      });
    },
    show: load,
  });
  TN.on("actions.create", function () { return openEditor(null); });
  // From the Gift Catalogue: a new rule for one gift.
  TN.on("actions.createFor", function (el) {
    TN.show("actions");
    return openEditor({ name: "", trigger_type: "gift", trigger: { who: "everyone", gift_name: el.dataset.gift }, action_type: "overlay",
      action: { duration: 5, volume: 100, text: "{user} sent {count}x {gift}!" }, cooldown_seconds: 0, user_cooldown_seconds: 0 });
  });
  TN.on("actions.edit", function (el) { return openEditor(ruleOf(el)); });
  // The gift animations of the alerts overlay, with the kinds of gifts each one is used for.
  const GALLERY = [
    ["lanes", "giftbox", "Small cards", "the everyday alert; the same gift again raises the counter"],
    ["rose", "rose", "Rose petals", "Rose, Rosa, flowers, bouquets, Sakura"], ["hearts", "heart", "Hearts", "Heart Me, Finger Heart, Hand Hearts, Love you, kisses"],
    ["tiktok", "note", "TikTok glitch", "TikTok"], ["gg", "gamepad", "GG arcade", "GG, Game Controller"], ["sweets", "doughnut", "Sweets", "Doughnut, Ice Cream Cone, cakes, candy"],
    ["perfume", "sparkle", "Sparkling mist", "Perfume, Lipstick, Mirror"], ["party", "popper", "Party", "Confetti, Fireworks, Balloons, Garland, Thumbs Up"],
    ["cash", "banknote", "Cash rain", "Money Gun, Gold Mine, coins, treasure"], ["paws", "pup", "Paws", "Corgi, Panda, kittens, bunnies, Tiny Diny"],
    ["cosmic", "planet", "Galaxy", "Galaxy, Planet, TikTok Universe, Star, Comet"], ["roar", "lion", "Golden roar", "Lion, Tiger, Leopard, Wolf"],
    ["speed", "car", "Full speed", "Sports Car, Motorcycle, Train, Private Jet, Yacht"], ["feathers", "swan", "Feathers", "Swan, Butterfly, Paper Crane, Falcon"],
    ["launch", "rocket", "Rocket launch", "Rocket, Interstellar"], ["royal", "crown", "Royal", "Crown, Castle Fantasy, Champion, Trophy"],
    ["ocean", "whale", "Ocean", "Whale Diving, Dolphin, Mermaid, Jellyfish"], ["fire", "dragon", "Dragon fire", "Dragon Flame, Phoenix, Lightning Bolt"],
    ["music", "mic", "Concert", "Mic, Guitar, Disco Ball, Headphones"], ["sport", "trophy", "Sport", "Soccer Ball, Boxing Gloves, Weights"],
    ["feast", "cheers", "Food and drinks", "Cheers, Coffee, Pizza, Burger"], ["magic", "unicorn", "Magic", "Unicorn Fantasy, Magic Lamp, Wishing Bottle"],
    ["bling", "gem", "Bling", "Diamond Ring, Sunglasses, Necklace, Cap"], ["spooky", "ghost", "Spooky", "Ghost, Pumpkin, Halloween gifts"],
    ["winter", "tree", "Winter", "Santa, Snowman, Christmas gifts"], ["nature", "rainbow", "Nature", "Rainbow, Sun, Trees, Garden"],
    ["showcase", "giftbox", "Showcase", "every other gift, built from its own picture"],
  ];
  function showTheme(id) {
    const entry = GALLERY.find(function (g) { return g[0] === id; }) || GALLERY[0];
    $("#themes-preview").src = TN.overlayUrl("/overlay/alerts", { preview: 1, demo: entry[0] });
    $("#themes-name").textContent = entry[2];
    $("#themes-gifts").textContent = "· " + entry[3];
    $$("#themes-list button").forEach(function (button) { button.classList.toggle("active", button.dataset.theme === entry[0]); });
  }
  TN.on("actions.gallery", function () {
    setHTML("#themes-list", html`${GALLERY.map(function (g) {
      return html`<button type="button" class="tn-nav-btn !whitespace-normal" data-action="actions.theme" data-theme="${g[0]}">${raw(ART.svg(g[1], 24))} ${g[2]}</button>`; })}`);
    TN.modal.open("themes-modal");
    showTheme("lanes");
  });
  TN.on("actions.theme", function (button) { showTheme(button.dataset.theme); });
  TN.on("actions.closeGallery", function () { $("#themes-preview").removeAttribute("src"); TN.modal.close("themes-modal"); });
  TN.on("actions.fields", showFields);
  TN.on("actions.previewStyle", async function () {
    const style = $("#rule-style").value;
    await post("/api/overlays/alerts/test", { style: style, gift: $("#rule-gift").value || "Rose", coins: 1000 });
    TN.toast("Playing in the Alerts overlay.", "info", 1800);
  });
  TN.on("actions.save", async function () {
    const id = $("#rule-id").value, body = collect();
    if (id) await put("/api/actions/" + id, body); else { await post("/api/actions", body); $("#actions-search").value = ""; }      // so the new rule is seen
    TN.modal.close("rule-modal");
    TN.toast("Rule saved.", "success");
    await load();
  });
  TN.on("actions.toggle", async function (el) { await put("/api/actions/" + ruleOf(el).id, { enabled: el.checked }); ruleOf(el).enabled = el.checked; });
  TN.on("actions.test", async function (el) { const result = await post("/api/actions/" + ruleOf(el).id + "/test"); TN.toast(result.message, "success"); });
  TN.on("actions.duplicate", async function (el) {
    const r = ruleOf(el);
    await post("/api/actions", { name: TN.t("{0} (copy)", [r.name]), trigger_type: r.trigger_type, trigger: r.trigger, action_type: r.action_type, action: r.action,
      cooldown_seconds: r.cooldown_seconds, user_cooldown_seconds: r.user_cooldown_seconds, enabled: false });
    await load();
  });
  TN.on("actions.remove", async function (el) {
    const r = ruleOf(el);
    if (!(await TN.confirm({ title: "Delete this rule?", message: TN.t('"{0}" will be removed.', [r.name]) }))) return;
    await del("/api/actions/" + r.id);
    await load();
  });
  /** The five rules nearly everybody starts with. Their texts go onto the stream, so they are made in the language of the app. */
  /** The first rules of a new stream (STARTER in tiknova/actions.py), with their texts in the language of the audience. */
  TN.starterRules = function () { return post("/api/actions/starter"); };
  TN.on("actions.starter", async function () {
    await TN.starterRules();
    TN.toast("Five rules created. Open the Alerts overlay in OBS to see them.", "success");
    await load();
  });
})();
