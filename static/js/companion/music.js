/* The Companion, area Music: what plays, the requests that wait, and a search. The sound itself comes from the computer; the
   server decides who plays (tiknova/music.py, tiknova/spotify.py), and this page only shows it and presses its buttons. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const FIELDS = ["video_id", "platform", "title", "channel", "duration", "thumbnail_url"];      // what a found song is handed back with; the door lets no other field through

  CP.area("music", say("Music"), "note", function (area) {
    let queue = [], paused = false, where = "", stuck = false, settings = {}, spotify = { running: false, can: [] }, at = { song: 0, position: 0, duration: 0 }, since = 0, spotifySince = 0, wanted = "requests";
    area.box.classList.add("scroll");
    const current = function () { return queue.find(function (song) { return song.is_playing; }) || null; };
    const waiting = function () { return queue.filter(function (song) { return !song.is_playing; }); };
    const inSpotify = function () { return wanted === "spotify" && spotify.running; };
    const can = function (what) { return (spotify.can || []).includes(what); };
    const ownVolume = function () { const song = current(); return inSpotify() || Boolean(song && song.platform === "spotify"); };      // whose volume the slider sets

    // ── What plays ─────────────────────────────────────────────────────────
    const cover = el("img", "cover"), title = el("b", "title"), under = el("span", "under"), done = el("i"), time = el("span", "under time");
    cover.alt = ""; title.dir = "auto";
    cover.addEventListener("error", function () { if (!cover.src.endsWith("/static/img/companion/icon.png")) cover.src = "/static/img/companion/icon.png"; });
    const back = CP.icon("previous", say("Previous song"), function () { return CP.post("/api/spotify/previous"); }, "big");
    const toggle = CP.icon("play", say("Play"), function () { return CP.post((inSpotify() ? "/api/spotify/" : "/api/music/") + (playing() ? "pause" : "play")); }, "big heart");
    const next = CP.icon("next", say("Next song"), function () { return CP.post(inSpotify() ? "/api/spotify/next" : "/api/music/skip"); }, "big");
    const volume = el("input"), loudness = CP.box("volume", CP.sign("low", 24), volume, CP.sign("loud", 24));
    volume.type = "range"; volume.min = 0; volume.max = 100; volume.setAttribute("aria-label", say("Volume"));
    const source = CP.choice([["requests", say("Song requests")], ["spotify", "Spotify"]], wanted, function (value) { wanted = value; paint(); });
    const note = el("p", "why"), requests = CP.toggle(say("Viewers may request songs"), true, function (on) { return CP.post("/api/songs/config", { enabled: on }); });
    const list = CP.box("songs"), count = el("span", "count"), found = CP.box("songs"), search = el("form", "write"), field = el("input"), go = el("button", "key main");
    field.type = "search"; field.autocomplete = "off"; field.enterKeyHint = "search"; field.placeholder = say("Search a song or paste a link"); field.setAttribute("aria-label", field.placeholder);
    go.type = "submit"; go.setAttribute("aria-label", say("Search")); go.append(CP.sign("search", 22));
    search.append(field, go);
    area.box.append(source, CP.box("card now", CP.box("song-now", cover, CP.box("words", title, under, CP.box("line", done), time)), CP.box("transport", back, toggle, next), loudness), note, search, found,
      CP.head(say("Up next"), count), list, requests);

    const playing = function () { return inSpotify() ? spotify.playing : Boolean(current()) && !paused; };
    function progress() {
      if (inSpotify()) return [spotify.position + (spotify.playing ? CP.now() - spotifySince : 0), spotify.duration];
      const song = current(), mine = song && at.song === song.id;
      return song ? [mine ? at.position + (paused || at.blocked ? 0 : CP.now() - since) : 0, (mine && at.duration) || song.duration || 0] : [0, 0];
    }
    function tick() {
      const now = progress(), whole = now[1] || 0, so = whole ? Math.min(now[0], whole) : now[0];
      done.style.width = (whole ? so / whole * 100 : 0) + "%";
      time.textContent = whole ? CP.length(so) + " / " + CP.length(whole) : "";
    }
    let turning = 0;                                        // a slider under the finger is not moved by news from the computer
    function paintVolume(value) { volume.value = value; volume.style.setProperty("--at", value + "%"); }
    let sent = 0, timer = 0;
    volume.addEventListener("input", function () {
      turning = Date.now() + 1500;
      const value = Number(volume.value), own = ownVolume(), run = function () { sent = Date.now(); CP.post(own ? "/api/spotify/volume" : "/api/songs/config", own ? { value: value } : { volume: value }).then(function (result) { if (result.success === false) CP.problem(result.error); }); };
      paintVolume(value);
      clearTimeout(timer);
      if (Date.now() - sent > 200) run(); else timer = setTimeout(run, 200);
    });

    /** Why no song is heard although one waits. What only the computer can do is said, not offered. */
    function quiet() {
      const song = current(), first = song || waiting()[0];
      if (inSpotify() || !first) return "";
      if (song && at.blocked) return say("The browser on the computer wants a click before it plays sound.");
      if (paused && spotify.playing) return say("Requests wait while you listen to Spotify. Press play to go on with them.");
      if (first.platform === "spotify" && !spotify.running) return say("The next song waits for the Spotify app. Open Spotify, or remove the song.");
      if (first.platform !== "spotify" && !where && stuck) return say("The song player does not reach YouTube. It tries again by itself. Is this computer online?");
      if (first.platform !== "spotify" && !where && !settings.here) return say("Songs wait: no player is open in OBS. On the computer, the Live page offers to play them there.");
      return "";
    }
    function paint() {
      const song = current(), app = inSpotify();
      source.hidden = !spotify.running;
      title.textContent = app ? (spotify.ad ? say("Advertisement") : spotify.title || say("Nothing is playing")) : song ? song.title : say("Nothing is playing");
      under.textContent = app ? spotify.artist || "" : song ? (song.requester ? say("Requested by {0}", ["@" + song.requester]) : song.channel || "") : paused ? say("Paused. Requests wait until you press play.") : say("The next request starts by itself.");
      const picture = (app ? spotify.cover : song && song.thumbnail_url) || "/static/img/companion/icon.png";
      if (cover.dataset.of !== picture) { cover.dataset.of = picture; cover.src = picture; }
      toggle.replaceChildren(CP.sign(playing() ? "pause" : "play", 34));
      toggle.setAttribute("aria-label", playing() ? say("Pause") : say("Play"));
      toggle.disabled = app && !can("play") && !can("pause");
      next.disabled = app ? !can("next") : !song;
      back.hidden = !app; back.disabled = !can("previous");
      const level = ownVolume() ? spotify.volume : settings.volume;
      loudness.hidden = level === null || level === undefined || (ownVolume() && !can("volume"));
      if (Date.now() > turning) paintVolume(level || 0);
      note.textContent = quiet(); note.hidden = !note.textContent;
      requests.set(settings.enabled !== false);
      tick();
    }
    function row(song, line, buttons) {
      const picture = TN.standIn(el("img"));
      picture.alt = ""; picture.loading = "lazy"; picture.src = song.thumbnail_url || "/static/img/companion/icon.png";
      const words = CP.box("words", el("b", "", song.title), el("span", "under", line));
      words.dir = "auto";
      return CP.box("song", picture, words, ...buttons);
    }
    const long = function (song) { return song.duration ? CP.length(song.duration) : ""; };
    let drawn = "";
    function paintList() {
      const rest = waiting(), now = rest.map(function (song) { return song.id; }).join();
      count.textContent = rest.length || "";
      if (now === drawn && list.childElementCount) return;      // a list that is painted again would swallow the tap that is just happening
      drawn = now;
      list.replaceChildren(...rest.map(function (song, index) {
        return row(song, [song.requester && "@" + song.requester, long(song)].filter(Boolean).join(" · "), [
          index ? CP.icon("top", say("Play next"), function () { return CP.post("/api/action", { action: "first", id: song.id }); }) : null,
          CP.icon("play", say("Play now"), function () { return CP.post("/api/music/play_now", { value: song.id }); }),
          CP.icon("close", say("Remove"), function () { return CP.post("/api/action", { action: "remove", id: song.id }); })].filter(Boolean));
      }));
      if (!rest.length) list.append(CP.nothing(say("No requests are waiting. Search for a song above, or let your viewers ask for one.")));
    }

    // ── The search ─────────────────────────────────────────────────────────
    async function add(song, now) {
      const there = queue.find(function (one) { return one.video_id === song.video_id; });
      const fields = {};
      FIELDS.forEach(function (name) { if (song[name] !== undefined && song[name] !== null) fields[name] = song[name]; });
      const added = there || await CP.post("/api/add_manual", fields);
      if (added.success === false) return added;
      return now ? CP.post("/api/music/play_now", { value: added.id }) : added;
    }
    search.addEventListener("submit", async function (event) {
      event.preventDefault();
      const query = field.value.trim();
      if (!query) { field.focus(); return; }
      field.blur();
      go.disabled = true;
      found.replaceChildren(CP.nothing(say("Searching…")));
      const result = await CP.post("/api/search", { query: query });
      go.disabled = false;
      if (result.success === false) { found.replaceChildren(); CP.problem(result.error); return; }
      found.replaceChildren(CP.head(say("Results"), CP.icon("close", say("Close"), function () { found.replaceChildren(); field.value = ""; })), ...result.results.slice(0, 12).map(function (song) {
        return row(song, [song.channel, long(song)].filter(Boolean).join(" · "), [CP.icon("play", say("Play now"), function () { return add(song, true); }), CP.icon("plus", say("Add to the queue"), function () { return add(song, false); })]);
      }));
      if (!result.results.length) found.append(CP.nothing(say("Nothing found. Try other words or a direct link.")));
    });

    // ── News ───────────────────────────────────────────────────────────────
    function takeQueue(data) { queue = data.queue || []; paused = data.playback_state === "paused"; paint(); paintList(); }
    TN.sync(async function () {
      const data = await CP.get("/api/music");
      if (!data.success) return;
      settings = data.settings; where = data.where; stuck = data.stuck; spotify = data.spotify; at = data.position; since = spotifySince = CP.now();
      takeQueue(data);
    });
    TN.on("queue_update", takeQueue);
    TN.on("music_position", function (data) { at = data; since = CP.now(); paint(); });
    TN.on("music_player", function (data) { where = data.where; paint(); });
    TN.on("music_settings", function (data) { settings = data; paint(); });
    TN.on("spotify_state", function (data) { spotify = data; spotifySince = CP.now(); paint(); });
    CP.every(tick);
    paint(); paintList();
  });
})();
