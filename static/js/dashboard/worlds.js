/* 3D Games tab: the full 3D games the streamer plays (tiknova/hosted.py). Every game answers /api/<game>,
   /api/<game>/config and /api/<game>/<action> and is started in a window of its own through /api/play/open, so
   the tab handles all of them the same way; a game only adds its panel in the page (the `world` macro). */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, overlayUrl, avatar } = TN;
  const WORLDS = ["shine", "home"];                                // a new 3D game is added here and gets a panel in worlds.html
  const PULSE = { shine: function (full) { return TN.t("The pulse is {0}.", full); }, home: function (full) { return TN.t("Deep breath: {0}.", full); } };      // what likes charge up
  const VIEWERS = [["luna", "Luna"], ["max", "Max"], ["mia", "Mia"], ["yuki", "Yuki"], ["sunny", "Sunny"], ["jonas", "Jonas"], ["amira", "Amira"], ["pixel_pete", "Pixel Pete"]];
  const ASK = {
    reset: { title: "Start a new season?", message: "The game goes back to round one and forgets its fastest rounds and its stars. Coins that viewers earned stay with them.", confirmText: "New season" },
    new: { title: "Start a new round?", message: "Everything is dirty again and the round that is running does not count.", confirmText: "New round", danger: false },
  };
  const known = {}, votes = {};                                 // per game: its settings as stored, and how many places the chat can choose from right now
  let current = WORLDS[0], turn = 0;
  const panel = function (id) { return $('[data-world="' + id + '"]'); };
  const worldOf = function (element) { return element.closest("[data-world]").dataset.world; };

  function apply(id, result) {
    const box = panel(id), state = result.state, badge = $("[data-world-state]", box);
    const mood = state.phase === "won" ? ["won", TN.t("round won")] : !state.enabled ? ["off", TN.t("paused")] : state.open ? ["live", TN.t("playing")] : ["idle", TN.t("not open")];
    votes[id] = state.vote.length;
    if (id === "home" && result.records) stars(result.records);
    if (result.config) known[id] = result.config;
    else if (known[id]) {                                        // switched somewhere else, like M, Q or H in the game's own window: the form shows it too
      const now = { sound: state.sound.on, volume: state.sound.volume, ambience: state.sound.music, music_volume: state.sound.music_volume, autopilot: state.autopilot, hud: state.hud };
      if (Object.keys(now).some(function (key) { return known[id][key] !== now[key]; })) { Object.assign(known[id], now); fill(id); }
    }
    badge.textContent = mood[1];
    badge.className = "tn-badge " + ({ live: "bg-emerald-500/20 text-emerald-300", won: "bg-amber-500/20 text-amber-300" }[mood[0]] || "");
    $("[data-world-enabled]", box).checked = state.enabled;
    $("[data-world-round]", box).textContent = fmt.num(state.round);
    $("[data-world-dirt]", box).textContent = state.total ? fmt.num(state.dirt) : "–";
    $("[data-world-time]", box).textContent = state.total ? fmt.duration(state.elapsed) : "–";
    $("[data-world-record]", box).textContent = state.record ? fmt.duration(state.record) : "–";
    $("[data-world-bar]", box).style.width = (state.total ? Math.max(0, 1 - state.dirt / state.total) * 100 : 0).toFixed(1) + "%";
    $("[data-world-note]", box).textContent = !state.enabled ? TN.t("The game is switched off. Switch it on, then open it with a Play button.")
      : !state.open ? TN.t("The game is not open. Open it with a Play button; gifts only count while it is open.")
      : TN.t("{0} viewers have helped in this round.", [fmt.num(state.helpers)]) + " " + PULSE[id]([state.ready ? TN.t("charged") : Math.round(state.meter * 100) + "%"]);
    const worst = state.worst[0];
    setHTML($("[data-world-helpers]", box), html`${state.top.map(function (person, index) {
      return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-400 font-bold">${index + 1}</span>${avatar(person.avatar_url, person.nickname, 24)}
        <span class="font-bold text-white truncate flex-1">${person.nickname}</span><span class="text-amber-300 font-bold tabular-nums">${TN.t("{0} cleaned", [fmt.num(person.cleaned)])}</span></div>`; })}${worst ? html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg"><span class="w-5"></span>${avatar(worst.avatar_url, worst.nickname, 24)}
        <span class="font-bold text-white truncate flex-1">${worst.nickname}</span><span class="text-rose-300 font-bold tabular-nums">${TN.t("{0} made dirty", [fmt.num(worst.dirtied)])}</span></div>` : ""}`);
  }
  /** The three stars on the tile of a level, one for each size, and its fastest rounds when the mouse rests on them. */
  let earned = {};
  function stars(records) {
    earned = records;
    $$("#home-gallery .tn-level").forEach(function (tile) {
      const times = records[tile.dataset.place] || {}, row = $(".tn-level-stars", tile), sizes = ["small", "medium", "large"], took = sizes.map(function (size) { return times[size] ? fmt.duration(times[size]) : "–"; });
      row.classList.toggle("hidden", !Object.keys(times).length);
      row.title = TN.t("Fastest rounds: small {0}, medium {1}, large {2}", took);
      setHTML(row, html`${sizes.map(function (size) { return html`<i class="fa-${times[size] ? "solid" : "regular"} fa-star"></i>`; })}<span class="sr-only">${row.title}</span>`);
    });
  }
  function fill(id) {
    const box = panel(id);
    TN.form.fill($("[data-world-form]", box), known[id]);
    TN.levels(box);
  }
  async function pick(id) {
    current = id;
    try { localStorage.setItem("tiknova_world", id); } catch (error) { /* private mode */ }
    WORLDS.forEach(function (game) { panel(game).classList.toggle("hidden", game !== id); });
    $$("#worlds-picker [data-game]").forEach(function (button) {
      button.classList.toggle("tn-btn-primary", button.dataset.game === id);
      button.classList.toggle("tn-btn-ghost", button.dataset.game !== id);
    });
    $$("[data-world-art]", panel(id)).forEach(function (place) { if (!place.childElementCount) setHTML(place, html`${raw(ART.svg(place.dataset.worldArt, 32))}`); });      // our own drawings (static/js/art.js)
    $("[data-world-url]", panel(id)).value = overlayUrl("/overlay/" + id);
    apply(id, await api("/api/" + id));
    fill(id);
    if (id === "home") { levels(await api("/api/home/levels")); post("/api/home/levels/look"); }      // the shop is asked once a day what there is; a change comes as "home_levels_updated"
  }

  // ── The levels of VacuumAdventure: which are open, and the shop for the others (tiknova/levels.py) ──
  let have = null;
  /** The tile of a level. One that is newer than this app has none in the page: it brings its name, its line and its picture, and becomes a place to choose as well. */
  const tileOf = function (level) {
    let tile = $('[data-place="' + level.id + '"]'), option = $('#home-deck option[value="' + level.id + '"]');
    if (level.name && !tile) {
      tile = $("#home-gallery .tn-level").cloneNode(true); tile.dataset.place = level.id; $$("video", tile).forEach(function (film) { film.remove(); }); $("#home-gallery").append(tile);
      option = document.createElement("option"); option.value = level.id; $("#home-deck").append(option);
    }
    if (level.name) { $(".tn-level-name", tile).textContent = option.textContent = level.name; $(".tn-level-text", tile).textContent = level.line; $(".tn-level-told", tile).textContent = level.told; $(".tn-level-picture", tile).style.backgroundImage = 'url("' + level.picture + '")'; }
    return tile;
  };
  const titleOf = function (level) { return $('[data-place="' + level + '"] .tn-level-name').textContent; };
  const card = function (words, price, url) {
    return html`<div class="tn-stat text-left space-y-2 flex flex-col"><div class="flex flex-wrap items-center justify-between gap-x-2"><span class="font-bold text-white whitespace-nowrap"><i class="fa-solid ${words[0]} text-amber-300"></i> ${words[1]}</span><span class="font-extrabold text-amber-300 whitespace-nowrap">${price}</span></div>
      <p class="tn-hint flex-1">${words[2]}</p>
      <button type="button" class="tn-btn-primary tn-btn-sm w-full justify-center" data-action="app.open" data-url="${url}"><i class="fa-solid fa-mug-hot"></i> ${TN.t("Get it on Ko-fi")}</button></div>`;
  };
  /** What there is to buy, and for how much: the shop says it (tiknova/levels.py). */
  const offers = function (told) {
    return html`${told.offers.map(function (offer) {
      return card(offer.levels === 0 ? ["fa-crown", TN.t("All levels"), TN.t("Every level there is and every one that is still to come.")] : offer.levels === 1 ? ["fa-map-pin", TN.t("One level"), TN.t("You choose which one after buying.")]
        : ["fa-layer-group", offer.levels === 5 ? TN.t("Five levels") : TN.t("{0} levels", [offer.levels]), TN.t("You choose them one by one, whenever you like.")], offer.price, offer.url);
    })}${card(["fa-heart", TN.t("Membership"), TN.t("All levels while it runs, and everything that is sold in ControlTogether and CryptoPad.")], TN.t("{0} a month", [told.price]), told.membership)}`;
  };

  // Like on the website: the tile under the mouse, or the one the keyboard has come to, plays the film of its level. One at a time, and after a moment: a mouse that only passes loads nothing.
  let moving = null, soon = 0;
  const move = function (tile) {
    if (moving === tile) return;
    clearTimeout(soon);
    $$("#home-gallery video").forEach(function (film) { film.classList.remove("on"); setTimeout(function () { film.removeAttribute("src"); film.load(); film.remove(); }, 320); });
    moving = tile; if (!tile || !have || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    soon = setTimeout(function () {
      const film = document.createElement("video"); film.className = "tn-level-film"; film.muted = film.loop = film.playsInline = true; film.setAttribute("aria-hidden", "true"); film.src = have.media + "clips/" + tile.dataset.place + ".mp4";
      film.addEventListener("playing", function () { film.classList.add("on"); }); $(".tn-level-picture", tile).append(film); film.play().catch(function () { /* the picture stays */ });
    }, 160);
  };
  $("#home-gallery").addEventListener("pointerover", function (event) { if (event.pointerType !== "touch") move(event.target.closest(".tn-level")); });
  $("#home-gallery").addEventListener("pointerleave", function () { move(null); });
  $("#home-gallery").addEventListener("focusin", function (event) { if (event.target.matches(":focus-visible")) move(event.target.closest(".tn-level")); });
  $("#home-gallery").addEventListener("focusout", function () { move(null); });

  // A level before it is bought: its film and large pictures, from the game's website. Without a connection the small picture of its tile stands there.
  let shown = "", views = [], at = 0, pictures = 0;
  const stage = function (n) {
    const view = views[at = (n + views.length) % Math.max(1, views.length)], film = $("#level-film"), shot = $("#level-shot");
    film.classList.toggle("hidden", !view || !view.film); shot.classList.toggle("hidden", !view || view.film);
    if (view && view.film) { film.poster = view.small; if (film.getAttribute("src") !== view.src) film.src = view.src; film.play().catch(function () { /* it starts when it is there, or it is taken out below */ }); }
    else { film.pause(); if (view) shot.src = view.src; }
    $$(".tn-level-thumb", $("#level-thumbs")).forEach(function (thumb, n) { thumb.setAttribute("aria-pressed", String(n === at)); });
    $$("[data-action='levels.turn']").forEach(function (arrow) { arrow.classList.toggle("hidden", views.length < 2); });
  };
  /** What did not arrive is taken out: the website does not have it, or there is no connection. */
  const gone = function (src) { if (!shown) return; const n = views.findIndex(function (view) { return view.src === src || view.small === src; }); if (n >= 0) { views.splice(n, 1); thumbs(); stage(n < at ? at - 1 : Math.min(at, views.length - 1)); } };
  const thumbs = function () {
    setHTML("#level-thumbs", html`${views.length < 2 ? [] : views.map(function (view, n) {
      return html`<button type="button" class="tn-level-thumb" data-action="levels.view" data-n="${n}" aria-label="${view.film ? TN.t("Film") : TN.t("Picture {0}", [n + 1 - (views[0].film ? 1 : 0)])}"><img src="${view.small}" alt="">${view.film ? raw('<i class="fa-solid fa-play"></i>') : ""}</button>`;
    })}`);
    $$("#level-thumbs img").forEach(function (img) { img.onerror = function () { gone(img.getAttribute("src")); }; });
  };
  const price = function () {      // what is said below the pictures: it changes when a code was redeemed meanwhile
    const level = have.levels.find(function (one) { return one.id === shown; }), chooses = have.credits > 0;
    if (level.state !== "locked") { TN.modal.close("level-modal"); return; }
    if (level.shots !== pictures) { viewsOf(level); stage(at); $("#level-new").classList.toggle("hidden", !level.new); }      // the shop's list arrived while it was open
    $("#level-waits").classList.toggle("hidden", !level.waits); $("#level-take").classList.toggle("hidden", !chooses || level.waits);
    $("#level-buy").classList.toggle("hidden", chooses || level.waits); setHTML("#level-offers", offers(have));
  };
  const viewsOf = function (level) {
    const from = have.media; pictures = level.shots;
    views = [{ film: true, src: from + "clips/" + level.id + ".mp4", small: from + "clips/" + level.id + ".webp" }].concat(Array.from({ length: level.shots }, function (_none, n) { const src = from + "shots/" + level.id + "-" + (n + 1) + ".webp"; return { film: false, src: src, small: src }; }));
    thumbs();
  };
  const look = function (level) {
    const tile = tileOf(level); shown = level.id; move(null);
    $("#level-title").textContent = titleOf(level.id); $("#level-line").textContent = $(".tn-level-text", tile).textContent; $("#level-told").textContent = $(".tn-level-told", tile).textContent; $("#level-new").classList.toggle("hidden", !level.new);
    $("#level-stage").style.backgroundImage = $(".tn-level-picture", tile).style.backgroundImage;
    viewsOf(level); price(); TN.modal.open("level-modal");
    stage(level.shots && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0);
  };
  $("#level-shot").addEventListener("error", function () { gone(this.getAttribute("src")); });
  $("#level-film").addEventListener("error", function () { const view = views[at]; if (view && view.film) { view.film = false; view.src = view.small; thumbs(); stage(at); } });      // a window that cannot play it (Qt on Linux) shows a picture of it
  document.addEventListener("tn:dialog", function (event) { if (event.detail.id === "level-modal" && !event.detail.open) { const film = $("#level-film"); shown = ""; film.pause(); film.removeAttribute("src"); film.load(); $("#level-shot").removeAttribute("src"); } });
  document.addEventListener("keydown", function (event) { const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (shown && way && $("#confirm-modal").classList.contains("hidden")) { event.preventDefault(); stage(at + way); } });
  TN.on("levels.turn", function (arrow) { stage(at + Number(arrow.dataset.way)); });
  TN.on("levels.view", function (thumb) { stage(Number(thumb.dataset.n)); });
  TN.on("levels.take", function () { return choose(have.levels.find(function (one) { return one.id === shown; }), false); });
  TN.on("levels.code", function () { TN.modal.close("level-modal"); $("#home-code").scrollIntoView({ behavior: "smooth", block: "center" }); $("#home-code").focus({ preventScroll: true }); });

  function levels(told) {
    have = told;
    told.levels.forEach(tileOf); stars(earned);
    const open = told.levels.filter(function (level) { return level.state !== "locked"; }), all = told.levels.every(function (level) { return level.state === "free" || level.state === "yours"; }), busy = told.busy, chosen = known.home && known.home.deck;
    $("#home-levels-count").textContent = TN.t("{0} of {1}", [open.length, told.levels.length]);
    $("#home-levels-note").textContent = busy.level ? TN.t("Downloading {0} ({1} of {2})…", [titleOf(busy.level), busy.done + 1, busy.of]) : busy.error ? TN.t(busy.error)
      : told.late ? TN.t("Some of your levels need a newer version of this app. Update it, then they are downloaded.") : told.credits ? (told.credits === 1 ? TN.t("You may still choose one level: click on it.") : TN.t("You may still choose {0} levels: click on them.", [told.credits]))
      : told.member ? TN.t("Your membership runs until {0}.", [new Date(told.member * 1000).toLocaleDateString()]) : told.ended ? TN.t("Your membership ended on {0}.", [new Date(told.ended * 1000).toLocaleDateString()]) : "";
    $("#home-shop").classList.toggle("hidden", all);
    $("#home-levels-refresh").classList.toggle("hidden", !told.redeemed); $("#home-levels-release").classList.toggle("hidden", !told.redeemed);
    $("#home-app-soon").classList.toggle("hidden", !!told.standalone); $("#home-app-get").classList.toggle("hidden", !told.standalone); $("#home-app-get").dataset.url = told.standalone;
    setHTML($("#home-offers"), offers(told));
    if (shown) price();
    told.levels.forEach(function (level) {
      const tile = tileOf(level), option = $('#home-deck option[value="' + level.id + '"]'), playable = level.state !== "locked" && level.ready;
      const word = level.waits && level.state !== "free" ? ["fa-circle-up", TN.t("Needs an update")] : told.credits && (level.state === "locked" || (level.state === "member" && level.ready)) ? ["fa-hand-pointer", TN.t("Choose this one")] : level.state === "locked" ? ["fa-lock", TN.t("Locked")] : !level.ready ? ["fa-download", busy.level === level.id ? TN.t("Downloading…") : TN.t("Not downloaded yet")]
        : level.state === "free" ? ["fa-gift", TN.t("Free")] : level.state === "yours" ? ["fa-circle-check", TN.t("Yours")] : ["fa-heart", TN.t("Membership")];
      tile.dataset.state = level.state; $(".tn-level-new", tile).classList.toggle("hidden", !level.new);
      tile.setAttribute("aria-pressed", String(chosen === level.id));
      setHTML($(".tn-level-state", tile), html`<i class="fa-solid ${word[0]}"></i> ${word[1]}`);
      if (option) { option.hidden = option.disabled = !playable; }
    });
    if (known.home) $("#home-deck").value = known.home.deck;      // the form was filled before a new level was there to choose
  }
  TN.on("levels.redeem", async function () {
    const field = $("#home-code"), told = await post("/api/home/levels/redeem", { code: field.value });
    field.value = "";
    levels(told);
    if (told.got.but) TN.toast(told.got.but, "info");
    else TN.toast(told.got.credits ? "Thank you! Now choose your levels: click on the ones you want." : "Thank you! Your levels are being downloaded.", "success");
  });
  /** One of the levels a code still has free is chosen for good. Asked first, because it cannot be exchanged. */
  const choose = async function (level, member) {
    const name = titleOf(level.id), yes = await TN.confirm(Object.assign({ title: TN.t("Choose {0}?", [name]), confirmText: "Choose this one", danger: false }, member
      ? { message: "It is open as long as your membership runs. Once chosen, it stays yours after that too. It cannot be exchanged for another one.", cancelText: "Only play it" }
      : { message: "This level is yours for good then. It cannot be exchanged for another one." }));
    if (!yes) return false;
    levels(await post("/api/home/levels/choose", { level: level.id }));
    TN.toast(TN.t("{0} is yours now.", [name]), "success");
    return true;
  };
  TN.on("levels.pick", async function (tile) {
    const level = have.levels.find(function (one) { return one.id === tile.dataset.place; }), name = titleOf(level.id);
    if (level.state === "locked") { look(level); return; }
    if (level.waits) { TN.toast("This level needs a newer version of this app. Update it first.", "info"); return; }
    const member = level.state === "member" && have.credits > 0;        // open anyway while the membership runs: it can be chosen, or only be played
    if (member && await choose(level, true)) return;
    if (!level.ready) { levels(await post("/api/home/levels/refresh")); }
    else { apply("home", await post("/api/home/config", { deck: known.home.deck === level.id && !member ? "tour" : level.id })); fill("home"); levels(have); TN.toast(known.home.deck === "tour" ? "A tour again: another place every round." : TN.t("From the next round on you play in: {0}.", [name]), "info"); }
  });
  TN.on("levels.lost", async function () {
    const address = await TN.prompt({ title: "Code lost?", message: "Enter the e-mail address you used on Ko-fi. New codes for everything it bought are sent there, and the old ones stop working. Computers that have your levels keep them.", label: "E-mail address", confirmText: "Send new codes" });
    if (!address) return;
    await post("/api/home/levels/lost", { email: address });
    TN.toast("If something was bought with this address, new codes are on their way.", "success");
  });
  TN.on("levels.refresh", async function () { levels(await post("/api/home/levels/refresh")); });
  TN.on("levels.release", async function () {
    if (!(await TN.confirm({ title: "Remove this computer?", message: "The levels you bought are removed from this computer, and its place on your codes is free for another one. You can redeem the codes here again at any time.", confirmText: "Remove" }))) return;
    levels(await post("/api/home/levels/release"));
  });

  TN.tab("worlds", {
    init() {
      try { current = WORLDS.includes(localStorage.getItem("tiknova_world")) ? localStorage.getItem("tiknova_world") : current; } catch (error) { /* private mode */ }
      WORLDS.forEach(function (id) { TN.socket.on(id + "_updated", function (data) { if (known[id]) apply(id, { state: data.state, records: data.records }); }); });
      TN.socket.on("home_levels_updated", function (told) { if (have) levels(told); });
    },
    show() { return Promise.all([pick(current), TN.controller.show()]); },
    hide() { TN.controller.hide(); },
  });
  TN.on("worlds.pick", function (button) { return pick(button.dataset.game); });
  TN.on("worlds.config", async function (input) {
    const id = worldOf(input);
    if (!known[id]) return;
    try { apply(id, await post("/api/" + id + "/config", TN.form.read($("[data-world-form]", panel(id))))); }
    finally { fill(id); if (have) levels(have); }                // shows what was stored: a refused gift goes back to the old one
  });
  TN.on("worlds.volume", function (input) { TN.levels(panel(worldOf(input))); });
  TN.on("worlds.toggle", async function (input) {
    const id = worldOf(input), result = await post("/api/" + id + "/config", { enabled: input.checked });
    apply(id, result);
    if (result.stopped && result.stopped.length) TN.toast(TN.t("{0} was switched off: one game runs at a time.", [result.stopped.join(", ")]), "info");
  });
  TN.on("worlds.play", async function (button) {                // the game in a window of its own, as big as the streamer likes
    const id = worldOf(button);
    if (!known[id].enabled) apply(id, await post("/api/" + id + "/config", { enabled: true }));
    const result = await post("/api/play/open", { game: id, shape: button.dataset.shape });
    TN.toast(result.window === "app" ? "The game is open in a window of its own. Press F in it for fullscreen." : "The game is open in your browser. Press F in it for fullscreen.", "success");
  });
  TN.on("worlds.do", async function (button) {
    const id = worldOf(button), action = button.dataset.do;
    if (ASK[action] && !(await TN.confirm(ASK[action]))) return;
    apply(id, await post("/api/" + id + "/" + action));
  });
  TN.on("worlds.effect", async function (button) {              // one of the game's effects, as if a made-up viewer had sent its gift
    const id = worldOf(button), viewer = VIEWERS[turn++ % VIEWERS.length];
    apply(id, await post("/api/" + id + "/try", { effect: button.dataset.effect, username: viewer[0], nickname: viewer[1] }));
  });
  TN.on("worlds.sim", async function (button) {
    const viewer = VIEWERS[turn++ % VIEWERS.length], who = { username: viewer[0], nickname: viewer[1] }, choices = votes[worldOf(button)];
    const said = choices ? String(1 + Math.floor(Math.random() * choices)) : "hello";      // while the chat votes, made-up viewers vote too
    await post("/api/simulate", Object.assign(button.dataset.kind === "like" ? { type: "like", count: 25 } : { type: "chat", message: said }, who));
  });
  TN.on("worlds.copy", function (button) { return TN.copy($("[data-world-url]", panel(worldOf(button))).value); });
})();
