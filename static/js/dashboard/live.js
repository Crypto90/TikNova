/* Live tab: connection, this stream's numbers with the viewers behind them, activity, chat, test events. The music is in music.js. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt, avatar } = TN;
  const FEED_LIMIT = 80, NOISY = 40;               // rows in a list, and how many likes and joins beside them: those never push out a gift
  const TAPPING = 120, JOINING = 60;               // seconds without a like, or without anybody joining, after which the next one gets a new row (tiknova/state.py knows the first one, too)
  const KINDS = {
    follow: ["fa-heart", "text-cyan-400", function () { return TN.t("followed"); }],
    gift: ["fa-gift", "text-amber-400", function (e, gift) { return e.to_guest ? TN.t("sent {0} to {1}", [gift, e.to_guest.nickname]) : TN.t("sent {0}", [gift]); }],
    share: ["fa-share", "text-violet-400", function () { return TN.t("shared the stream"); }],
    subscribe: ["fa-star", "text-yellow-300", function () { return TN.t("subscribed"); }],
    wheel: ["fa-dharmachakra", "text-teal-400", function (e) { return TN.t("wheel landed on {0}", [e.label]); }],
  };

  // ── The numbers, each with the viewer who did most for it ────────────────
  const span = function (seconds) { const minutes = Math.floor((seconds || 0) / 60); return minutes < 60 ? TN.t("{0} min", [minutes]) : Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + " h"; };
  const RANKS = ["coins", "likes", "messages", "shares", "time"];
  const shown = {};
  function best(name, content) { const next = content || html``; if (shown[name] !== next.value) { shown[name] = next.value; setHTML('#live-stats [data-best="' + name + '"]', next); } }
  function paintStats(stats) {
    $$("#live-stats [data-stat]").forEach(function (node) { node.textContent = fmt.num(stats[node.dataset.stat]); });
    const leaders = stats.leaders || {};
    followers = stats.followers;
    if (!followers) best("followers", null);
    if (!stats.gifts) best("gifts", null);
    RANKS.forEach(function (kind) {
      const who = leaders[kind];
      best(kind, who ? html`${avatar(who.avatar_url, who.nickname, 16)}<b data-notranslate dir="auto">${who.nickname}</b>${kind === "time" ? "" : html`<span class="shrink-0" data-notranslate>${fmt.num(who.value)}</span>`}` : null);
    });
    $("#live-stats [data-longest]").textContent = leaders.time ? span(leaders.time.value) : "–";
    const here = stats.here || { count: 0, faces: [] };
    best("viewers", here.count ? html`<span class="lv-faces">${here.faces.map(function (who) { return avatar(who.avatar_url, who.nickname, 16); })}</span>${here.count > here.faces.length ? html`<span data-notranslate>+${here.count - here.faces.length}</span>` : ""}` : null);
    if (rank && !$("#top-modal").classList.contains("hidden")) refreshRank();
  }
  function paintGift(gifts) {
    const top = gifts && gifts.top_gift;
    best("gifts", top ? html`<span class="lv-gift" data-notranslate>${top.gift}</span><b data-notranslate dir="auto">${top.nickname || top.username}</b>` : null);
  }
  let followers = 0;
  function paintFollower(lastx) {
    const last = followers && lastx ? lastx.follower : null;       // it is remembered from the last stream, the count is not
    best("followers", last ? html`${avatar(last.avatar_url, last.nickname || last.username, 16)}<b data-notranslate dir="auto">${last.nickname || last.username}</b>` : null);
  }

  // ── The match ────────────────────────────────────────────────────────────
  let match = null, matchAt = 0, matchTimer = null, matchNews = 0;      // what the server said last, and when; the timer that runs only while there is a match; how often something came
  const painted = {};
  const ENDS = { won: function () { return TN.t("You won"); }, lost: function () { return TN.t("You lost"); }, draw: function () { return TN.t("A draw"); } };
  const playing = function (who) { return who.name || TN.t("Opponent"); };       // whose name nobody told
  const score = function (side) { return side.points === null ? "–" : fmt.num(side.points); };
  function matchPart(name, content) {
    const next = content || html``;
    if (painted[name] !== next.value) { painted[name] = next.value; setHTML('#live-match [data-match="' + name + '"]', next); }
  }
  function matchSide(side, rest) {                 // rest: when everybody plays against everybody, the others and their points take the place of the helpers
    const more = side.people.length - 1, list = rest.length ? rest.slice(0, 2).map(function (other) { return [other.people.map(playing).join(" & "), " " + score(other)]; }) : side.helpers.map(function (who) { return [who.name, ""]; });
    if (rest.length > 2) list.push(["", "+" + (rest.length - 2)]);
    return html`<span class="lv-faces">${side.people.map(function (who) { return avatar(who.avatar_url, playing(who), 40); })}</span>
      <div class="mk-text"><div class="mk-names ${more > 1 ? "many" : ""}" data-notranslate>${side.people.map(function (who, index) { return html`${index ? html`<span>&amp;</span>` : ""}<b dir="auto">${playing(who)}</b>`; })}${more > 1 ? html`<em>+${more}</em>` : ""}</div>
      <div class="mk-helpers" data-notranslate>${rest.length ? "" : html`<span class="lv-faces">${side.helpers.map(function (who) { return avatar(who.avatar_url, who.name, 18); })}</span>`}<span class="mk-list ${rest.length ? "rest" : ""}">${list.map(function (one, index) { return html`<span><bdi>${one[0]}</bdi><i>${one[1]}</i><i class="mk-comma">${index === list.length - 1 ? "" : rest.length ? " · " : ", "}</i></span>`; })}</span></div></div>`;
  }
  /** The server says how much time is left; in between the page counts. */
  function paintClock() {
    const gone = (performance.now() - matchAt) / 1000, bonus = match.bonus, at = function (seconds) { return fmt.duration(Math.ceil(Math.max(0, seconds - gone))); };
    matchPart("clock", match.over ? html`${match.result ? ENDS[match.result]() : ""}` : match.left === null ? null : html`${at(Math.min(match.left, match.most + gone))}`);
    matchPart("note", match.over ? html`${TN.t("The match is over")}` : !bonus ? (match.left === null ? html`${TN.t("Match")}` : null)
      : html`<em data-notranslate><i class="fa-solid fa-bolt"></i> ${"in" in bonus ? TN.t("x{0} in {1}", [bonus.times, at(bonus.in)]) : TN.t("x{0} for {1}", [bonus.times, at(bonus.for)])}</em>`);
  }
  function paintMatch(now) {
    matchNews++;
    match = now && now.sides ? now : null;
    matchAt = performance.now();
    $("#live-match").classList.toggle("hidden", !match);
    clearInterval(matchTimer);
    if (!match) return;
    matchTimer = setInterval(paintClock, 250);
    $("#live-match .mk-clock").classList.toggle("over", match.over);
    const [ours, theirs, ...rest] = match.sides, bar = $("#live-match .mk-bar"), played = match.sides.some(function (side) { return side.points; });
    matchPart("ours", matchSide(ours, [])); matchPart("ourPoints", html`${score(ours)}`);
    matchPart("theirs", matchSide(theirs, rest)); matchPart("theirPoints", html`${score(theirs)}`);
    if (bar.children.length !== match.sides.length) setHTML(bar, html`${match.sides.map(function () { return html`<i></i>`; })}`);
    match.sides.forEach(function (side, index) { bar.children[index].style.flexGrow = played ? side.points || 0 : 1; });
    paintClock();
  }

  const did = function (sign) {
    return { chat: TN.t("wrote"), emote: TN.t("wrote"), gift: TN.t("sent a gift"), like: TN.t("liked"), follow: TN.t("followed"), share: TN.t("shared the stream"), subscribe: TN.t("subscribed"), join: TN.t("joined") }[sign] || TN.t("was active");
  };
  function lastSign(who) {
    if (who.ago === null) return TN.t("in TikTok's own viewer list");
    return did(who.sign) + " · " + (who.ago < 60 ? TN.t("just now") : TN.t("{0} min ago", [Math.floor(who.ago / 60)]));
  }

  /** The names of the numbers are longer in some languages: a little smaller instead of cut off. */
  function fitLabels() {
    $$("#live-stats .tn-stat-label").forEach(function (label) {
      label.style.fontSize = "";
      if (label.clientWidth && label.scrollWidth > label.clientWidth) label.style.fontSize = Math.max(9, 11.4 * label.clientWidth / label.scrollWidth) + "px";
    });
  }
  window.addEventListener("resize", TN.debounce(fitLabels, 150));
  /** The filter over the Activity list shows its words when there is room for them: first those of the choice, then those of the two switches. */
  function fitFilter() {
    const line = $(".lv-filter"), noise = $("#live-noise"), away = noise.classList.contains("hidden"), wide = function (node) { return node.getBoundingClientRect().width; };
    if (!wide(line)) return;                               // another tab is open
    const fits = function (which) { line.dataset.words = which; return wide($("#live-kinds")) + wide(noise) + 6 <= wide(line); };      // 6: the gap between the two
    noise.classList.remove("hidden");                      // the switches come and go with the choice, the words must not
    if (!fits("all") && !fits("kinds")) line.dataset.words = "";
    noise.classList.toggle("hidden", away);
  }

  // ── The ranking behind a number ──────────────────────────────────────────
  let rank = "";
  async function loadRank() {
    const data = await api("/api/stats/top?limit=" + (rank === "here" ? 200 : 30) + "&by=" + rank, { quiet: true });
    if (data.by !== rank) return;
    const now = rank === "here";
    $("#top-summary").textContent = !now ? "" : data.total > data.known ? TN.t("{0} are watching, {1} of them are known by name. The others watch silently.", [fmt.num(data.total), fmt.num(data.known)])
      : TN.t("{0} are here and known by name.", [fmt.num(data.known)]);
    $("#top-summary").classList.toggle("hidden", !now);
    $$("#top-tabs button").forEach(function (tab) { tab.classList.toggle("active", tab.dataset.by === rank); tab.setAttribute("aria-pressed", String(tab.dataset.by === rank)); });
    $$("#top-table [data-col]").forEach(function (cell) { cell.classList.toggle("text-white", cell.dataset.col === rank); });
    const row = function (who, index, under) {
      const cell = function (kind) { return html`<td class="text-right tabular-nums ${kind === rank ? "font-bold text-white" : "text-gray-400"}" data-notranslate>${kind === "time" ? span(who.time) : fmt.num(who[kind])}</td>`; };
      return html`<tr><td class="w-10 text-gray-500 font-bold">${index === null ? "" : index + 1}</td><td><div class="flex items-center gap-2 min-w-0">${avatar(who.avatar_url, who.nickname, 28)}<b class="text-white truncate max-w-[180px]" data-notranslate dir="auto">${who.nickname}</b>
        <span class="tn-badge shrink-0 ${who.new ? "bg-brand-500/20 text-brand-300" : ""}">${who.new ? TN.t("new") : TN.t("regular")}</span></div>
        ${under ? html`<div class="text-xs text-gray-400 mt-0.5 pl-9">${under}</div>` : ""}</td>${RANKS.map(cell)}</tr>`;
    };
    setHTML("#top-rows", html`${data.viewers.map(function (who, index) { return row(who, index, now ? lastSign(who) : ""); })}`);
    // Who went quiet, folded away: they may have left or just watch.
    const recent = now ? data.recent : [];
    $("#top-recent-head").classList.toggle("hidden", !recent.length);
    $("#top-recent-count").textContent = recent.length;
    $("#top-recent-rows").classList.toggle("hidden", !recent.length || $("#top-recent").getAttribute("aria-expanded") !== "true");
    setHTML("#top-recent-rows", html`${recent.map(function (who) { return row(who, null, TN.t("last seen {0} min ago", [Math.max(1, Math.floor(who.ago / 60))])); })}`);
    const nobody = !data.viewers.length && !recent.length;
    $("#top-empty").classList.toggle("hidden", !nobody);
    $("#top-table").classList.toggle("hidden", nobody);
  }
  let rankTimer = null;                                       // not a debounce: in a busy stream the numbers change every second
  function refreshRank() { if (!rankTimer) rankTimer = setTimeout(function () { rankTimer = null; loadRank().catch(function () {}); }, 1500); }
  TN.on("live.recent", function (button) {
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    $("#top-recent-rows").classList.toggle("hidden", !open);
  });
  TN.on("live.top", function (tile) { rank = tile.dataset.by; TN.modal.open("top-modal"); return loadRank(); });

  // ── Every gift of this stream, and who followed in it ─────────────────────
  let gave = null, giftView = "each", giftsAsked = 0, giftsTimer = null;
  const giftPicture = function (link, px) {
    return link ? html`<img src="${link}" alt="" class="object-contain shrink-0" style="width:${px}px;height:${px}px" data-gift-picture loading="lazy">` : html`<i class="fa-solid fa-gift text-amber-400 text-center shrink-0" style="width:${px}px"></i>`;
  };
  document.addEventListener("error", function (event) {      // TikTok's links to pictures end some day
    const image = event.target;
    if (image.tagName !== "IMG" || !image.hasAttribute("data-gift-picture")) return;
    const sign = document.createElement("i");
    sign.className = "fa-solid fa-gift text-amber-400 text-center shrink-0";
    sign.style.width = image.style.width;
    sign.setAttribute("data-gift-picture", "");             // the same room as the picture had
    image.replaceWith(sign);
  }, true);
  const whoCell = function (who) { return html`<div class="flex items-center gap-2 min-w-0">${avatar(who.avatar_url, who.nickname, 26)}<b class="text-white truncate" title="${who.nickname}" data-own-title data-who data-notranslate dir="auto">${who.nickname}</b></div>`; };
  const numberCell = function (value) { return html`<td class="text-right tabular-nums" data-notranslate>${fmt.num(value)}</td>`; };
  const GIFT_ROWS = {
    each(one) {
      const to = one.to_guest ? html`<div class="text-xs text-gray-400" data-notranslate>${TN.t("to {0}", [one.to_guest.nickname])}</div>` : "";
      const left = one.counted ? "" : html`<span class="tn-badge" title="It went to a guest while gifts for guests were not counted (Settings).">${TN.t("not counted")}</span>`;
      return html`<tr class="${one.counted ? "" : "opacity-60"}"><td class="text-gray-400 whitespace-nowrap" data-notranslate>${fmt.clock(one.created_at)}</td><td>${whoCell(one)}</td>
        <td><div class="flex items-center gap-2">${giftPicture(one.image_url, 26)}<div class="min-w-0"><span class="text-white" data-notranslate>${one.gift}</span> ${left}${to}</div></div></td>${numberCell(one.count)}${numberCell(one.coins)}</tr>`;
    },
    by_viewer(who) {
      const more = who.gifts.length - 12;
      return html`<tr><td>${whoCell(who)}</td>${numberCell(who.count)}${numberCell(who.coins)}<td><div class="flex flex-wrap items-center gap-x-3 gap-y-1">${who.gifts.slice(0, 12).map(function (one) {
        return html`<span class="inline-flex items-center gap-1 tabular-nums" title="${one.gift}" data-own-title data-notranslate>${giftPicture(one.image_url, 22)}${fmt.num(one.count)}</span>`; })}${more > 0 ? html`<span class="text-gray-400" data-notranslate>+${more}</span>` : ""}</div></td></tr>`;
    },
    by_gift(one) {
      return html`<tr><td><div class="flex items-center gap-2">${giftPicture(one.image_url, 30)}<div class="min-w-0"><b class="text-white" data-notranslate>${one.gift}</b><div class="lv-price text-xs text-gray-400 tabular-nums whitespace-nowrap" title="${TN.t("Coins each")}" data-notranslate><i class="fa-solid fa-coins"></i> ${fmt.num(one.price)}</div></div></div></td>${numberCell(one.price)}${numberCell(one.count)}${numberCell(one.coins)}
        <td><div class="flex items-center gap-2 min-w-0">${whoCell(one.from)}<span class="text-gray-400 tabular-nums shrink-0" data-notranslate>${fmt.num(one.from.count)}×</span></div></td></tr>`;
    },
  };
  function paintGifts() {
    const rows = gave[giftView], all = { each: gave.entries, by_viewer: gave.viewers, by_gift: gave.kinds }[giftView], box = $("#gifts-modal-list"), read = box.scrollTop, high = box.scrollHeight;
    $("#gifts-modal-sum").textContent = [TN.count(gave.gifts, "{0} gift", "{0} gifts"), TN.count(gave.coins, "{0} coin", "{0} coins"), TN.count(gave.viewers, "from {0} viewer", "from {0} viewers")].join(" · ");
    $$("#gifts-modal-tabs button").forEach(function (tab) { tab.classList.toggle("active", tab.dataset.view === giftView); tab.setAttribute("aria-pressed", String(tab.dataset.view === giftView)); });
    $$("[data-gifts]", box).forEach(function (table) {
      const open = table.dataset.gifts === giftView;
      table.classList.toggle("hidden", !open || !rows.length);
      setHTML($("tbody", table), open ? html`${rows.map(GIFT_ROWS[giftView])}` : html``);
    });
    $("#gifts-modal-empty").textContent = gave.entries ? "None of these gifts counted: they went to guests." : "No gifts yet. They appear here while you are live.";
    $("#gifts-modal-empty").classList.toggle("hidden", rows.length > 0);
    $("#gifts-modal-more").textContent = TN.t("{0} of {1} are listed. The numbers at the top count all of them.", [fmt.num(rows.length), fmt.num(all)]);
    $("#gifts-modal-more").classList.toggle("hidden", all <= rows.length);
    if (read > 0 && giftView === "each") box.scrollTop = read + box.scrollHeight - high;      // whoever reads further down keeps their place
  }
  async function loadGifts(quiet) {
    const mine = ++giftsAsked, data = await api("/api/stats/gifts", { quiet: quiet });
    if (mine !== giftsAsked) return;
    gave = data;
    paintGifts();
  }
  /** Something was given: an open list follows, not with every single gift of a busy stream. */
  function refreshGifts() {
    if (giftsTimer || $("#gifts-modal").classList.contains("hidden")) return;
    giftsTimer = setTimeout(function () { giftsTimer = null; loadGifts(true).catch(function () {}); }, 1500);
  }
  TN.on("live.gifts", async function () { giftView = "each"; await loadGifts(false); TN.modal.open("gifts-modal"); $("#gifts-modal-list").scrollTop = 0; });
  TN.on("live.giftView", function (tab) { giftView = tab.dataset.view; paintGifts(); $("#gifts-modal-list").scrollTop = 0; });
  TN.on("live.followers", async function () {
    const data = await api("/api/stats/followers");
    const rows = data.viewers.map(function (who) {
      return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg odd:bg-gray-800/40">${avatar(who.avatar_url, who.nickname, 28)}<b class="text-white truncate min-w-0" data-notranslate dir="auto">${who.nickname}</b>
        <span class="text-gray-500 truncate min-w-0" data-notranslate>@${who.username}</span><span class="ml-auto shrink-0 text-xs text-gray-400" data-notranslate>${fmt.clock(who.created_at)}</span></div>`;
    });
    TN.showList("New followers of this stream", data.total > rows.length ? TN.t("The latest {0} of {1} are listed.", [fmt.num(rows.length), fmt.num(data.total)]) : "The newest first, with the time.", rows, "Nobody yet. The list fills up while you are live.");
  });

  // ── Activity ─────────────────────────────────────────────────────────────
  // Two lists: #live-feed holds everything and goes on behind the other one, #live-kind holds one kind while the streamer has chosen it.
  // Likes and joins are many, so they are counted in rows that stay where they are. If there are too many of these, the one goes in which
  // nothing has happened for the longest time (data-last), not the one that stands highest: that is often who taps the most.
  const feedBox = $("#live-feed"), kindBox = $("#live-kind");
  const noisy = function (node) { return node.dataset.type === "like" || node.dataset.type === "join"; };
  const hides = function (node) { return (node.dataset.type === "like" && !view.likes) || (node.dataset.type === "join" && !view.joins); };
  const over = function (rows, most) { return rows.slice(0, Math.max(0, rows.length - most)); };
  const feed = TN.gather("#live-feed", { keep: FEED_LIMIT + NOISY, added: paintEmpty, extra(box) {
    const all = Array.from(box.children), many = all.filter(noisy).sort(function (a, b) { return a.dataset.last - b.dataset.last; });
    const seen = many.filter(function (node) { return !hides(node); }), unseen = many.filter(hides);      // what is hidden takes no room from what is shown
    return over(seen, NOISY).concat(over(unseen, NOISY), over(all.filter(function (node) { return !noisy(node); }), FEED_LIMIT));
  } });
  const chosen = TN.gather("#live-kind", { keep: FEED_LIMIT, added: paintEmpty });
  let filter = "all", asked = 0, answered = false;         // which kind is shown, and whether the server has said what there is of it
  let view = { likes: true, joins: true };                 // the server remembers these two, for every window
  const secondsOf = function (e) { return e.at || Date.now() / 1000; };
  const clockOf = function (at) { return fmt.clock(new Date(at * 1000).toISOString()); };
  const toEnd = function (box) { box.scrollTop = box.scrollHeight; };

  function paintEmpty() {
    $("#live-feed-empty").classList.toggle("hidden", filter !== "all" || !Array.from(feedBox.children).every(hides));
    $("#live-kind-empty").classList.toggle("hidden", filter === "all" || !answered || kindBox.children.length > 0);
    $("#live-chat-empty").classList.toggle("hidden", words !== "" || chatBox.children.length > 0);
  }
  const symbol = function (icon, colour) { return html`<i class="fa-solid ${icon} ${colour} w-4 text-center shrink-0"></i>`; };
  const timeCell = function (time) { return html`<span class="lv-at ml-auto text-[11px] text-gray-400 shrink-0" data-notranslate>${time}</span>`; };
  /** What somebody gave, in its parts: a narrow list leaves out the words around the gift. */
  const giftWords = function (around, what) { return html`<span class="lv-verb">${around[0]}</span>${what}<span class="lv-verb">${around[1]}</span>`; };
  /** A row of the list: a picture of what happened, who it was, what they did (as text, and in parts if it has some), and what stands at its end. */
  function feedLine(type, key, at, front, who, does, end, parts) {
    const name = who.nickname || who.username || "TikNova", time = clockOf(at);
    return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg tn-fade ${type === "gift" ? "lv-given" : "hover:bg-gray-800/60"}" title="${time}" data-type="${type}" data-key="${key}" data-last="${at}">
      ${front}${avatar(who.avatar_url, name, 26)}
      <span class="text-sm min-w-0 truncate" title="${name + " " + does}" data-own-title data-line data-notranslate><b class="text-white"><bdi>${name}</bdi></b> <span class="text-gray-400" data-does>${parts || does}</span></span>
      ${end || ""}${timeCell(time)}</div>`;
  }
  function feedRow(e) {
    const look = KINDS[e.type];
    if (!look) return null;
    const at = secondsOf(e), gift = e.type === "gift", what = (e.count > 1 ? fmt.num(e.count) + "× " : "") + e.gift;
    const coins = gift && e.diamonds_total ? html`<span class="lv-coins" title="${TN.count(e.diamonds_total, "{0} coin", "{0} coins")}" data-notranslate><i class="fa-solid fa-coins"></i> ${fmt.num(e.diamonds_total)}</span>` : "";
    return feedLine(e.type, [e.type, e.username, e.gift || e.label, e.gift && e.count, clockOf(at)].join("|"), at, gift && e.gift_image ? giftPicture(e.gift_image, 26) : symbol(look[0], look[1]), e, look[2](e, what), coins, gift && giftWords(look[2](e, "\n").split("\n"), what));
  }
  /** An event as it stands in the log, in the shape in which it arrived when it happened. */
  const fromLog = function (e) {
    return { type: e.type, username: e.username, nickname: e.nickname, avatar_url: e.avatar_url, at: Date.parse(e.created_at) / 1000,
      gift: e.data.gift, gift_image: e.data.gift_image, count: e.data.repeat_count, diamonds_total: (e.data.diamonds || 0) * (e.data.repeat_count || 1), to_guest: e.data.to_guest, label: e.data.label };
  };

  // ── Likes and joins ──────────────────────────────────────────────────────
  // One row for a viewer who taps, with all their likes of this stream, and one for people who join one after the other.
  const taps = new Map();                                  // viewer -> when their last like came, and how many there are
  const tapped = new Map(), came = [];                     // what the list does not show yet: likes come many times a second, so they are collected for a moment
  let counting = null, filling = 0;                        // filling: the server is being asked for the whole list, and until it answers they wait
  let run = null, runs = 0;                                // the joins that are counted together at the moment: { key, began, at, people }
  const liked = function (total) { return TN.count(total, "sent {0} like so far", "sent {0} likes so far"); };
  const inShort = function (total) { return TN.count(total, "{0} like", "{0} likes"); };      // at the end of the row, where there is no room for the sentence
  const likeLine = function (who, total, at) { return feedLine("like", "like|" + who.username, at, symbol("fa-thumbs-up", "text-rose-400"), who, liked(total), html`<span class="lv-total" data-notranslate>${inShort(total)}</span>`); };
  function noise(e) {
    if (e.type === "like") tapped.set(e.username, e); else came.push(e);
    if (!counting && !filling) counting = setTimeout(countUp, 250);
  }
  function countUp() {
    clearTimeout(counting); counting = null;
    if (filling || !(tapped.size || came.length)) return;
    feed.flush();
    const rows = new Map(Array.from(feedBox.children).filter(noisy).map(function (node) { return [node.dataset.key, node]; }));
    let latest = 0;
    tapped.forEach(function (e) { latest = Math.max(latest, secondsOf(e)); });
    const rivals = Array.from(rows.values()).filter(function (node) { return hides(node) === !view.likes && latest - node.dataset.last <= TAPPING; });
    let room = NOISY - rivals.length;                      // places that are free, or held by a row in which nothing happens any more
    tapped.forEach(function (e, username) {
      const before = taps.get(username), node = rows.get("like|" + username), at = secondsOf(e), total = e.user_likes_after || e.count;
      if (before && at < before.at) return;                // the server's list was newer
      taps.set(username, { at: at, total: total });
      const still = before && at - before.at <= TAPPING;
      if (still && node) { countOn(node, e.nickname || username, total, at); return; }      // still tapping: the row counts up where it stands
      if (still && room <= 0) return;                      // it had to make room for others, and comes back when there is some: more than forty who tap at once would drive each other round the list
      if (node) node.remove();
      feed.add(likeLine(e, total, at));
      room--;
    });
    tapped.clear();
    if (taps.size > 1000) taps.forEach(function (one, username) { if (Date.now() / 1000 - one.at > TAPPING) taps.delete(username); });
    const changed = new Set();
    came.splice(0).forEach(function (e) {
      const at = secondsOf(e);
      if (!run || runIsOver(at, rows.get(run.key))) run = { key: "join|" + (++runs), began: at, people: new Map() };
      run.at = at;
      run.people.delete(e.username);                       // whoever comes in again is the latest
      run.people.set(e.username, { name: e.nickname || e.username, avatar_url: e.avatar_url });
      changed.add(run);
    });
    changed.forEach(function (one) {
      const node = rows.get(one.key);
      if (node) { setHTML(node, joinInside(one)); node.title = clockOf(one.at); node.dataset.last = one.at; } else feed.add(joinLine(one));
    });
    feed.flush();
  }
  /** Whether the next who joins begins a new row: after a break, and in a busy stream after a minute as well, once other things stand under
      the row. It would scroll out of view and go on counting there, and nobody would see who comes in. */
  function runIsOver(at, node) {
    const lasted = at - run.began;
    return at - run.at > JOINING || lasted > 5 * JOINING || (lasted > JOINING && Boolean(!node || node.nextElementSibling));
  }
  function countOn(node, name, total, at) {
    $("[data-line]", node).title = name + " " + liked(total);
    $("[data-does]", node).textContent = liked(total);
    $(".lv-total", node).textContent = inShort(total);
    node.title = $(".lv-at", node).textContent = clockOf(at);
    node.dataset.last = at;
  }
  /** The latest who joined by name, the others as a number, and the names of the latest fifty in the tooltip. */
  function joinInside(one) {
    const people = Array.from(one.people.values()).reverse(), last = people[0];
    const does = people.length > 1 ? TN.count(people.length - 1, "{1} and {0} other joined", "{1} and {0} others joined").split("{1}") : ["", " " + TN.t("joined")];
    const names = people.slice(0, 50).map(function (who) { return who.name; }).join(", ") + (people.length > 50 ? ", …" : "");
    return html`${symbol("fa-right-to-bracket", "text-emerald-400")}${avatar(last.avatar_url, last.name, 26)}
      <span class="text-sm min-w-0 truncate text-gray-400" title="${names}" data-own-title data-notranslate>${does[0]}<b class="text-white"><bdi>${last.name}</bdi></b>${does[1]}</span>${timeCell(clockOf(one.at))}`;
  }
  const joinLine = function (one) { return html`<div class="flex items-center gap-3 px-2 py-1.5 rounded-lg tn-fade hover:bg-gray-800/60" title="${clockOf(one.at)}" data-type="join" data-key="${one.key}" data-last="${one.at}">${joinInside(one)}</div>`; };

  // ── What the list shows ──────────────────────────────────────────────────
  function paintFilter() {
    $$("#live-kinds button").forEach(function (button) { button.classList.toggle("active", button.dataset.kind === filter); button.setAttribute("aria-pressed", String(button.dataset.kind === filter)); });
    $("#live-noise").classList.toggle("hidden", filter !== "all");      // beside "Gifts" they would change nothing
    const press = { likes: view.likes ? TN.t("Hide likes") : TN.t("Show likes"), joins: view.joins ? TN.t("Hide who joined") : TN.t("Show who joined") };      // they look like two more kinds to choose, so they say what a press does
    $$("#live-noise button").forEach(function (button) { button.setAttribute("aria-pressed", String(view[button.dataset.noise])); button.title = press[button.dataset.noise]; });
    feedBox.classList.toggle("hidden", filter !== "all"); kindBox.classList.toggle("hidden", filter === "all");
    feedBox.classList.toggle("no-likes", !view.likes); feedBox.classList.toggle("no-joins", !view.joins);
    paintEmpty();
  }
  function paintView(next) {
    if (next.likes === view.likes && next.joins === view.joins) return;
    const end = feedBox.scrollHeight - feedBox.scrollTop - feedBox.clientHeight < 80;
    view = next;
    paintFilter();
    if (end) toEnd(feedBox);
  }
  /** One kind on its own reaches further back than the list of everything. */
  async function loadKind() {
    const mine = ++asked;
    chosen.mark();
    const data = await api("/api/events?live=1&type=" + filter + "&limit=" + FEED_LIMIT);
    if (mine !== asked) return;                            // another kind was chosen meanwhile, or the list was cleared
    chosen.fill(html`${data.events.reverse().map(function (e) { return feedRow(fromLog(e)); })}`);
    answered = true;
    paintEmpty();
  }
  TN.on("live.kind", function (button) {
    if (button.dataset.kind === filter) return null;
    filter = button.dataset.kind; asked++; answered = false;
    chosen.clear();
    paintFilter();
    if (filter !== "all") return loadKind();
    toEnd(feedBox);
    return null;
  });
  TN.on("live.noise", async function (button) {
    const change = {};
    change[button.dataset.noise] = !view[button.dataset.noise];
    paintView((await post("/api/live/view", change)).view);
  });

  // ── Chat, and the search in it ───────────────────────────────────────────
  // What is found stands in a list of its own (#live-found), so the chat goes on behind it and is there when the search closes.
  const chatBox = $("#live-chat"), foundBox = $("#live-found"), wordField = $("#live-words");
  const said = TN.gather("#live-chat", { keep: FEED_LIMIT, added: paintEmpty }), found = TN.gather("#live-found", { keep: 200, reading: 1000 });
  let words = "", looked = 0, looking = false, hits = 0;   // words: what is searched for, "" while there is no search; looking: the server has not answered yet
  const searching = function () { return $("#live-look").getAttribute("aria-expanded") === "true"; };
  /** A found message may be of another stream, so it says when it was written. */
  const written = function (iso) { return new Date(iso).toDateString() === new Date().toDateString() ? fmt.clock(iso) : fmt.date(iso); };
  function chatRow(m, when) {
    const name = m.nickname || m.username;
    const badge = m.bot ? "bot" : m.roles && m.roles.moderator && !ART.wears(m.badges, "moderator") ? "shield" : m.roles && m.roles.subscriber && !ART.wears(m.badges, "subscriber") ? "star" : "";
    return html`<div class="relative flex items-start gap-3 px-2 py-1.5 rounded-lg hover:bg-gray-800/60 tn-fade" data-key="${m.id || ""}" data-chat-id="${m.bot ? "" : m.id || ""}" data-user="${m.bot ? "" : m.username || ""}" data-name="${name}" data-language="${m.language || ""}">
      ${avatar(m.avatar_url, name, 26)}
      <div class="text-sm min-w-0 flex-1 break-words" data-chat-body><b class="${m.bot ? "text-brand-300" : m.is_command ? "text-pink-400" : "text-white"} inline-flex items-center gap-1 align-middle max-w-full [overflow-wrap:anywhere]">${badge ? raw(ART.svg(badge, 14)) : ""}<span class="[overflow-wrap:anywhere]">${raw(ART.badges(m.badges, "left", TN.t))}<bdi>${name}</bdi>${raw(ART.badges(m.badges, "right", TN.t))}</span></b>${when ? html` <span class="text-[11px] text-gray-400 whitespace-nowrap" data-notranslate>${when}</span>` : ""}
      <span class="text-gray-300" dir="auto" data-chat-text>${m.message}</span>${m.translated ? TN.translation.line(m.translated, m.language) : ""}</div>
      ${m.bot ? "" : TN.moderation.tools()}${m.bot || m.is_command ? "" : TN.translation.arrow()}</div>`;
  }
  function paintFound() {
    $("#live-found-count").classList.toggle("hidden", !words);
    $("#live-found-count").textContent = !hits ? TN.t("No messages found") : hits > foundBox.children.length ? TN.t("{0} messages found, the newest {1} are listed.", [fmt.num(hits), fmt.num(foundBox.children.length)])
      : TN.count(hits, "{0} message found", "{0} messages found");
  }
  /** Look through everything that was ever written. The newest hits stand at the end, as in the chat. */
  async function searchFor(text) {
    const mine = ++looked;
    if (!text) { showChat(); return; }
    found.mark();
    words = text; looking = true;
    let data;
    try { data = await api("/api/chat?search=" + encodeURIComponent(text) + "&limit=100"); }
    catch (error) { if (mine === looked) showChat(); throw error; }
    if (mine !== looked) return;                           // an older search that took longer than the one after it, or the search was closed
    looking = false;
    foundBox.classList.remove("hidden"); chatBox.classList.add("hidden");
    found.fill(html`${data.messages.reverse().map(function (m) { return chatRow(Object.assign({ bot: m.username === "TikNova" }, m), written(m.created_at)); })}`);
    hits = data.total + foundBox.children.length - data.messages.length;      // with those that came while the server was looking
    paintFound();
    paintEmpty();
  }
  function showChat() {
    words = ""; hits = 0; looking = false;
    found.clear();
    foundBox.classList.add("hidden"); chatBox.classList.remove("hidden");
    paintFound();
    paintEmpty();
    toEnd(chatBox);
  }
  function openSearch(open) {
    looked++;
    $("#live-look-line").classList.toggle("hidden", !open);
    $("#live-look").setAttribute("aria-expanded", String(open));
    $("#live-chat-clear").classList.toggle("hidden", open);      // it empties the chat, which is not what is shown now
    wordField.value = "";
    showChat();
    (open ? wordField : $("#live-look")).focus();
  }
  TN.on("live.search", function () { openSearch(!searching()); });
  TN.on("live.searchEnd", function () { openSearch(false); });
  TN.on("live.look", TN.debounce(function () { if (searching()) searchFor(wordField.value.trim()).catch(function () {}); }, 300));      // the reason was shown
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || !searching() || event.isComposing || $(".tn-modal:not(.hidden)")) return;
    const at = event.target, near = chatBox.parentElement.contains(at) && !at.closest("[data-answer-bar]"), nowhere = at === document.body || at === $("#main-content");
    if (!near && (!nowhere || $("#music").classList.contains("open"))) return;      // it belongs to something else that is open
    openSearch(false);
    event.stopImmediatePropagation();
  });
  function heard(m) {
    said.add(chatRow(m));
    const sought = words.toLowerCase();
    if (!words || ![m.username, m.nickname, m.message, m.translated].some(function (text) { return text && text.toLowerCase().includes(sought); })) return;
    found.add(chatRow(m, written(m.created_at || new Date().toISOString())));
    if (looking) return;                                   // counted with the answer
    found.flush();
    hits++;
    paintFound();
  }

  function paintState() {
    const status = TN.status;
    const labels = { connected: "Connected", paused: "Paused", connecting: "Connecting…", offline: "Offline", error: "Problem", idle: "Not connected" };
    const badge = $("#live-state");
    badge.textContent = labels[status.state] || status.state;
    badge.className = "tn-badge " + (status.state === "connected" ? "bg-emerald-500/20 text-emerald-300" : status.state === "error" ? "bg-red-500/20 text-red-300" : status.state === "paused" ? "bg-amber-500/20 text-amber-300" : "");
    const active = status.state === "connected" || status.state === "paused" || status.state === "connecting" || status.state === "offline";
    $("#live-connect").classList.toggle("hidden", active || !status.username);
    $("#live-disconnect").classList.toggle("hidden", !active);
    $("#live-setup").classList.toggle("hidden", !!status.username);
  }

  const emptied = { activity: 0, chat: 0 };                  // how often each list was cleared: an answer from before that is out of date
  let fills = 0;
  async function fill() {
    const before = Object.assign({ match: matchNews }, emptied), mine = ++fills;
    filling++;
    try {
      feed.mark(); said.mark();
      const [stats, events, chat] = await Promise.all([api("/api/stats"), api("/api/events?limit=40&live=1"), api("/api/chat?limit=40&live=1")]);
      if (mine !== fills) return;                          // it was asked for once more meanwhile: that answer counts
      paintStats(stats.stats); paintGift(stats.gifts); paintFollower(stats.lastx);
      if (before.match === matchNews) paintMatch(stats.match);      // or the bar of a match that is over by now would come back for good
      if (events.view) paintView(events.view);
      if (before.activity === emptied.activity) {
        const rows = events.events.reverse().map(function (e) { const one = fromLog(e); return { at: one.at, row: feedRow(one) }; });
        taps.clear();                                      // likes and joins stand where they began, as they do while the page is open: by their last one, everybody who still taps would stand under the gifts
        (events.likes || []).forEach(function (who) { taps.set(who.username, { at: who.at, total: who.total }); rows.push({ at: who.since, row: likeLine(who, who.total, who.at) }); });
        if (run) rows.push({ at: run.began, row: joinLine(run) });      // the server does not write down who joined
        feed.fill(html`${rows.sort(function (a, b) { return a.at - b.at; }).map(function (one) { return one.row; })}`);
      }
      if (before.chat === emptied.chat) said.fill(html`${chat.messages.reverse().map(function (m) { return chatRow(Object.assign({ bot: m.username === "TikNova" }, m)); })}`);
    } finally { filling--; countUp(); }
    paintEmpty();
  }

  TN.tab("live", {
    async init() {
      document.addEventListener("tn:status", paintState);
      $$("#live-stats .tn-stat-label").forEach(function (label) { label.title = label.textContent; });      // in a small window a long word is cut
      [feedBox, kindBox, chatBox, foundBox].forEach(function (box) {      // the newest line stays in view when the list gets smaller
        let end = true;
        box.addEventListener("scroll", function () { end = box.scrollHeight - box.scrollTop - box.clientHeight < 60; });
        new ResizeObserver(function () { if (end) box.scrollTop = box.scrollHeight; }).observe(box);
      });
      new ResizeObserver(fitFilter).observe($(".lv-filter"));
      if (document.fonts) document.fonts.ready.then(fitFilter);      // the signs have their width only then
      TN.socket.on("stats", paintStats);
      TN.socket.on("match", paintMatch);
      TN.socket.on("gift_stats", function (gifts) { paintGift(gifts); refreshGifts(); });      // also when the counters were reset
      TN.socket.on("last_x_update", function (entry) { if (entry.slot !== "follower") return; if (entry.username) followers = followers || 1; paintFollower({ follower: entry.username ? entry : null }); });      // nobody: that viewer was removed
      TN.socket.on("live_cleared", function (data) {
        emptied[data.what]++;
        if (data.what === "chat") said.clear();                // what was found stays: the chat log keeps everything
        else { feed.clear(); chosen.clear(); taps.clear(); tapped.clear(); came.length = 0; run = null; asked++; answered = true; }
        paintEmpty();
      });
      TN.socket.on("live_view", paintView);
      TN.socket.on("live_event", function (e) {
        if (e.type === "like" || e.type === "join") { noise(e); return; }
        const row = feedRow(e);
        if (!row) return;
        feed.add(row);
        if (e.type === filter) chosen.add(row);
        if (e.type === "gift") refreshGifts();
      });
      TN.socket.on("chat_message", heard);
      TN.socket.on("chatbot_message", function (m) { heard({ id: m.id, nickname: "TikNova", avatar_url: "/static/icon-96.png", message: m.text, created_at: m.created_at, bot: true }); });
      const again = function () { return fill().catch(function () {}); };      // the reason was shown
      document.addEventListener("tn:back", function () {       // what happened while the app was away
        again(); refreshGifts();
        if (filter !== "all") loadKind().catch(function () {});
        const sought = wordField.value.trim();               // by the field: a search that failed shows the chat, but its word still stands there
        if (searching() && sought) searchFor(sought).catch(function () {});
      });
      TN.socket.on("live_restored", again);                  // the numbers from before a restart are back, and with them the likes
      paintState();
      setInterval(async function () {                          // the time people have been here goes on without any event
        if (!document.hidden && !$("#section-live").classList.contains("hidden")) try { paintStats((await api("/api/stats", { quiet: true })).stats); } catch (error) { /* the app is restarting */ }
      }, 30000);
      await again();
    },
    show() { fitLabels(); [feedBox, kindBox, chatBox, foundBox].forEach(toEnd); },
  });

  TN.on("live.connect", async function () { await post("/api/tiktok/connect"); TN.toast("Connecting to TikTok…"); });
  TN.on("live.disconnect", async function () { await post("/api/tiktok/disconnect"); await TN.loadStatus(); });
  TN.on("live.resetStats", async function () {
    if (!(await TN.confirm({ title: "Reset this stream's counters?", message: "All numbers and rankings of this stream start again at zero. Coins of viewers are not touched.", confirmText: "Reset" }))) return;
    paintStats((await post("/api/stats/reset")).stats);
    paintGift(null);
  });
  TN.on("live.clear", function (button) { return post("/api/live/clear", { what: button.dataset.what }); });
  function openTest(open) {
    $("#live-test-panel").classList.toggle("hidden", !open);
    $("#live-test").setAttribute("aria-expanded", String(open));
    $("#live-test").classList.toggle("!border-brand-500", open);
    if (open) $("#sim-username").focus(); else $("#live-test").focus();
  }
  TN.on("live.test", function () { openTest($("#live-test-panel").classList.contains("hidden")); });
  $("#live-test-panel").addEventListener("keydown", function (event) { if (event.key === "Escape") openTest(false); });
  TN.on("live.simGift", function (field) { const coins = TN.gifts.price(field.value); if (coins) $("#sim-diamonds").value = coins; });      // what it costs on TikTok; another price can still be tried
  TN.on("live.sim", async function (button) {
    const fields = TN.form.read("#sim-fields");
    const payload = { type: button.dataset.type, username: fields.username.trim(), follower: $("#sim-follower").checked,
      subscriber: $("#sim-subscriber").checked, moderator: $("#sim-moderator").checked, fan_level: Number($("#sim-fan").value) || 0 };
    if (payload.type === "gift") Object.assign(payload, { gift: fields.gift || "Rose", diamonds: fields.diamonds || 0, count: fields.count || 1 });
    if (payload.type === "like") payload.count = (fields.count || 1) * 5;
    if (payload.type === "chat") payload.message = fields.message || "Hello!";
    await post("/api/simulate", payload);
  });
})();
