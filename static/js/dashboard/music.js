/* The music panel of the Live page: requested songs and the Spotify app, with search and full control of both.
   It also keeps the unseen player that plays requests on this computer when no player is open in OBS. The server decides
   who plays (tiknova/music.py) and what Spotify can do right now (tiknova/spotify.py); this file only shows it. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, post, fmt } = TN;
  const quiet = { quiet: true };
  let queue = [], paused = false, where = "", settings = {}, spotify = { running: false, can: [] };
  let at = { song: 0, position: 0, duration: 0, blocked: false, since: 0 }, spotifySince = 0;
  let source = "requests", wanted = "requests", view = "next", rows = [], player = null, left = 0, stuck = false;
  const held = {};                                            // a slider the streamer has in hand is not moved by news from the server
  try { wanted = localStorage.getItem("tiknova_music") || "requests"; } catch (error) { /* private mode */ }

  const current = function () { return queue.find(function (song) { return song.is_playing; }) || null; };
  const waiting = function () { return queue.filter(function (song) { return !song.is_playing; }); };
  const isSpotify = function () { return source === "spotify"; };
  const inApp = function () { const song = current(); return isSpotify() || (!!song && song.platform === "spotify"); };      // whose volume the slider sets
  const can = function (what) { return spotify.can.indexOf(what) !== -1; };
  const busy = function (name) { return held[name] && Date.now() < held[name]; };
  function throttle(fn, ms) {
    let last = 0, timer = null;
    return function (value) {
      clearTimeout(timer);
      const rest = last + ms - Date.now();
      if (rest <= 0) { last = Date.now(); fn(value); } else timer = setTimeout(function () { last = Date.now(); fn(value); }, rest);
    };
  }

  // ── What plays, and how far it is ────────────────────────────────────────
  function progress() {
    if (isSpotify()) return { position: spotify.position + (spotify.playing ? (Date.now() - spotifySince) / 1000 : 0), duration: spotify.duration };
    const song = current(), mine = song && at.song === song.id;
    return { position: mine ? at.position + (paused || at.blocked || (!where && song.platform !== "spotify") ? 0 : (Date.now() - at.since) / 1000) : 0, duration: (mine && at.duration) || (song && song.duration) || 0 };
  }
  function slide(input, value, most) {
    input.max = most || 1; input.value = value;
    input.style.setProperty("--at", (most ? Math.min(100, value / most * 100) : 0) + "%");
  }
  function paintTime() {
    if (busy("seek")) return;
    const now = progress(), most = Math.round(now.duration), done = Math.min(Math.round(now.position), most || 86400);
    $("#music-at").textContent = fmt.duration(done);
    $("#music-of").textContent = most ? fmt.duration(most) : "–:––";
    slide($("#music-seek"), done, most);
    $("#music-seek").setAttribute("aria-valuetext", fmt.duration(done));
  }
  function button(id, shown, able, on) {
    const node = $("#music-" + id);
    node.classList.toggle("invisible", !shown);
    node.disabled = !able;
    node.classList.toggle("on", !!on);
    if (on !== undefined) node.setAttribute("aria-pressed", String(!!on));
  }
  const shown = {};                                           // what is painted already stays: a new node would take the focus and swallow a click
  function put(id, value) { if (shown[id] !== value.value) { shown[id] = value.value; setHTML("#music-" + id, value); } }
  function title(id, text) { const node = $("#music-" + id); node.title = text; node.setAttribute("aria-label", text); }

  let pictured = "";
  function picture(address) { const next = address || "/static/icon-96.png"; if (pictured !== next) { pictured = next; $("#music-cover").src = next; } }
  function paintNow() {
    const song = current(), playing = isSpotify() ? spotify.playing : !!song && !paused;
    if (isSpotify()) {
      $("#music-title").textContent = spotify.ad ? TN.t("Advertisement") : spotify.title || TN.t("Nothing is playing");
      put("artist", html`<span data-notranslate>${spotify.artist}</span>`);
      picture(spotify.cover);
    } else {
      $("#music-title").textContent = song ? song.title : TN.t("Nothing is playing");
      put("artist", song ? song.requester ? html`Requested by <b class="text-purple-300" data-notranslate>@${song.requester}</b>` : html`<span data-notranslate>${song.channel}</span>`
        : paused ? html`Paused. Requests wait until you press play.` : html`The next request starts by itself.`);
      picture(song && song.thumbnail_url);
    }
    $("#music-title").title = $("#music-title").textContent;
    put("toggle", playing ? html`<i class="fa-solid fa-pause"></i>` : html`<i class="fa-solid fa-play"></i>`);
    const app = isSpotify();
    button("toggle", true, app ? can("play") || can("pause") : true);
    button("next", true, app ? can("next") : !!song);
    button("previous", true, app ? can("previous") : !!song);
    button("shuffle", app, can("shuffle") && spotify.shuffle !== null, spotify.shuffle);
    button("repeat", app, can("repeat") && spotify.repeat !== null, spotify.repeat && spotify.repeat !== "off");
    $("#music-repeat").classList.toggle("one", app && spotify.repeat === "one");
    title("previous", app ? "Previous song" : "Back to the start");
    $("#music-seek").disabled = app ? !can("seek") || !spotify.duration : !song || !progress().duration;
    const volume = inApp() ? spotify.volume : settings.volume;
    $("#music-volume-box").classList.toggle("invisible", volume === null || volume === undefined || (inApp() && !can("volume")));
    if (!busy("volume")) paintVolume(volume || 0);
    $$("#music .mu-tab").forEach(function (tab) {
      const heard = tab.dataset.source === "spotify" ? spotify.playing : !!song && !paused;
      tab.classList.toggle("heard", heard);
      tab.classList.toggle("active", tab.dataset.source === source);
      tab.setAttribute("aria-pressed", String(tab.dataset.source === source));
    });
    paintTime();
  }
  function paintVolume(value) {
    slide($("#music-volume"), value, 100);
    $("#music-volume-icon").className = "fa-solid " + (value === 0 ? "fa-volume-xmark" : value < 50 ? "fa-volume-low" : "fa-volume-high");
  }

  // ── What the streamer should know or do ──────────────────────────────────
  /** Why no requested song is heard although one waits, with the way out; nothing if all is well. The Songs tab shows the same. */
  function whyQuiet() {
    const song = current(), next = song || waiting()[0];
    if (song && at.blocked && where === "here") return html`The browser wants a click before it plays sound. <button type="button" class="tn-btn-primary tn-btn-sm mt-2" data-action="music.unblock"><i class="fa-solid fa-volume-high"></i> Start the sound</button>`;
    if (!song && waiting().some(old)) return html`Songs are left from last time. <button type="button" class="tn-btn-primary tn-btn-sm mt-2" data-action="music.rest"><i class="fa-solid fa-play"></i> Play them</button> <button type="button" class="tn-btn-ghost tn-btn-sm mt-2" data-action="songs.clear"><i class="fa-solid fa-trash"></i> Clear queue</button>`;
    if (paused && next && spotify.playing) return html`Requests wait while you listen to Spotify. Press play to go on with them.`;
    if (next && next.platform === "spotify" && !spotify.running) return html`The next song waits for the Spotify app. Open Spotify, or remove the song.`;
    if (next && next.platform !== "spotify" && !where && stuck) return html`The song player does not reach YouTube. It tries again by itself. Is this computer online?`;
    if (next && next.platform !== "spotify" && !where && !settings.here) return html`Songs wait: no player is open in OBS. <button type="button" class="tn-btn-primary tn-btn-sm mt-2" data-action="music.playHere"><i class="fa-solid fa-volume-high"></i> Play them on this computer</button>`;
    if (!song && !paused && next && settings.wait_spotify && spotify.playing && (next.platform === "spotify" || (settings.hold_spotify && where))) return html`The next request starts when the song in Spotify is over. <button type="button" class="tn-btn-primary tn-btn-sm mt-2" data-action="music.rest"><i class="fa-solid fa-play"></i> Play now</button>`;
    return null;
  }
  TN.whyQuiet = whyQuiet;
  function tell() { document.dispatchEvent(new CustomEvent("tn:music")); }
  function paintNote() {
    let note = null;
    if (isSpotify()) {
      if (spotify.ask) note = html`macOS asks once whether TikNova may show and control Spotify. <button type="button" class="tn-btn-primary tn-btn-sm mt-2" data-action="music.allow"><i class="fa-solid fa-check"></i> Ask now</button>`;
      else if (spotify.problem === "not_allowed") note = html`macOS does not let TikNova control Spotify. Allow it under System Settings, Privacy & Security, Automation.`;
      else if (!spotify.title && !spotify.ad) note = spotify.system === "win32" ? html`Press play in Spotify once. If the song still does not show here, switch on “Show desktop overlay when using media keys” in Spotify's settings.` : html`Press play in Spotify once, then the song shows here.`;
    } else note = whyQuiet();
    $("#music-note").classList.toggle("hidden", !note);
    if (note) put("note", note);
  }

  /** Left from the last time TikNova ran. Such a song starts only when the streamer says so, except in OBS. */
  function old(song) { return song.id <= left && (song.platform === "spotify" || where !== "obs"); }

  // ── The lists ────────────────────────────────────────────────────────────
  function row(song, under, buttons) {
    return html`<div class="mu-row" data-id="${song.id || song.video_id || song.uri || ""}"><img src="${song.thumbnail_url || "/static/icon-96.png"}" alt="" loading="lazy">
      <div class="min-w-0 flex-1"><div class="mu-title" title="${song.title}" data-own-title data-notranslate dir="auto">${song.title}</div><div class="mu-artist">${under}</div></div>${buttons}</div>`;
  }
  /** `useless`: it has nothing to do in this row. It stays, so that the buttons stand below each other and the keyboard keeps its place. */
  function act(name, index, icon, label, useless) {
    return html`<button type="button" class="mu-btn ${useless ? "opacity-20" : ""}" aria-disabled="${Boolean(useless)}" data-action="music.row" data-do="${name}" data-index="${index}" title="${label}" aria-label="${label}"><i class="fa-solid ${icon}"></i></button>`;
  }
  const VIEWS = { requests: [["next", "Up next"], ["played", "Played"]], spotify: [["next", "Up next"], ["lists", "Playlists"]] };
  function paintHeads() {
    const found = view === "found", known = VIEWS[source].filter(function (entry) { return entry[0] !== "lists" || spotify.search; });
    setHTML("#music-heads", html`${known.map(function (entry) {
      const number = entry[0] === "next" && !isSpotify() ? waiting().length : 0;
      return html`<button type="button" class="${view === entry[0] ? "active" : ""}" aria-pressed="${view === entry[0]}" data-action="music.view" data-view="${entry[0]}">${TN.t(entry[1])}${number ? " (" + number + ")" : ""}</button>`; })}
      ${found ? html`<button type="button" class="active" data-action="music.view" data-view="found">Results</button>` : ""}`);
  }
  function empty(text) { return html`<p class="tn-hint py-3">${text}</p>`; }
  function paintList() {
    paintHeads();
    const box = $("#music-list"), length = function (song) { return song.duration ? " · " + fmt.duration(song.duration) : ""; };
    const byHand = isSpotify() && view === "next" ? rows.filter(function (song) { return song.queued; }).length : 0;      // they come first, and Spotify puts a new one behind them
    let content;
    if (view === "found") content = rows.length ? rows.map(function (song, index) {
      return row(song, html`<span data-notranslate>${song.channel}${length(song)}</span>`, html`${act("play", index, "fa-play", TN.t("Play now"))}${isSpotify() && !can("queue") ? "" : act("add", index, "fa-plus", TN.t("Add to the queue"))}`); })
      : empty("Nothing found. Try other words or a direct link.");
    else if (view === "lists") content = rows.length ? rows.map(function (list, index) { return row({ title: list.title }, "", act("play", index, "fa-play", TN.t("Play"))); }) : empty("No playlists found.");
    else if (view === "played") content = rows.length ? rows.map(function (song, index) {
      return row(song, html`<span data-notranslate>${song.requester ? html`<b class="text-purple-300">@${song.requester}</b> · ` : ""}${fmt.clock(song.played_at)}</span>`, act("again", index, "fa-rotate-right", TN.t("Play again"))); }) : empty("No songs have been played yet");
    else if (isSpotify()) content = !spotify.search ? empty("This version of Spotify does not tell what comes next.") : rows.length ? rows.map(function (song, index) {
      return row(song, html`<span data-notranslate>${song.channel}${length(song)}</span>`, html`${byHand ? act("queue", index, "fa-plus", TN.t("Add to the queue"), index <= byHand) : act("queue", index, "fa-arrow-up", TN.t("Play next"), !index)}${act("jump", index, "fa-play", TN.t("Play now"))}`); }) : empty("Nothing is waiting in Spotify.");
    else {
      rows = waiting();
      content = rows.length ? rows.map(function (song, index) {
        return row(song, html`<span data-notranslate><b class="text-purple-300">@${song.requester}</b>${length(song)}</span>`, html`${act("first", index, "fa-arrow-up", TN.t("Play next"), !index)}${act("play", index, "fa-play", TN.t("Play now"))}${act("remove", index, "fa-xmark", TN.t("Remove from queue"))}`); })
        : empty(settings.enabled === false ? "No songs are waiting. Viewers cannot request songs right now; search for one above." : "No requests are waiting. Search for a song above, or let your viewers ask for one.");
    }
    const had = box.contains(document.activeElement);
    setHTML(box, html`${content}`);                         // it keeps the keyboard on the same button of the same song
    if (had && !box.contains(document.activeElement)) $("#music-query").focus();
  }
  let loading = 0;
  async function openView(next) {
    const again = view === next;
    view = next;
    if (view !== "found" && !(view === "next" && !isSpotify())) {
      const mine = ++loading;
      if (!again) { rows = []; paintHeads(); setHTML("#music-list", html`<p class="tn-hint py-3"><i class="fa-solid fa-spinner fa-spin"></i></p>`); }
      try {
        const data = view === "played" ? await api("/api/history?limit=30", quiet) : spotify.search ? await api("/api/spotify/browse?what=" + (view === "lists" ? "playlists" : "queue"), quiet) : {};
        if (mine !== loading) return;                         // the streamer chose something else meanwhile
        rows = data.history || data.playlists || data.queue || [];
      } catch (error) {
        if (mine === loading && !again) setHTML("#music-list", empty(view === "played" ? "Something went wrong. Details are in the app log." : "Spotify does not answer. Close it and open it again."));
        return;
      }
    }
    paintList();
  }

  // ── One paint for everything ─────────────────────────────────────────────
  function paint() {
    $(".lv-main").classList.toggle("no-music", settings.panel === false);
    $('#music [data-source="spotify"]').classList.toggle("hidden", !spotify.running);
    const next = spotify.running ? wanted : "requests";
    if (next !== source) {
      source = next;
      $("#music-query").value = "";
      $("#music").classList.toggle("is-spotify", isSpotify());
      openView("next");
    }
    const field = $("#music-query"), words = isSpotify() ? spotify.search ? "Search in Spotify or paste a link" : "Search opens in Spotify, or paste a link" : "Search a song or paste a link";
    if (field.dataset.words !== words) { field.dataset.words = words; field.placeholder = TN.t(words); field.setAttribute("aria-label", TN.t(words)); }
    paintNow();
    paintNote();
    tell();
    needPlayer();
  }
  /** The unseen player. It is only loaded when there is something for it to play. */
  function needPlayer() {
    const song = current() || waiting().find(function (s) { return s.platform !== "spotify"; });
    if (!settings.here || (!player && (where === "obs" || !song || song.platform === "spotify"))) {
      if (player && !settings.here) { player.remove(); player = null; }
      return;
    }
    if (player) return;
    player = document.createElement("iframe");
    player.src = "/widget?here=1";
    player.className = "mu-player";
    player.allow = "autoplay; encrypted-media";
    player.title = "Song player";
    player.tabIndex = -1;
    player.setAttribute("aria-hidden", "true");
    document.body.appendChild(player);
  }
  function wake() { try { if (player && player.contentWindow.tiknovaSync) player.contentWindow.tiknovaSync(); } catch (error) { /* it is just loading */ } }
  function takeQueue(data) {
    queue = data.queue || [];
    paused = data.playback_state === "paused";
    paint();
    if (!isSpotify()) { if (view === "next") paintList(); else if (view === "played") openView("played"); else paintHeads(); }
    wake();
  }
  function takePosition(data) { at = Object.assign({}, data, { since: Date.now() }); if (!isSpotify()) { paintNow(); paintNote(); } tell(); }
  function takeSpotify(state) {
    const before = spotify.title + "|" + spotify.artist;
    spotify = state; spotifySince = Date.now();
    paint();
    if (isSpotify() && view === "next" && before !== state.title + "|" + state.artist) openView("next");
  }
  async function load() {
    const data = await api("/api/music", quiet);
    settings = data.settings; where = data.where; stuck = data.stuck; left = data.left; spotify = data.spotify; spotifySince = Date.now();
    at = Object.assign({}, data.position, { since: Date.now() });
    takeQueue(data);
  }

  TN.socket.on("queue_update", takeQueue);
  TN.socket.on("music_position", takePosition);
  TN.socket.on("spotify_state", takeSpotify);
  TN.socket.on("music_player", function (data) { where = data.where; paint(); wake(); });
  TN.socket.on("music_stuck", function (data) { stuck = data.stuck; paint(); });
  TN.socket.on("music_ask", wake);                            // a page in the background asks once a minute only: now is the moment
  TN.socket.on("music_left", function (data) { left = data.id; paint(); wake(); });
  TN.socket.on("music_settings", function (next) { settings = next; fillSettings(); paint(); wake(); });
  TN.socket.on("history_update", function () { if (view === "played") openView("played"); });
  TN.socket.on("connect", function () { load().catch(function () {}); });      // also after a restart of the app
  if (TN.socket.connected) load().catch(function () {});                         // it connected while the scripts were still loading
  setInterval(function () { if (!$("#section-live").classList.contains("hidden") && !document.hidden) paintTime(); }, 500);
  document.addEventListener("keydown", function (event) { if (event.key === "Escape" && $("#music").classList.contains("open") && !$(".tn-modal:not(.hidden)")) openBrowse(false); });

  // ── Buttons ──────────────────────────────────────────────────────────────
  function openBrowse(open) {
    $("#music").classList.toggle("open", open);
    $("#music .mu-open").setAttribute("aria-expanded", String(open));
  }
  TN.on("music.source", function (tab) {
    wanted = tab.dataset.source;
    try { localStorage.setItem("tiknova_music", wanted); } catch (error) { /* private mode */ }
    paint();
  });
  TN.on("music.browse", function () { openBrowse(!$("#music").classList.contains("open")); });
  TN.on("music.view", function (tab) { return openView(tab.dataset.view); });
  TN.on("music.press", async function (pressed) {
    const what = pressed.dataset.do;
    if (isSpotify()) {
      const value = what === "shuffle" ? !spotify.shuffle : what === "repeat" ? { off: "all", all: "one", one: "off" }[spotify.repeat] || "off" : null;
      await post("/api/spotify/" + what, { value: value });
    } else {
      await post("/api/music/" + (what === "next" ? "skip" : what === "previous" ? "seek" : current() && !paused ? "pause" : "play"), { value: 0 });
      wake();
    }
  });
  const nowPlaying = function () { return isSpotify() ? spotify.title + "|" + spotify.artist : (current() || {}).id; };
  TN.on("music.seeking", function (input) {
    if (!busy("seek")) held.song = nowPlaying();
    held.seek = Date.now() + 10000;
    input.style.setProperty("--at", input.value / input.max * 100 + "%");
    $("#music-at").textContent = fmt.duration(input.value);
  });
  $("#music-seek").addEventListener("pointerup", function () { setTimeout(function () { held.seek = 0; }, 0); });      // put back where it was: no change event follows
  TN.on("music.seek", async function (input) {
    const to = Number(input.value);
    if (held.song !== nowPlaying()) { held.seek = 0; paintTime(); return; }         // another song began meanwhile
    if (isSpotify()) { spotify.position = to; spotifySince = Date.now(); } else Object.assign(at, { position: to, since: Date.now() });
    held.seek = 0;
    await post((isSpotify() ? "/api/spotify/" : "/api/music/") + "seek", { value: to });
    if (!isSpotify()) wake();
  });
  const sendVolume = throttle(function (job) { (job.app ? post("/api/spotify/volume", { value: job.value }) : post("/api/songs/config", { volume: job.value })).catch(function () {}); }, 200);
  function setVolume(value) {
    held.volume = Date.now() + 1500;
    if (inApp()) spotify.volume = value; else settings.volume = value;
    paintVolume(value);
    sendVolume({ app: inApp(), value: value });
  }
  let loud = 70;
  TN.on("music.volume", function (input) { setVolume(Number(input.value)); });
  TN.on("music.mute", function () {
    const now = (inApp() ? spotify.volume : settings.volume) || 0;
    if (now) loud = now;
    setVolume(now ? 0 : loud);
  });
  TN.on("music.search", async function () {
    const query = $("#music-query").value.trim(), go = $("#music-search-btn");
    if (!query) { TN.toast("Type a song name or paste a link.", "info"); return; }
    if (isSpotify() && !spotify.search && !/^(https?:\/\/|spotify:)/.test(query)) {      // this version can only be searched in its own window
      await post("/api/spotify/open", { value: query });
      TN.toast("The search is open in Spotify.", "info");
      return;
    }
    go.disabled = true; go.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    try {
      const app = isSpotify(), found = (await post(app ? "/api/spotify/search" : "/api/search", { query: query })).results;
      if (app !== isSpotify()) return;
      loading += 1;
      rows = found; view = "found";
      openBrowse(true);
      paintList();
    } finally { go.disabled = false; go.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>'; }
  });
  function done(button, text) { button.innerHTML = '<i class="fa-solid fa-check"></i>'; button.disabled = true; TN.toast(text, "success", 1800); }
  let working = false;
  TN.on("music.row", async function (button) {
    if (working || TN.idle(button)) return;
    working = true;
    try { await pressRow(button); } finally { working = false; }
  });
  async function pressRow(button) {
    const song = rows[Number(button.dataset.index)], what = button.dataset.do;
    if (!song) return;
    if (isSpotify()) {
      const order = { add: "queue", queue: "queue", jump: "jump" }[what] || "start", index = Number(button.dataset.index);
      if (order === "jump") button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';      // Spotify is led there step by step
      try { await post("/api/spotify/" + order, { value: song.video_id || song.uri, place: index }); }
      finally { if (order === "jump") button.innerHTML = '<i class="fa-solid fa-play"></i>'; }
      if (what === "add") done(button, "Added to the queue in Spotify.");
      else if (what === "queue") TN.toast("Added to the queue in Spotify.", "success", 1800);      // the list is painted again: the button stays as it is, and keeps the keyboard
      if (what === "queue" && isSpotify() && view === "next") await openView("next");
      return;
    }
    if (what === "first") return post("/api/action", { action: "first", id: song.id });
    if (what === "remove") return post("/api/action", { action: "remove", id: song.id });
    if (what === "again") { await post("/api/history/readd", { id: song.id }); done(button, "Added to the queue."); return; }
    if (what === "add") { await post("/api/add_manual", song); done(button, "Added to the queue."); return; }
    const there = song.id ? song : queue.find(function (s) { return s.video_id === song.video_id; });
    await post("/api/music/play_now", { value: there ? there.id : (await post("/api/add_manual", song)).id });
  }
  TN.on("music.rest", function () { return post("/api/music/play"); });
  TN.on("music.allow", function () { return post("/api/spotify/allow"); });
  TN.on("music.unblock", function () { let did = false; try { did = player.contentWindow.tiknovaPlay(); } catch (error) { /* it is just loading */ } if (!did) TN.toast("The song plays in another window of TikNova. Press the button there.", "info"); });
  TN.on("music.playHere", function () { return post("/api/songs/config", { here: true }); });

  // ── Settings ─────────────────────────────────────────────────────────────
  function fillSettings() {
    TN.form.fill("#music-settings", settings);
    $("#music-wait").classList.toggle("hidden", !settings.hold_spotify && !settings.in_spotify);      // both at once: then nothing has to wait
    $("#music-no-requests").classList.toggle("hidden", !settings.in_spotify || !spotify.running || spotify.requests);
  }
  TN.on("music.settings", function () { fillSettings(); TN.modal.open("music-modal"); });
  TN.on("music.config", async function () { await post("/api/songs/config", TN.form.read("#music-settings")); });
  TN.on("music.showQueue", function () { TN.modal.close("music-modal"); TN.show("songs"); });
})();
