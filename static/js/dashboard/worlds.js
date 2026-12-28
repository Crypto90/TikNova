/* 3D Games tab: the full 3D games the streamer plays (tiknova/hosted.py). Every game answers /api/<game>,
   /api/<game>/config and /api/<game>/<action> and is started in a window of its own through /api/play/open, so
   the tab handles all of them the same way; a game only adds its panel in the page (the `world` macro).
   At the top stands what runs now and what comes next. Below are the levels: a click on one opens a window with its
   pictures, and there it is played now, played next or bought. The tour is a tile among them. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, linkUrl, avatar } = TN;
  const WORLDS = ["shine", "home"];                                // a new 3D game is added here and gets a panel in worlds.html
  const PULSE = { shine: function (full) { return TN.t("The pulse is {0}.", full); }, home: function (full) { return TN.t("Deep breath: {0}.", full); } };      // what likes charge up
  const VIEWERS = [["luna", "Luna"], ["max", "Max"], ["mia", "Mia"], ["yuki", "Yuki"], ["sunny", "Sunny"], ["jonas", "Jonas"], ["amira", "Amira"], ["pixel_pete", "Pixel Pete"]];
  const ASK = {
    reset: { title: "Start a new season?", message: "The game goes back to round one and forgets its fastest rounds and its stars. Coins that viewers earned stay with them.", confirmText: "New season" },
    new: { title: "Go on to the next level now?", message: "The round that is running does not count.", confirmText: "Go on", danger: false },
    again: { title: "Start over?", message: "Everything is dirty again and the round that is running does not count.", confirmText: "Start over", danger: false },
  };
  const known = {}, now = {}, shapes = {}, times = {};          // per game: its settings as stored, how it stands, the shape chosen for its window, and its fastest rounds
  let current = WORLDS[0], turn = 0;
  const panel = function (id) { return $('[data-world="' + id + '"]'); };
  const worldOf = function (element) { return element.closest("[data-world]").dataset.world; };
  const byPlace = {};                                              // per game: its tiles by their place, or the whole page would be looked through for each of very many levels
  const tileAt = function (id, place) { return (byPlace[id] = byPlace[id] || new Map($$("[data-place]", panel(id)).map(function (tile) { return [tile.dataset.place, tile]; }))).get(place); };
  const titleOf = function (id, place) { const tile = tileAt(id, place); return tile ? $(".tn-level-name", tile).textContent : ""; };
  const pictureOf = function (id, place) { const tile = tileAt(id, place); return !tile ? "" : tile.dataset.face ? 'url("' + tile.dataset.face + '")' : $(".tn-level-picture", tile).style.backgroundImage; };

  function apply(id, result) {
    const box = panel(id), state = result.state, badge = $("[data-world-state]", box);
    const mood = state.phase === "won" ? ["won", TN.t("round won")] : !state.enabled ? ["off", TN.t("paused")] : state.open ? ["live", TN.t("playing")] : ["idle", TN.t("not open")];
    now[id] = state;
    if (result.records) stars(id, result.records);
    if (result.config) { known[id] = result.config; TN.giftCard.fill(id, result.config, function (answer) { apply(id, answer); }); }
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
    standing(id);
    $("[data-world-note]", box).textContent = !state.enabled ? TN.t("The game is switched off. Switch it on, then open it with a Play button.")
      : !state.open ? TN.t("The game is not open. Open it with a Play button; gifts only count while it is open.")
      : TN.t("{0} viewers have helped in this round.", [fmt.num(state.helpers)]) + " " + PULSE[id]([state.ready ? TN.t("charged") : Math.round(state.meter * 100) + "%"]);
    const worst = state.worst[0];
    setHTML($("[data-world-helpers]", box), html`${state.top.map(function (person, index) {
      return html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg ${index ? "" : "bg-amber-500/10"}"><span class="w-5 text-gray-400 font-bold">${index + 1}</span>${avatar(person.avatar_url, person.nickname, 24)}
        <span class="font-bold text-white truncate flex-1">${person.nickname}</span><span class="text-amber-300 font-bold tabular-nums">${TN.t("{0} cleaned", [fmt.num(person.cleaned)])}</span></div>`; })}${worst ? html`<div class="flex items-center gap-3 px-2 py-1 rounded-lg"><span class="w-5"></span>${avatar(worst.avatar_url, worst.nickname, 24)}
        <span class="font-bold text-white truncate flex-1">${worst.nickname}</span><span class="text-rose-300 font-bold tabular-nums">${TN.t("{0} made dirty", [fmt.num(worst.dirtied)])}</span></div>` : ""}`);
  }
  /** The level that opens with the button: the one of the round. If that one is closed here now (a membership has ended), it is the one
      the server takes instead; "" is one by chance (take_seat in tiknova/hosted.py). */
  const opens = function (id) {
    const state = now[id], tile = tileAt(id, state.deck);
    if (state.stay && !state.open && !state.begun) return state.stay;      // nobody has played yet: the place the streamer stays in counts at once
    return state.open || !tile || tile.dataset.state !== "locked" ? state.deck : state.stay || state.next;
  };
  /** What runs now and what comes next: the two cards at the top, and the marks on the tiles. */
  function standing(id) {
    const box = panel(id), state = now[id], won = state.phase === "won", playing = state.open && state.enabled, stays = state.after === "same", here = opens(id), begun = state.begun && here === state.deck, clean = state.total ? Math.max(0, state.total - state.dirt) * 100 / state.total : 0, best = (times[id] || {})[here] || {}, fastest = best[state.size];
    $("[data-now-word]", box).textContent = won ? TN.t("Done") : playing ? TN.t("Playing now") : begun ? TN.t("Started") : TN.t("Ready");
    $("[data-now-name]", box).textContent = here ? titleOf(id, here) : TN.t("A random level"); $("[data-now-picture]", box).style.backgroundImage = here ? pictureOf(id, here) : "";
    $("[data-world-bar]", box).style.width = (won ? 100 : begun ? clean : 0).toFixed(1) + "%";
    $("[data-now-note]", box).textContent = won ? TN.t(state.open ? "Everything is clean. The next round begins in a moment." : "Everything is clean") : begun ? TN.t("{0}% clean · {1}", [Math.floor(clean), fmt.duration(state.elapsed)]) : !here ? TN.t("One that has not had its turn on this tour.") : fastest ? TN.t("Your fastest round here: {0}", [fmt.duration(fastest)]) : TN.t("You have not cleaned this level in this size yet.");
    $("[data-now-play]", box).textContent = playing ? TN.t("To the game") : begun && !won ? TN.t("Play on") : TN.t("Start playing");
    $("[data-now-again]", box).classList.toggle("hidden", won || !begun);
    const shape = shapeOf(id); $$("[data-shape]", box).forEach(function (button) { button.setAttribute("aria-pressed", String(button.dataset.shape === shape)); });

    const asks = state.after === "vote", next = state.next || state.stay, icon = $("[data-next-icon]", box);
    $("[data-next-picture]", box).style.backgroundImage = next ? pictureOf(id, next) : "";
    icon.className = "fa-solid " + (asks ? "fa-comments" : "fa-shuffle") + (next ? " hidden" : "");
    $("[data-next-name]", box).textContent = next ? titleOf(id, next) : asks ? TN.t("The chat votes") : TN.t("A random level");
    $("[data-next-note]", box).textContent = state.next || (stays && next !== here) ? TN.t("As soon as this round is won.") : stays ? TN.t("The same level again, until you choose another one.")
      : asks ? TN.t("When the round is won, your viewers choose from up to three levels. If nobody votes, chance decides.") : TN.t("One that has not had its turn on this tour.");
    $("[data-next-clear]", box).classList.toggle("hidden", !state.next);
    $$("[data-after]", box).forEach(function (button) { button.setAttribute("aria-pressed", String((button.dataset.after === "same") === stays)); if (button.dataset.after === "same") button.disabled = !here; });
    const vote = $("[name='vote']", box); vote.disabled = stays; vote.closest("label").classList.toggle("opacity-50", stays); if (known[id]) vote.checked = !!known[id].vote;

    $$("[data-place]", box).forEach(function (tile) {
      const place = tile.dataset.place, tour = place === "tour", mark = $(".tn-level-mark", tile), is = tour ? (stays ? "" : state.next ? "later" : "next") : place === here ? "now" : place === state.next ? "next" : "";
      if (tour) tile.setAttribute("aria-pressed", String(!stays));
      tile.dataset.mark = is; mark.classList.toggle("hidden", !is);
      mark.textContent = is === "now" ? $("[data-now-word]", box).textContent : is === "next" ? TN.t("Next") : is ? TN.t("After that") : "";
    });
    if (shown && shown.id === id) details();
  }
  /** The three stars on the tile of a level, one for each size, and its fastest rounds when the mouse rests on them. */
  const SIZES = ["small", "medium", "large"];
  function stars(id, records) {
    times[id] = records;
    $$("[data-place]", panel(id)).forEach(function (tile) {
      const best = records[tile.dataset.place] || {}, row = $(".tn-level-stars", tile); if (!row) return;      // the tour has none
      const took = SIZES.map(function (size) { return best[size] ? fmt.duration(best[size]) : "–"; }), any = Object.keys(best).length > 0;
      row.classList.toggle("hidden", !any); if (!any || row.dataset.took === took.join()) return;      // most have none, or the same as before
      row.dataset.took = took.join();
      row.title = TN.t("Fastest rounds: small {0}, medium {1}, large {2}", took);
      setHTML(row, html`${SIZES.map(function (size) { return html`<i class="fa-${best[size] ? "solid" : "regular"} fa-star"></i>`; })}<span class="sr-only">${row.title}</span>`);
    });
    sift(id);
  }
  /** Which tiles are shown: all of them, or those of one kind, and of these the ones with the word that is searched for. */
  function sift(id) {
    const box = panel(id), tiles = $$(".tn-level", box).filter(function (tile) { return tile.dataset.place !== "tour"; }), best = times[id] || {}, word = $("[data-levels-search]", box).value.trim().toLowerCase();
    const is = { all: function () { return true; }, mine: function (tile) { return tile.dataset.state !== "locked"; }, new: function (tile) { return !$(".tn-level-new", tile).classList.contains("hidden"); }, starless: function (tile) { return is.mine(tile) && !Object.keys(best[tile.dataset.place] || {}).length; } };
    const some = { all: true, mine: !tiles.every(is.mine), new: tiles.some(is.new), starless: Object.keys(best).length > 0 };
    $("[data-filter]", box).parentElement.classList.toggle("hidden", !(some.mine || some.new || some.starless));      // nothing to choose from
    let chip = $("[data-filter][aria-pressed='true']", box).dataset.filter; if (!some[chip]) chip = "all";      // the last new one is not new any more
    $$("[data-filter]", box).forEach(function (button) { button.classList.toggle("hidden", !some[button.dataset.filter]); button.setAttribute("aria-pressed", String(button.dataset.filter === chip)); });
    let many = 0;
    tiles.forEach(function (tile) { const fits = is[chip](tile) && (!word || ($(".tn-level-name", tile).textContent + " " + $(".tn-level-text", tile).textContent).toLowerCase().includes(word)); tile.classList.toggle("hidden", !fits); if (fits) many += 1; });
    tileAt(id, "tour").classList.toggle("hidden", chip !== "all" || !!word); $("[data-levels-none]", box).classList.toggle("hidden", many > 0);
    const open = tiles.filter(is.mine).length; $("[data-levels-count]", box).textContent = open < tiles.length ? TN.t("{0} of {1}", [open, tiles.length]) : fmt.num(tiles.length);
  }
  /** The window as the streamer wants it: the shape they have just chosen, or else as it was the last time. */
  const shapeOf = function (id) { return shapes[id] || ($('[data-shape="last"]', panel(id)).classList.contains("hidden") ? "landscape" : "last"); };
  async function show(id) {
    if (!known[id].enabled) apply(id, await post("/api/" + id + "/config", { enabled: true }));
    const result = await post("/api/play/open", { game: id, shape: now[id].open && !shapes[id] ? "front" : shapeOf(id) });      // a window that is open only comes to the front
    delete shapes[id]; standing(id);
    if (result.window === "elsewhere") TN.toast("The game is open already, in your browser or in OBS.", "info");
    else if (!now[id].open) TN.toast(result.window === "app" ? "The game is open in a window of its own. Press F in it for fullscreen." : "The game is open in your browser. Press F in it for fullscreen.", "success");
  }
  /** Play here, now: a round that is running somewhere else is over. */
  async function start(id, place) {
    if (!known[id].enabled) apply(id, await post("/api/" + id + "/config", { enabled: true }));
    apply(id, await post("/api/" + id + "/play", { deck: place }));
    TN.modal.close("level-modal");
    return show(id);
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
    $("[data-world-url]", panel(id)).value = linkUrl("/overlay/" + id);
    apply(id, await api("/api/" + id));
    fill(id);
    $("[data-levels-search]", panel(id)).classList.toggle("hidden", $$(".tn-level", panel(id)).length < 16);
    if (id === "home") { levels(await api("/api/home/levels")); post("/api/home/levels/look"); }      // the shop is asked what there is, once an hour at most; a change comes as "home_levels_updated"
  }

  // ── The levels of VacuumAdventure: which are open, and the shop for the others (tiknova/levels.py) ──
  let have = null;
  /** The picture of a level that is newer than this app. Its address is kept at the tile (data-face), and the tile shows it once it comes near the view:
      of very many levels most lie far below, and those that are not on this computer have their picture on the website. It is loaded first and worn then,
      because nobody says of a background that it did not come: such a tile waits (missed) and asks again at the next news of the levels. */
  const missed = new Set();
  const shows = function (tile) {
    const address = tile.dataset.face, image = new Image(); if (!address) return;
    image.onload = function () { if (tile.dataset.face === address) $(".tn-level-picture", tile).style.backgroundImage = pictureOf("home", tile.dataset.place); };
    image.onerror = function () { if (tile.dataset.face === address) missed.add(tile); };
    image.src = address;
  };
  let near = null;
  const faced = function (tile, address) {
    const again = missed.delete(tile); if (tile.dataset.face === address && !again) return;
    tile.dataset.face = address;
    if ($(".tn-level-picture", tile).style.backgroundImage || !window.IntersectionObserver) { shows(tile); return; }      // it has been seen, and its picture lies somewhere else now: the level is here
    near = near || new IntersectionObserver(function (all) { all.forEach(function (one) { if (one.isIntersecting) { near.unobserve(one.target); shows(one.target); } }); }, { root: $("#main-content"), rootMargin: "600px" });
    near.observe(tile);
  };
  /** The tile of a level. One that is newer than this app has none in the page: it brings its name, its line, its description and its picture. The words come in the
      language of the app, so nothing translates them here, and a line or a description may still be missing. */
  const TEXTS = { name: ".tn-level-name", line: ".tn-level-text", told: ".tn-level-told" };
  const put = function (node, text) { if (node.textContent !== text) node.textContent = text; };
  const write = function (tile, words) { Object.keys(TEXTS).forEach(function (key) { put($(TEXTS[key], tile), words[key] || ""); }); };
  const tileOf = function (level) {
    let tile = tileAt("home", level.id);
    if (!tile) {
      tile = tileAt("home", "living").cloneNode(true); tile.dataset.place = level.id; tile.dataset.mark = ""; $(".tn-level-picture", tile).style.backgroundImage = "";
      $$("video", tile).forEach(function (film) { film.remove(); }); Object.values(TEXTS).forEach(function (text) { $(text, tile).dataset.notranslate = ""; }); write(tile, { name: level.id });
      byPlace.home.set(level.id, tile); $("#home-gallery").append(tile);
    }
    if (level.name) { write(tile, level); faced(tile, level.picture || ""); }
    return tile;
  };
  const card = function (words, price, url, more) {
    return html`<div class="tn-stat text-left space-y-2 flex flex-col"><div class="flex flex-wrap items-center justify-between gap-x-2"><span class="font-bold text-white whitespace-nowrap"><i class="fa-solid ${words[0]} text-amber-300"></i> ${words[1]}</span><span class="font-extrabold text-amber-300 whitespace-nowrap">${price}</span></div>
      <p class="tn-hint flex-1">${words[2]}${more ? html`<b class="text-amber-300">${more}</b>` : ""}</p>
      <button type="button" class="tn-btn-primary tn-btn-sm w-full justify-center" data-action="app.open" data-url="${url}"><i class="fa-solid fa-mug-hot"></i> ${TN.t("Get it on Ko-fi")}</button></div>`;
  };
  /** What there is to buy, and for how much: the shop says it (tiknova/levels.py). */
  const launch = function (offer) {                                // a launch price says how long it is there, and what comes after it
    return offer.until ? " " + TN.t("Launch price until {0}, then {1}.", [new Date(offer.until + "T12:00").toLocaleDateString(TN.lang, { day: "numeric", month: "long", year: "numeric" }), offer.then.replace(" ", "\u00a0")]) : "";
  };
  const offers = function (told) {
    return html`${told.offers.map(function (offer) {
      return card(offer.levels === 0 ? ["fa-crown", TN.t("All levels"), TN.t("Every level there is and every one that is still to come.")] : offer.levels === 1 ? ["fa-map-pin", TN.t("One level"), TN.t("You choose which one after buying.")]
        : ["fa-layer-group", offer.levels === 5 ? TN.t("Five levels") : TN.t("{0} levels", [offer.levels]), TN.t("You choose them one by one, whenever you like.")], offer.price, offer.url, launch(offer));
    })}${card(["fa-heart", TN.t("Membership"), TN.t("All levels while it runs, and everything that is sold in ControlTogether and CryptoPad.")], TN.t("{0} a month", [told.price]), told.membership)}`;
  };

  // Like on the website: the tile under the mouse, or the one the keyboard has come to, plays the film of its level. One at a time, and after a moment: a mouse that only passes loads nothing.
  let moving = null, soon = 0, runs = null;                       // runs: the film of the tile one is on. One that only gets going after its tile was left stays hidden
  const move = function (tile) {
    if (moving === tile) return;
    clearTimeout(soon); runs = null;
    $$("#home-gallery video").forEach(function (film) { film.classList.remove("on"); setTimeout(function () { film.removeAttribute("src"); film.load(); film.remove(); }, 320); });
    moving = tile; if (!tile || !have || tile.dataset.place === "tour" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    soon = setTimeout(function () {
      const film = document.createElement("video"); film.className = "tn-level-film"; film.muted = film.loop = film.playsInline = true; film.setAttribute("aria-hidden", "true"); film.src = have.media + "clips/" + tile.dataset.place + ".mp4";
      runs = film; film.addEventListener("playing", function () { if (runs === film) film.classList.add("on"); }); $(".tn-level-picture", tile).append(film); film.play().catch(function () { /* the picture stays */ });
    }, 160);
  };
  $("#home-gallery").addEventListener("pointerover", function (event) { if (event.pointerType !== "touch") move(event.target.closest(".tn-level")); });
  $("#home-gallery").addEventListener("pointerleave", function () { move(null); });
  $("#home-gallery").addEventListener("focusin", function (event) { if (event.target.matches(":focus-visible")) move(event.target.closest(".tn-level")); });
  $("#home-gallery").addEventListener("focusout", function () { move(null); });

  // The window of a level: its film and large pictures, from the game's website, and what can be done with it. Without a connection, and for Station Shine, the picture of its tile stands there.
  let shown = null, views = [], at = 0, pictures = 0;            // shown: { id, place }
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
  const levelOf = function (id, place) { return (id === "home" && have && have.levels.find(function (one) { return one.id === place; })) || { id: place, state: "free", ready: true, shots: 0, own: true }; };      // the decks of Station Shine are all there and all free
  /** What the level that is shown is called, and what can be done with it. Everything in it can change while it is open: a round ends, a code is redeemed, a download
      arrives, and the words of a new level come a moment after the level. */
  const details = function () {
    const tile = tileAt(shown.id, shown.place), picture = pictureOf(shown.id, shown.place), back = $("#level-stage");
    put($("#level-title"), titleOf(shown.id, shown.place)); put($("#level-line"), $(".tn-level-text", tile).textContent); put($("#level-told"), $(".tn-level-told", tile).textContent);
    if (back.style.backgroundImage !== picture) back.style.backgroundImage = picture;
    const id = shown.id, level = levelOf(id, shown.place), state = now[id], locked = level.state === "locked", open = !locked && level.ready && !level.waits, begun = state.begun && state.phase === "play" && opens(id) === state.deck, here = state.deck === level.id, best = (times[id] || {})[level.id] || {};
    const chooses = !level.own && have.credits > 0 && (locked || level.state === "member"), next = state.next === level.id, busy = !level.own && have.busy.level === level.id;
    if (!level.own && level.shots !== pictures) { viewsOf(level); stage(at); }      // the shop's list arrived while it was open
    const show_ = function (what, yes) { $(what).classList.toggle("hidden", !yes); };
    show_("#level-new", level.new); show_("#level-play", open); show_("#level-over", here && begun); show_("#level-next-button", next || begun || !here);
    $("#level-now").textContent = here && begun ? TN.t("Play on") : TN.t("Play here now");
    $("#level-next").textContent = next ? TN.t("Do not play it next") : here ? TN.t("Once more after this round") : TN.t("Play it next");
    $("#level-play-note").textContent = begun && !here ? TN.t("Running now: {0}. If you play here now, that round is over and does not count.", [titleOf(id, state.deck)]) : "";
    setHTML("#level-times", html`<div class="tn-stat-label">${TN.t("Your fastest rounds")}</div>${[["small", TN.t("Small")], ["medium", TN.t("Medium")], ["large", TN.t("Large")]].map(function (size) {
      return html`<div class="flex items-center gap-2 text-sm"><i class="fa-${best[size[0]] ? "solid" : "regular"} fa-star text-amber-300"></i><span class="flex-1 text-gray-300">${size[1]}</span><b class="tabular-nums text-white">${best[size[0]] ? fmt.duration(best[size[0]]) : "–"}</b></div>`; })}`);
    show_("#level-load", !locked && !level.ready && !level.waits); $("#level-load button").classList.toggle("hidden", busy); $("#level-load p").textContent = busy ? TN.t("Downloading…") : TN.t("This level is yours, but its files are not on this computer yet.") + (!level.own && have.busy.error ? " " + TN.t(have.busy.error) : "");
    show_("#level-waits", level.waits && level.state !== "free"); show_("#level-take", chooses && !level.waits); show_("#level-buy", locked && !chooses && !level.waits);
  };
  const viewsOf = function (level) {
    const from = have.media; pictures = level.shots;
    views = [{ film: true, src: from + "clips/" + level.id + ".mp4", small: from + "clips/" + level.id + ".webp" }].concat(Array.from({ length: level.shots }, function (_none, n) { const src = from + "shots/" + level.id + "-" + (n + 1) + ".webp"; return { film: false, src: src, small: src }; }));
    thumbs();
  };
  const look = function (id, place) {
    const level = levelOf(id, place); shown = { id: id, place: place }; move(null);
    if (level.own) { views = []; pictures = 0; thumbs(); } else viewsOf(level);
    details(); TN.modal.open("level-modal");
    stage(level.shots && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0);
  };
  $("#level-shot").addEventListener("error", function () { gone(this.getAttribute("src")); });
  $("#level-film").addEventListener("error", function () { const view = views[at]; if (view && view.film) { view.film = false; view.src = view.small; thumbs(); stage(at); } });      // a window that cannot play it (Qt on Linux) shows a picture of it
  document.addEventListener("tn:dialog", function (event) { if (event.detail.id === "level-modal" && !event.detail.open) { const film = $("#level-film"); shown = null; film.pause(); film.removeAttribute("src"); film.load(); $("#level-shot").removeAttribute("src"); } });
  document.addEventListener("keydown", function (event) { const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (shown && way && $("#confirm-modal").classList.contains("hidden")) { event.preventDefault(); stage(at + way); } });
  TN.on("levels.turn", function (arrow) { stage(at + Number(arrow.dataset.way)); });
  TN.on("levels.view", function (thumb) { stage(Number(thumb.dataset.n)); });
  TN.on("levels.take", function () { return choose(levelOf(shown.id, shown.place)); });
  TN.on("levels.now", function (_button, event) { if (event.detail > 1) return; const state = now[shown.id]; if (state.begun && state.phase === "play" && state.deck === shown.place) { const id = shown.id; TN.modal.close("level-modal"); return show(id); } return start(shown.id, shown.place); });
  TN.on("levels.over", async function () { const { id, place } = shown; if (await TN.confirm(ASK.again)) return start(id, place); });
  TN.on("levels.next", async function () {
    const id = shown.id, place = shown.place, back = now[id].next === place;
    apply(id, await post("/api/" + id + "/then", { deck: back ? "" : place }));
    TN.modal.close("level-modal");
    if (!back) TN.toast(TN.t("Next: {0}", [titleOf(id, place)]), "success");
  });
  TN.on("levels.load", async function () { levels(await post("/api/home/levels/refresh", { level: shown.place })); });      // this one first
  TN.on("levels.code", function () { TN.modal.close("level-modal"); $("#home-code").scrollIntoView({ behavior: "smooth", block: "center" }); $("#home-code").focus({ preventScroll: true }); });

  function levels(told) {
    const closed = function (list) { return list.levels.filter(function (level) { return level.state === "locked"; }).length; }, fewer = have && closed(told) > closed(have);
    have = told;
    told.levels.forEach(tileOf); stars("home", times.home || {});
    const all = told.levels.every(function (level) { return level.state === "free" || level.state === "yours"; }), busy = told.busy;
    const note = $("[data-levels-note]", panel("home"));
    note.textContent = busy.level ? TN.t("Downloading {0} ({1} of {2})…", [titleOf("home", busy.level), busy.done + 1, busy.of]) : busy.error ? TN.t(busy.error)
      : told.late ? TN.t("Some of your levels need a newer version of this app. Update it, then they are downloaded.") : told.credits ? (told.credits === 1 ? TN.t("You may still choose one level: click on it.") : TN.t("You may still choose {0} levels: click on them.", [told.credits]))
      : told.member ? TN.t("Your membership runs until {0}.", [new Date(told.member * 1000).toLocaleDateString()]) : told.ended ? TN.t("Your membership ended on {0}.", [new Date(told.ended * 1000).toLocaleDateString()]) : "";
    note.classList.toggle("hidden", !note.textContent);
    $("#home-shop").classList.toggle("hidden", all);
    $("#home-levels-refresh").classList.toggle("hidden", !told.redeemed); $("#home-levels-release").classList.toggle("hidden", !told.redeemed);
    $("#home-app-soon").classList.toggle("hidden", !!told.standalone); $("#home-app-get").classList.toggle("hidden", !told.standalone); $("#home-app-get").dataset.url = told.standalone;
    setHTML($("#home-offers"), offers(told)); setHTML("#level-offers", offers(told));
    told.levels.forEach(function (level) {
      const tile = tileAt("home", level.id), word = level.waits && level.state !== "free" ? ["fa-circle-up", TN.t("Needs an update")] : told.credits && (level.state === "locked" || (level.state === "member" && level.ready)) ? ["fa-hand-pointer", TN.t("Choose this one")] : level.state === "locked" ? ["fa-lock", TN.t("Locked")] : !level.ready ? ["fa-download", busy.level === level.id ? TN.t("Downloading…") : TN.t("Not downloaded yet")]
        : level.state === "free" ? ["fa-gift", TN.t("Free")] : level.state === "yours" ? ["fa-circle-check", TN.t("Yours")] : ["fa-heart", TN.t("Membership")];
      tile.dataset.state = level.state; $(".tn-level-new", tile).classList.toggle("hidden", !level.new);
      const badge = $(".tn-level-state", tile); badge.classList.toggle("hidden", all && level.ready); setHTML(badge, html`<i class="fa-solid ${word[0]}"></i> ${word[1]}`);      // who has them all need not read on every tile that it is theirs
    });
    sift("home"); if (now.home) standing("home");                 // a level that is new here may be the one that runs, or the one that is looked at
    if (fewer) api("/api/home").then(function (told) { apply("home", told); }).catch(function () { /* the next report says it too */ });      // what was set for later may be closed now
  }
  TN.on("levels.redeem", async function () {
    const field = $("#home-code"), told = await post("/api/home/levels/redeem", { code: field.value });
    field.value = "";
    levels(told);
    if (told.got.but) TN.toast(told.got.but, "info");
    else TN.toast(told.got.credits ? "Thank you! Now choose your levels: click on the ones you want." : "Thank you! Your levels are being downloaded.", "success");
  });
  /** One of the levels a code still has free is chosen for good. Asked first, because it cannot be exchanged. */
  const choose = async function (level) {
    const name = titleOf("home", level.id);
    if (!(await TN.confirm({ title: TN.t("Choose {0}?", [name]), confirmText: "Choose this one", danger: false, message: level.state === "member" ? "It is open as long as your membership runs. Once chosen, it stays yours after that too. It cannot be exchanged for another one." : "This level is yours for good then. It cannot be exchanged for another one." }))) return;
    levels(await post("/api/home/levels/choose", { level: level.id }));
    TN.toast(TN.t("{0} is yours now.", [name]), "success");
  };
  TN.on("levels.pick", function (tile) { look(worldOf(tile), tile.dataset.place); });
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
      WORLDS.forEach(function (id) { TN.socket.on(id + "_updated", function (data) {
        if (!known[id]) return;
        const old = known[id], fields = Object.keys(TN.form.read($("[data-world-form]", panel(id))));
        apply(id, { state: data.state, records: data.records, config: data.config });
        if (data.config && fields.some(function (name) { return data.config[name] !== old[name]; })) fill(id);      // it was set in another window; for other gifts alone nobody's typing is disturbed
      }); });
      TN.socket.on("home_levels_updated", function (told) { if (have) levels(told); });
      document.addEventListener("tn:windows", function () { WORLDS.forEach(function (id) { if (now[id]) standing(id); }); });      // a game was closed: from now on "as last time" is what opens
    },
    show() { return Promise.all([pick(current).then(TN.pictures.draw), TN.controller.show(), TN.pictures.show()]); },
    hide() { TN.controller.hide(); },
  });
  TN.on("worlds.pick", function (button) { return pick(button.dataset.game); });
  TN.on("worlds.config", async function (input) {
    const id = worldOf(input);
    if (!known[id]) return;
    try { apply(id, await post("/api/" + id + "/config", TN.form.read($("[data-world-form]", panel(id))))); }
    finally { fill(id); }                                        // shows what was stored
  });
  TN.on("worlds.volume", function (input) { TN.levels(panel(worldOf(input))); });
  TN.on("worlds.toggle", async function (input) {
    const id = worldOf(input), result = await post("/api/" + id + "/config", { enabled: input.checked });
    apply(id, result);
    if (result.stopped && result.stopped.length) TN.toast(TN.t("{0} was switched off: one game runs at a time.", [result.stopped.join(", ")]), "info");
  });
  TN.on("worlds.play", function (button) { return show(worldOf(button)); });
  TN.on("worlds.shape", function (button) { const id = worldOf(button); shapes[id] = button.dataset.shape; standing(id); });
  TN.on("worlds.again", async function (button) { const id = worldOf(button); if (await TN.confirm(ASK.again)) return start(id, now[id].deck); });
  TN.on("worlds.then", async function (button) { const id = worldOf(button); apply(id, await post("/api/" + id + "/then", { deck: button.dataset.deck })); });
  TN.on("worlds.tour", async function (tile) {
    const id = worldOf(tile); apply(id, await post("/api/" + id + "/then", { deck: "tour" }));
    TN.toast(now[id].after === "vote" ? "The random tour is on. After every round the chat votes, and if nobody does, chance decides." : "The random tour is on: another level after every round.", "success");
  });
  TN.on("worlds.after", async function (button) { const id = worldOf(button); apply(id, await post("/api/" + id + "/config", { deck: button.dataset.after === "same" ? opens(id) : "tour" })); });
  TN.on("worlds.vote", async function (input) { const id = worldOf(input); apply(id, await post("/api/" + id + "/config", { vote: input.checked })); });
  TN.on("worlds.filter", function (chip) { $$("[data-filter]", chip.parentElement).forEach(function (one) { one.setAttribute("aria-pressed", String(one === chip)); }); sift(worldOf(chip)); });
  TN.on("worlds.search", function (input) { sift(worldOf(input)); });
  TN.on("worlds.do", async function (button) {
    const id = worldOf(button), action = button.dataset.do;
    if (ASK[action] && (action !== "new" || (now[id].begun && now[id].phase === "play")) && !(await TN.confirm(ASK[action]))) return;      // on to the next level: only a round somebody has played in is worth a question
    apply(id, await post("/api/" + id + "/" + action));
  });
  TN.on("worlds.effect", async function (button) {              // one of the game's effects, as if a made-up viewer had sent its gift
    const id = worldOf(button), viewer = VIEWERS[turn++ % VIEWERS.length];
    apply(id, await post("/api/" + id + "/try", { effect: button.dataset.effect, username: viewer[0], nickname: viewer[1] }));
  });
  TN.on("worlds.sim", async function (button) {
    const viewer = VIEWERS[turn++ % VIEWERS.length], who = { username: viewer[0], nickname: viewer[1] }, choices = now[worldOf(button)].vote.length;
    const said = choices ? String(1 + Math.floor(Math.random() * choices)) : "hello";      // while the chat votes, made-up viewers vote too
    await post("/api/simulate", Object.assign(button.dataset.kind === "like" ? { type: "like", count: 25 } : { type: "chat", message: said }, who));
  });
  TN.on("worlds.copy", function (button) { return TN.copy($("[data-world-url]", panel(worldOf(button))).value); });
})();
