/* The Companion, area Activity: who gave, followed, shared and subscribed and where the wheel stopped, the newest on top, to be thanked by
   name. Likes and joins are many, so they stand here only if the streamer wants them; this device remembers it. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, kept = CP.kept;
  const MOST = 120, MANY = 40;                              // rows in the list, and how many likes and joins beside them: those never push out a gift
  const TAPPING = 120000, JOINING = 60000;                  // without a like of this viewer, or without anybody joining, for so long, the next one gets a new row (as in the dashboard)
  const KINDS = [["all", say("All")], ["gift", say("Gifts")], ["follow", say("Followers")], ["share", say("Shares")], ["subscribe", say("Subscribers")]];
  const ALSO = [["like", say("Likes")], ["join", say("Join")]];
  const WORDS = {
    follow: ["heart", function () { return say("followed"); }],
    share: ["share", function () { return say("shared the stream"); }],
    subscribe: ["star", function () { return say("subscribed"); }],
    join: ["join", function () { return say("joined"); }],
    like: ["thumb", function (e) { return e.total ? say(TN.plural(e.total, "sent {0} like so far", "sent {0} likes so far"), [TN.format(e.total)]) : say(TN.plural(e.count, "sent {0} like", "sent {0} likes"), [TN.format(e.count)]); }],
    wheel: ["wheel", function (e) { return say("wheel landed on {0}", [e.label]); }],
  };
  const noisy = function (type) { return type === "like" || type === "join"; };

  CP.area("activity", say("Activity"), "giftbox", function (area) {
    let kind = "all";
    const wanted = new Set((Array.isArray(kept.also) ? kept.also : []).filter(noisy)), rows = new Map();      // rows: the latest one of a viewer who taps, and the one that counts who joins
    const list = el("div", "list scroll"), nothing = CP.nothing(say("Follows, gifts, shares and subscribers will show up here."));
    const also = ALSO.map(function (one) {
      return CP.flip(one[1], wanted.has(one[0]), function (on) {
        if (on) wanted.add(one[0]); else { wanted.delete(one[0]); list.querySelectorAll("." + one[0]).forEach(function (node) { node.remove(); }); rows.forEach(function (row, who) { if (!row.node.isConnected) rows.delete(who); }); look(); }
        kept.also = [...wanted];
        CP.keep();
      });
    });
    area.box.append(CP.box("sorts", CP.choice(KINDS, kind, function (next) { kind = next; list.dataset.kind = next; list.scrollTop = 0; paintAlso(); look(); }), ...also), list);
    list.dataset.kind = kind;
    function paintAlso() { also.forEach(function (node) { node.hidden = kind !== "all"; }); }      // beside "Gifts" they would change nothing
    function look() { const any = Array.from(list.children).some(function (row) { return row !== nothing && (kind === "all" || row.classList.contains(kind)); }); if (any) nothing.remove(); else list.append(nothing); }

    /** One row: {type, name, avatar, at, gift, count, coins, image, guest, label}. */
    function row(e) {
      const words = CP.box("words", el("b", "", e.name)), node = CP.box("act " + e.type, TN.avatar(e.avatar, e.name, 42), words), what = el("span"), when = el("time", "", CP.clock(e.at));
      words.dir = "auto";
      if (e.type === "gift") {
        const gift = (e.count > 1 ? TN.format(e.count) + "× " : "") + e.gift;
        what.textContent = say(e.guest ? "sent {0} to {1}" : "sent {0}", [gift, e.guest ? e.guest.nickname : ""]);
        node.append(CP.box("worth", e.image ? TN.picture(e.image) : TN.art("giftbox", 34), el("b", "", TN.short(e.coins))));
        if (e.coins >= 500) node.classList.add("big");
      } else {
        what.textContent = WORDS[e.type][1](e);
        node.append(TN.art(WORDS[e.type][0], 30));
      }
      words.append(CP.box("did", what, when));
      node.at = Number(new Date(e.at)) || Date.now();
      return { node: node, what: what, when: when, e: e };
    }
    const known = function (type) { return type === "gift" || Boolean(WORDS[type]); };
    /** The same whether it came as an event or stands in the log. */
    const mark = function (type, username, thing, count) { return [type, username || "", thing || "", type === "gift" ? count : ""].join("|"); };
    let loads = 0, loading = false;
    const late = [];                                        // what happened while the log was being asked for
    TN.sync(async function () {
      const mine = ++loads;
      loading = true;
      const data = await CP.get("/api/events?limit=60");
      if (mine !== loads) return;                           // the connection went and came once more: the later answer counts
      loading = false;
      const waited = late.splice(0);
      if (data.success) {
        const loud = Array.from(list.children).filter(function (node) { return node.classList.contains("like") || node.classList.contains("join"); });      // the log does not hold these: they stay, each at its time
        const logged = data.events.filter(function (e) { return known(e.type) && !noisy(e.type); }).map(function (e) {
          const count = e.data.repeat_count || 1;
          return row({ type: e.type, name: e.nickname || e.username || "TikNova", avatar: e.avatar_url, at: e.created_at, gift: e.data.gift || say("a gift"), count: count, coins: (e.data.diamonds || 0) * count, image: e.data.gift_image, guest: e.data.to_guest, label: e.data.label }).node;
        });
        loud.reverse().forEach(function (node) { const at = logged.findIndex(function (one) { return one.at <= node.at; }); logged.splice(at === -1 ? logged.length : at, 0, node); });
        list.replaceChildren(...logged);
        look();
      }
      const told = data.success ? data.events.slice(0, waited.length).map(function (e) { return mark(e.type, e.username, e.data.gift || e.data.label, e.data.repeat_count || 1); }) : [];
      waited.forEach(function (e) { const at = told.indexOf(mark(e.type, e.username, e.gift || e.label, e.count || 1)); if (at === -1) arrived(e); else told.splice(at, 1); });      // the log may have it already
    });
    function arrived(e) {
      if (!known(e.type) || (noisy(e.type) && !wanted.has(e.type))) return;
      const at = e.created_at || Date.now(), count = e.count || 1, who = e.type === "like" ? "like|" + e.username : "join", before = noisy(e.type) && rows.get(who);
      if (before && !isOver(before, e.type)) {
        remember(who, before);
        before.e.count += count;
        before.e.total = e.user_likes_after;
        if (e.type === "join") joins(before, e); else before.what.textContent = WORDS.like[1](before.e);
        before.when.textContent = CP.clock(at);
        return;
      }
      nothing.remove();
      const away = list.scrollTop, made = row({ type: e.type, name: e.nickname || e.username || "TikNova", avatar: e.avatar_url, at: at, gift: e.gift || say("a gift"), count: count, total: e.user_likes_after, coins: e.diamonds_total || 0, image: e.gift_image, guest: e.to_guest, label: e.label }), node = made.node;
      node.classList.add("fresh");
      list.prepend(node);
      if (noisy(e.type)) remember(who, Object.assign(made, { began: Date.now(), people: new Set([e.username]) }));
      if (away > 4) list.scrollTop = away + node.offsetHeight;      // whoever reads further down keeps their place
      const all = Array.from(list.children), many = all.filter(function (one) { return one.classList.contains("like") || one.classList.contains("join"); });
      many.sort(function (one, other) { return other.counted - one.counted; }).slice(MANY).concat(all.filter(function (one) { return !many.includes(one); }).slice(MOST)).forEach(function (one) { one.remove(); });
      look();
      if (!noisy(e.type)) area.mark();
    }
    /** The rows that count on, the one that counted last at the end. */
    function remember(who, row) {
      row.since = row.node.counted = Date.now();
      rows.delete(who);
      rows.set(who, row);
      if (rows.size > 2 * MANY) rows.delete(rows.keys().next().value);
    }
    /** Whether the next like or join begins a new row: after a break, and with joins also once the row stands under others for a minute, where
        nobody would see it count (as in the dashboard). */
    function isOver(row, type) {
      const now = Date.now(), lasted = now - row.began;
      if (!row.node.isConnected || now - row.since >= (type === "like" ? TAPPING : JOINING)) return true;
      return type === "join" && (lasted > 5 * JOINING || (lasted > JOINING && Boolean(row.node.previousElementSibling)));
    }
    /** Whoever joins one after the other is one row: the latest by name, the others as a number. */
    function joins(row, e) {
      const name = e.nickname || e.username || "TikNova";
      row.people.add(e.username);
      const others = row.people.size - 1;
      row.node.firstChild.replaceWith(TN.avatar(e.avatar_url, name, 42));
      row.node.querySelector("b").textContent = others ? say(TN.plural(others, "{1} and {0} other joined", "{1} and {0} others joined"), [TN.format(others), name]) : name;
      row.what.textContent = others ? "" : WORDS.join[1]();
    }
    TN.on("live_event", function (e) { if (loading) late.push(e); else arrived(e); });
  });
})();
