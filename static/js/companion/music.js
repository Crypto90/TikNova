/* The Companion, area Music: what plays, the requests that wait, a search, and the songs that were played. The sound itself comes
   from the computer; the server decides who plays (tiknova/music.py, tiknova/spotify.py), and this page only shows it and presses
   its buttons. The lists of the Spotify app are in spotify.js. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, LANG = window.TN_LANG || "en";
  const FIELDS = ["video_id", "platform", "title", "channel", "duration", "thumbnail_url"];      // what a found song is handed back with; the door lets no other field through
  const NO_PICTURE = "/static/img/companion/icon.png", PAGE = 30, HELD = 10000, REMEMBERED = 300000;
  const seconds = function () { return Date.now() / 1000; };      // only for how long something is ago: the clock of the computer may be set right in between

  /** One song in a list: its picture, its name, a line under it, and what can be done with it. */
  CP.song = function (song, line, more, tag) {
    const picture = TN.standIn(el("img")), words = CP.box("words", el("b", "", song.title), line && el("span", "under", line)), node = el(tag || "div", "song");
    picture.alt = ""; picture.loading = "lazy"; picture.src = song.thumbnail_url || NO_PICTURE;
    words.dir = "auto";
    node.append(picture, words, ...more.filter(Boolean));
    return node;
  };
  const line = function (...parts) { return parts.filter(Boolean).join(" · "); };
  const long = function (song) { return song.duration ? CP.length(song.duration) : ""; };
  CP.byWhom = function (song) { return line(song.channel, long(song)); };
  /** In place of a list that is on its way. */
  CP.waits = function () { const node = CP.nothing(say("Searching…")); node.classList.add("waits"); node.setAttribute("role", "status"); return node; };
  /** For a button whose answer takes seconds: meanwhile it shows that it was pressed. */
  CP.slowly = function (run) { return async function (node) { node.classList.add("works"); try { return await run(node); } finally { node.classList.remove("works"); } }; };

  CP.area("music", say("Music"), "note", function (area) {
    let queue = [], paused = false, where = "", stuck = false, left = 0, settings = {}, spotify = { running: false, can: [] }, at = { song: 0, position: 0, duration: 0 }, since = 0, spotifySince = 0, wanted = "requests";
    area.box.classList.add("scroll");
    const current = function () { return queue.find(function (song) { return song.is_playing; }) || null; };
    const waiting = function () { return queue.filter(function (song) { return !song.is_playing; }); };
    const inSpotify = function () { return wanted === "spotify" && spotify.running; };
    const can = function (what) { return (spotify.can || []).includes(what); };
    const ownVolume = function () { const song = current(); return inSpotify() || Boolean(song && song.platform === "spotify"); };      // whose volume the slider sets
    /** Left from the last time TikNova ran. Such a song starts only when the streamer says so, except in OBS. */
    const old = function (song) { return song.id <= left && (song.platform === "spotify" || where !== "obs"); };

    // ── What plays ─────────────────────────────────────────────────────────
    const cover = el("img", "cover"), title = el("b", "title"), under = el("span", "under"), done = el("i"), time = el("span", "under time"), pull = el("input"), seek = CP.box("seek", CP.box("line", done), pull);
    cover.alt = ""; title.dir = "auto";
    cover.addEventListener("error", function () { if (!cover.src.endsWith(NO_PICTURE)) cover.src = NO_PICTURE; });
    pull.type = "range"; pull.min = 0; pull.max = 1; pull.step = 1; pull.value = 0; pull.disabled = true;
    pull.setAttribute("aria-label", say("Position in the song"));
    const back = CP.icon("previous", say("Previous song"), function () { return CP.post("/api/spotify/previous"); }, "big");
    const toggle = CP.icon("play", say("Play"), function () { return CP.post((inSpotify() ? "/api/spotify/" : "/api/music/") + (playing() ? "pause" : "play")); }, "big heart");
    const next = CP.icon("next", say("Next song"), function () { return CP.post(inSpotify() ? "/api/spotify/next" : "/api/music/skip"); }, "big");
    // How it is now comes back as news from the computer, so these two do not guess it.
    const shuffle = CP.icon("shuffle", say("Shuffle"), function () { return CP.post("/api/spotify/shuffle", { value: !spotify.shuffle }); });
    let wish = "";                                          // macOS knows no repeating of one song and says "all" again: the next touch then switches it off
    const repeat = CP.icon("repeat", say("Repeat"), function () {
      wish = spotify.repeat === "all" && wish === "one" ? "off" : { off: "all", all: "one", one: "off" }[spotify.repeat] || "off";
      return CP.post("/api/spotify/repeat", { value: wish });
    });
    const more = CP.icon("dots", say("More"), function () { const song = current(); if (song) openMenu(song); });
    const transport = CP.box("transport", shuffle, back, toggle, next, repeat, more);
    const loudness = CP.slider(say("Volume"), function (value) { return ownVolume() ? CP.post("/api/spotify/volume", { value: value }) : CP.post("/api/songs/config", { volume: value }); });
    const lists = CP.box("keys", CP.button(say("Up next"), function () { CP.spotifyNext(); }, "small"), CP.button(say("Playlists"), function () { CP.spotifyLists(); }, "small"));
    const source = CP.choice([["requests", say("Song requests")], ["spotify", "Spotify"]], wanted, function (value) { wanted = value; paint(); });
    /** It ends the song that plays as well, and says so while it asks. */
    const clear = function () { return [CP.careful(say("Clear queue"), function () { return CP.post("/api/action", { action: "clear" }); }, "small bad"), el("p", "hint ends", say("All waiting songs and the current one are removed."))]; };
    const reason = el("p"), rest = CP.box("keys", CP.button(say("Play them"), function () { return CP.post("/api/music/play"); }, "small main", "play"), ...clear()), note = CP.box("why", reason, rest);
    const requests = CP.toggle(say("Viewers may request songs"), true, function (on) { return CP.post("/api/songs/config", { enabled: on }); }), refused = el("p", "hint");
    const seen = CP.box("keys", CP.button(say("What your viewers see"), function () { openSeen(); }, "", "eye"));
    refused.hidden = true; refused.dir = "auto";
    const list = CP.box("songs"), count = el("span", "count"), found = CP.box("songs"), search = el("form", "write"), field = el("input"), go = el("button", "key main");
    const upNext = CP.head(say("Up next"), count, CP.button(say("Played"), function () { openPlayed(); }, "small")), foot = CP.box("keys", ...clear());
    field.type = "search"; field.autocomplete = "off"; field.enterKeyHint = "search";
    go.type = "submit"; go.setAttribute("aria-label", say("Search")); go.append(CP.sign("search", 22));
    search.append(field, go);
    area.box.append(source, CP.box("card now", CP.box("song-now", cover, CP.box("words", title, under, time)), seek, transport, loudness, lists), note, search, found, upNext, list, foot, requests, seen, refused);

    const playing = function () { return inSpotify() ? spotify.playing : Boolean(current()) && !paused; };
    function progress() {
      if (inSpotify()) return [spotify.position + (spotify.playing ? seconds() - spotifySince : 0), spotify.duration];
      const song = current(), mine = song && at.song === song.id, stands = paused || at.blocked || (song && !where && song.platform !== "spotify");
      return song ? [mine ? at.position + (stands ? 0 : seconds() - since) : 0, (mine && at.duration) || song.duration || 0] : [0, 0];
    }
    let pulled = null;                                      // while a finger has the line: which song it began in, and until when that counts
    const held = function () { return Boolean(pulled) && Date.now() < pulled.until; };
    const heard = function () { return inSpotify() ? spotify.title + "|" + spotify.artist : String((current() || {}).id); };
    function tick() {
      const now = progress(), whole = held() ? Number(pull.max) : Math.round(now[1] || 0), so = held() ? Number(pull.value) : whole ? Math.min(now[0], whole) : now[0];
      if (!held()) {
        const song = current();
        pull.max = whole || 1; pull.value = Math.floor(so);
        pull.disabled = !whole || (inSpotify() || (song && song.platform === "spotify") ? !can("seek") : !song);
      }
      done.style.width = (whole ? so / whole * 100 : 0) + "%";
      time.textContent = whole ? CP.length(so) + " / " + CP.length(whole) : "";
      pull.setAttribute("aria-valuetext", CP.length(so));
    }
    pull.addEventListener("input", function () {
      if (!held()) pulled = { song: heard() };
      pulled.until = Date.now() + HELD;
      tick();
    });
    // The finger is gone. If it put the line back where it was, no change is told, and the line has to run on by itself.
    ["pointerup", "pointercancel"].forEach(function (name) { pull.addEventListener(name, function () { if (pulled) pulled.until = Math.min(pulled.until, Date.now() + 300); }); });
    pull.addEventListener("change", async function () {
      const to = Number(pull.value), same = !pulled || pulled.song === heard(), app = inSpotify(), song = current(), before = app ? spotify : at, begun = app ? spotifySince : since;
      pulled = null;
      if (!same || (!app && !song)) { tick(); return; }     // another song began meanwhile
      const there = Object.assign({}, before, app ? { position: to } : { song: song.id, position: to });
      if (app) { spotify = there; spotifySince = seconds(); } else { at = there; since = seconds(); }
      tick();
      const result = await CP.post((app ? "/api/spotify/" : "/api/music/") + "seek", { value: to });
      if (result.success !== false) return;
      if (app && spotify === there) { spotify = before; spotifySince = begun; } else if (!app && at === there) { at = before; since = begun; }
      tick();
      CP.problem(result.error);
    });

    /** Why no song is heard although one waits. What only the computer can do is said, not offered. */
    function quiet() {
      const song = current(), first = song || waiting()[0];
      if (inSpotify() || !first) return "";
      if (song && at.blocked) return say("The browser on the computer wants a click before it plays sound.");
      if (leftOver()) return say("Songs are left from last time.");
      if (paused && spotify.playing) return say("Requests wait while you listen to Spotify. Press play to go on with them.");
      if (first.platform === "spotify" && !spotify.running) return say("The next song waits for the Spotify app. Open Spotify, or remove the song.");
      if (first.platform !== "spotify" && !where && stuck) return say("The song player does not reach YouTube. It tries again by itself. Is this computer online?");
      if (first.platform !== "spotify" && !where && !settings.here) return say("Songs wait: no player is open in OBS. On the computer, the Live page offers to play them there.");
      return "";
    }
    const leftOver = function () { return !inSpotify() && !current() && waiting().some(old); };
    function paint() {
      const song = current(), app = inSpotify();
      source.hidden = !spotify.running;
      title.textContent = app ? (spotify.ad ? say("Advertisement") : spotify.title || say("Nothing is playing")) : song ? song.title : say("Nothing is playing");
      under.textContent = app ? spotify.artist || "" : song ? (song.requester ? say("Requested by {0}", ["@" + song.requester]) : song.channel || "") : paused ? say("Paused. Requests wait until you press play.") : say("The next request starts by itself.");
      const picture = (app ? spotify.cover : song && song.thumbnail_url) || NO_PICTURE;
      if (cover.dataset.of !== picture) { cover.dataset.of = picture; cover.src = picture; }
      const does = playing() ? "pause" : "play";
      if (toggle.dataset.of !== does) { toggle.dataset.of = does; toggle.replaceChildren(CP.sign(does, 34)); toggle.setAttribute("aria-label", does === "pause" ? say("Pause") : say("Play")); }      // a sign that is made anew under the finger swallows the tap
      toggle.disabled = app && !can("play") && !can("pause");
      next.disabled = app ? !can("next") : !song;
      back.hidden = !app; back.disabled = !can("previous");
      more.hidden = app || !song;
      const mixes = typeof spotify.shuffle === "boolean", again = spotify.repeat || "";      // some systems do not know
      shuffle.hidden = !app || !can("shuffle") || !mixes; repeat.hidden = !app || !can("repeat") || !again;
      shuffle.classList.toggle("on", spotify.shuffle === true); shuffle.setAttribute("aria-pressed", String(spotify.shuffle === true));
      repeat.classList.toggle("on", Boolean(again) && again !== "off"); repeat.setAttribute("aria-pressed", String(Boolean(again) && again !== "off"));
      if (repeat.dataset.of !== again) { repeat.dataset.of = again; repeat.replaceChildren(CP.sign(again === "one" ? "once" : "repeat", 22)); }
      transport.classList.toggle("full", !shuffle.hidden || !repeat.hidden);
      lists.hidden = !app || !spotify.search;
      const level = ownVolume() ? spotify.volume : settings.volume;
      loudness.hidden = level === null || level === undefined || (ownVolume() && !can("volume"));
      loudness.set(level || 0);
      reason.textContent = quiet(); note.hidden = !reason.textContent; rest.hidden = !leftOver();
      const words = lookIn() === "spotify" ? say("Search in Spotify or paste a link") : say("Search a song or paste a link");
      if (field.placeholder !== words) { field.placeholder = words; field.setAttribute("aria-label", words); }
      upNext.firstElementChild.textContent = app ? say("Song requests") : say("Up next");      // what comes next in Spotify is another list
      requests.set(settings.enabled !== false);
      tick();
    }
    let drawn = "";
    function paintList() {
      const rows = waiting(), now = rows.map(function (song) { return song.id; }).join();
      count.textContent = rows.length || "";
      foot.hidden = !rows.length;
      if (now === drawn && list.childElementCount) return;      // a list that is painted again would swallow the tap that is just happening
      drawn = now;
      list.replaceChildren(...rows.map(function (song, index) {
        return CP.song(song, byViewer(song), [
          index > 0 && CP.icon("top", say("Play next"), function () { return first(song.id); }),
          CP.icon("play", say("Play now"), function () { return playNow(song.id); }),
          CP.icon("dots", say("More"), function () { openMenu(song); })]);
      }));
      if (!rows.length) list.append(CP.nothing(say("No requests are waiting. Search for a song above, or let your viewers ask for one.")));
    }

    // ── One song: its sheet ────────────────────────────────────────────────
    const byViewer = function (song) { return line(song.requester && "@" + song.requester, long(song)); };
    const playNow = function (id) { return CP.post("/api/music/play_now", { value: id }); }, first = function (id) { return CP.post("/api/action", { action: "first", id: id }); };
    let paintMenu = function () {};
    function openMenu(song) {
      const id = song.id, about = el("p", "hint");
      /** Does it, and closes the sheet if it is still this one that is open. */
      const act = function (label, run, className, sign, make) {
        return (make || CP.button)(label, async function () { const result = await run(); if (result.success !== false && about.isConnected) CP.unsheet(); return result; }, className, sign);
      };
      const now = act(say("Play now"), function () { return playNow(id); }, "main", "play"), sooner = act(say("Play next"), function () { return first(id); }, "", "top");
      const away = act(say("Remove from queue"), function () { return CP.post("/api/action", { action: "remove", id: id }); }, "", "close");
      const rewind = act(say("Back to the start"), function () { return CP.post("/api/music/seek", { value: 0 }); }, "", "again");
      const never = act(say("Never play this song again"), async function () {
        const result = await CP.post("/api/songs/block", { id: id });
        if (result.success !== false) CP.word(say("Viewers cannot request this song any more."));
        return result;
      }, "bad", "ban", CP.careful);
      about.dir = "auto";
      CP.sheet(song.title, [about].concat(song.is_playing ? [rewind, never] : [now, sooner, away, never]));
      paintMenu = function () {                             // the queue goes on while the sheet is open: nothing moves under the finger, but what would do nothing any more rests
        const one = queue.find(function (other) { return other.id === id; }), plays = Boolean(one && one.is_playing), waits = Boolean(one) && !plays;
        about.textContent = one ? line(plays && say("Playing now"), byViewer(one)) : say("That song is not in the queue any more.");
        now.disabled = away.disabled = !waits; sooner.disabled = !waits || waiting()[0].id === id; rewind.disabled = !plays;
      };
      paintMenu();
    }

    // ── What the viewers see: the two overlays, the chatbot and the design ──
    const LOOKS = [...document.querySelectorAll("#looks [data-look]")].map(function (node) { return [node.dataset.look, node.textContent]; });
    let paintSeen = function () {};
    function openSeen() {
      const watchers = [];
      const save = function (name) { return async function (value) { const result = await CP.post("/api/songs/config", { [name]: value }); if (result.success === false) paintSeen(); return result; }; };
      function lever(name, label, hint) {
        const node = CP.toggle(label, false, save(name), hint);
        watchers.push(function () { node.set(Boolean(settings[name])); });
        return node;
      }
      /** A design by its name. One of an older version, which is not offered any more, stands in the list as long as it is worn. */
      function design(name, label, before) {
        const node = CP.select(label, save(name)), known = (before ? [before] : []).concat(LOOKS);
        node.fill(known);
        watchers.push(function () {
          const now = settings[name];
          if (now === undefined) return;                    // the computer has not answered yet
          if (![...node.children].some(function (option) { return option.value === now; })) node.fill(known.concat([[now, now]]));      // only then: a list that is open would close
          node.value = now;
        });
        return node;
      }
      const same = ["", say("The same as the player")];
      CP.sheet(say("What your viewers see"), [
        CP.part(say("Design"), "paintpot", design("look", say("Design")), el("p", "hint", say("One look for the player, the next songs and the answers. It changes at once, also in OBS."))),
        CP.part(say("Next Songs"), "note", lever("show_next", say("Show it on the stream")), CP.named(say("Design"), design("look_next", say("Design of the next songs"), same))),
        CP.part(say("Song Request Answers"), "check", lever("show_answers", say("Show it on the stream")), CP.named(say("Design"), design("look_answers", say("Design of the answers"), same))),
        CP.part(say("Chatbot"), "bot", lever("answer_added", say("The chatbot confirms a song that was added")), lever("answer", say("The chatbot tells viewers why a request was refused"))),
        el("p", "hint", say("Your viewers see an overlay only if it is in your scene in OBS. Its link is on the computer, under Song Requests.")),
      ], function () { paintSeen = function () {}; });
      paintSeen = function () { watchers.forEach(function (run) { run(); }); };
      paintSeen();
    }

    // ── The search ─────────────────────────────────────────────────────────
    // On YouTube, or in Spotify if its app can be asked. What is found there goes where the streamer is looking: from the requests into
    // the queue of requests, from the view of Spotify into its own.
    const both = function () { return Boolean(spotify.running && spotify.search); };
    const lookIn = function () { return both() && (inSpotify() || CP.kept.songs === "spotify") ? "spotify" : "youtube"; };
    const added = function (result, text) { if (result.success !== false) CP.word(text); return result; };
    async function add(song, now) {
      const there = queue.find(function (one) { return one.video_id === song.video_id; });
      const fields = {};
      FIELDS.forEach(function (name) { if (song[name] !== undefined && song[name] !== null) fields[name] = song[name]; });
      const one = (now && there) || await CP.post("/api/add_manual", fields);      // one that waits already: the computer says so
      if (one.success === false) return one;
      return now ? playNow(one.id) : added(one, say("Added to the queue."));
    }
    function hit(song, from) {
      const track = from === "youtube" || /^spotify:track:/.test(song.video_id);      // a link can lead to an album or a list: Spotify can play it, a queue cannot hold it
      const own = function () { return from === "spotify" && (inSpotify() || !track); };
      return CP.song(song, CP.byWhom(song), [
        CP.icon("play", say("Play now"), CP.slowly(function () { return own() ? CP.post("/api/spotify/start", { value: song.video_id }) : add(song, true); })),
        track && CP.icon("plus", say("Add to the queue"), CP.slowly(async function () { return own() ? added(await CP.post("/api/spotify/queue", { value: song.video_id }), say("Added to the queue in Spotify.")) : add(song, false); }))]);
    }
    let looks = 0;
    async function look(query, from) {
      const mine = ++looks, hits = CP.box("songs", CP.waits()), close = CP.icon("close", say("Close"), function () { looks += 1; go.disabled = false; found.replaceChildren(); field.value = ""; });
      const place = CP.choice([["youtube", "YouTube"], ["spotify", "Spotify"]], from, function (other) {
        if (!inSpotify()) { CP.kept.songs = other; CP.keep(); paint(); }      // in the view of Spotify it is there without being asked
        look(query, other);
      });
      if (/^https?:/i.test(query) && !/spotify/i.test(query)) from = "youtube";      // a link says itself where it leads
      place.set(from);
      found.replaceChildren(both() ? CP.box("head", place, close) : CP.head(say("Results"), close), hits);
      go.disabled = true;
      const result = await CP.post(from === "spotify" ? "/api/spotify/search" : "/api/search", { query: query });
      if (mine !== looks) return;                           // something else was asked for meanwhile
      go.disabled = false;
      if (result.success === false) { hits.replaceChildren(CP.nothing(say(result.error || "That did not work."))); return; }
      hits.replaceChildren(...result.results.slice(0, 12).map(function (song) { return hit(song, from); }));
      if (!result.results.length) hits.append(CP.nothing(say("Nothing found. Try other words or a direct link.")));
    }
    search.addEventListener("submit", function (event) {
      event.preventDefault();
      const query = field.value.trim();
      if (!query) { field.focus(); return; }
      field.blur();
      look(query, lookIn());
    });

    // ── What was played ────────────────────────────────────────────────────
    const when = function (iso) {
      const then = new Date(iso), today = new Date(Date.now());
      return then.toDateString() === today.toDateString() ? CP.clock(iso) : then.toLocaleString(LANG, { year: then.getFullYear() === today.getFullYear() ? undefined : "numeric", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    };
    let played = null;                                      // the sheet, while it is open
    function openPlayed() {
      const words = el("input"), box = CP.box("songs", CP.waits()), form = el("form", "write"), shown = new Set();
      let asked = 0, page = 1, timer = 0;
      words.type = "search"; words.autocomplete = "off"; words.enterKeyHint = "search"; words.placeholder = say("Search title or viewer…"); words.setAttribute("aria-label", say("Search history"));
      const older = CP.button(say("Load more"), async function () {
        const data = await ask(page + 1);
        if (!data || data.success === false) return data;
        page += 1;
        box.append(...take(data));
      }, "small");
      older.hidden = true;
      /** One page of the list, or null if the list was asked for with other words meanwhile. */
      async function ask(number) {
        const mine = asked, data = await CP.get("/api/history?limit=" + PAGE + "&page=" + number + "&search=" + encodeURIComponent(words.value.trim()));
        return mine === asked && box.isConnected ? data : null;
      }
      /** The rows of the songs that are not in the list yet: with every song that is played the pages move on by one. */
      function take(data) {
        older.hidden = page * PAGE >= data.total;
        return data.history.filter(function (song) { return !shown.has(song.id); }).map(function (song) {
          shown.add(song.id);
          return CP.song(song, line(song.requester ? "@" + song.requester : say("You, in Spotify"), when(song.played_at)),
            [CP.icon("again", say("Play again"), CP.slowly(async function () { return added(await CP.post("/api/history/readd", { id: song.id }), say("Added to the queue.")); }))]);
        });
      }
      async function start() {
        clearTimeout(timer);
        asked += 1;
        const data = await ask(1);
        if (!data) return;
        if (data.success === false) { box.replaceChildren(CP.nothing(say(data.error || "That did not work."))); older.hidden = true; return; }
        page = 1; shown.clear();
        box.replaceChildren(...take(data));
        if (!shown.size) box.append(CP.nothing(words.value.trim() ? say("No song found.") : say("No songs have been played yet")));
      }
      /** A song is over: it comes on top, and whoever reads further down keeps their place. */
      async function renew() {
        const data = await ask(1);
        if (!data || data.success === false) return;
        const none = !shown.size, fresh = take(data), body = CP.$("sheet-body"), top = body.scrollTop, low = body.scrollHeight - top;
        if (!fresh.length) return;
        if (none) box.replaceChildren();
        box.prepend(...fresh);
        if (top > 4) body.scrollTop = body.scrollHeight - low;
      }
      words.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(start, 400); });
      form.addEventListener("submit", function (event) { event.preventDefault(); words.blur(); start(); });
      form.append(words);
      CP.sheet(say("Played"), [form, box, older]);
      played = function () { if (box.isConnected) renew(); else played = null; };
      start();
    }

    // ── News ───────────────────────────────────────────────────────────────
    let late = null;                                        // what is told while everything is being asked for is newer than the answer
    const hear = function (take) { return function (data) { const now = seconds(); if (late) late.push(function () { take(data, now); }); take(data, now); }; };
    function takeQueue(data) {
      const before = (current() || {}).id;
      queue = data.queue || []; paused = data.playback_state === "paused";
      paint(); paintList(); paintMenu();
      if (played && before !== (current() || {}).id) played();
    }
    TN.sync(async function () {
      const mine = late = [], data = await CP.get("/api/music"), now = seconds();
      if (mine !== late) return;
      late = null;
      if (!data.success) return;
      settings = data.settings; where = data.where; stuck = data.stuck; left = data.left || 0; spotify = data.spotify; at = data.position; since = spotifySince = now;
      takeQueue(data); paintSeen();
      mine.forEach(function (again) { again(); });
      if (played) played();
    });
    TN.on("queue_update", hear(takeQueue));
    TN.on("music_position", hear(function (data, now) { at = data; since = now; paint(); }));
    TN.on("music_player", hear(function (data) { where = data.where; paint(); }));
    TN.on("music_stuck", hear(function (data) { stuck = data.stuck; paint(); }));
    TN.on("music_left", hear(function (data) { left = data.id; paint(); }));
    TN.on("music_settings", hear(function (data) { settings = data; paint(); paintSeen(); }));
    TN.on("spotify_state", hear(function (data, now) { spotify = data; spotifySince = now; paint(); }));
    TN.on("history_update", function () { if (played) played(); });
    let forget = 0;
    /** A request that was refused. It is said when the area is in sight, and stands at its foot for a while: viewers ask why later. */
    TN.on("song_request_result", function (data) {
      if (data.success || !data.message) return;
      refused.textContent = say("Request by @{0}: {1}", [data.requester, say(data.message)]);
      refused.hidden = false;
      clearTimeout(forget);
      forget = setTimeout(function () { refused.hidden = true; }, REMEMBERED);
      if (area.open && !document.hidden) CP.word(refused.textContent, true);
    });
    CP.every(tick);
    paint(); paintList();
  });
})();
