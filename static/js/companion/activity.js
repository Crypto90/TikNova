/* The Companion, area Activity: who gave, followed, shared and subscribed, the newest on top, to be thanked by name. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;
  const MOST = 120;
  const KINDS = [["all", say("All")], ["gift", say("Gifts")], ["follow", say("Followers")], ["share", say("Shares")], ["subscribe", say("Subscribers")]];
  const WORDS = { follow: ["heart", say("followed")], share: ["share", say("shared the stream")], subscribe: ["star", say("subscribed")] };

  CP.area("activity", say("Activity"), "giftbox", function (area) {
    let kind = "all";
    const list = el("div", "list scroll"), nothing = CP.nothing(say("Follows, gifts, shares and subscribers will show up here."));
    area.box.append(CP.choice(KINDS, kind, function (next) { kind = next; list.dataset.kind = next; list.scrollTop = 0; look(); }), list);
    list.dataset.kind = kind;
    function look() { const any = Array.from(list.children).some(function (row) { return row !== nothing && (kind === "all" || row.classList.contains(kind)); }); if (any) nothing.remove(); else list.append(nothing); }

    /** One row: {type, name, avatar, at, gift, count, coins, image, guest}. */
    function row(e) {
      const words = CP.box("words", el("b", "", e.name)), node = CP.box("act " + e.type, TN.avatar(e.avatar, e.name, 42), words);
      words.dir = "auto";
      if (e.type === "gift") {
        const what = (e.count > 1 ? TN.format(e.count) + "× " : "") + e.gift;
        words.append(el("span", "", say(e.guest ? "sent {0} to {1}" : "sent {0}", [what, e.guest ? e.guest.nickname : ""])));
        node.append(CP.box("worth", e.image ? TN.picture(e.image) : TN.art("giftbox", 34), el("b", "", TN.short(e.coins))));
        if (e.coins >= 500) node.classList.add("big");
      } else {
        words.append(el("span", "", WORDS[e.type][1]));
        node.append(TN.art(WORDS[e.type][0], 30));
      }
      const when = el("time", "", CP.clock(e.at));
      words.lastChild.append(when);
      return node;
    }
    const known = function (type) { return type === "gift" || Boolean(WORDS[type]); };
    TN.sync(async function () {
      const data = await CP.get("/api/events?limit=60");
      if (!data.success) return;
      list.replaceChildren(...data.events.filter(function (e) { return known(e.type); }).map(function (e) {
        const count = e.data.repeat_count || 1;
        return row({ type: e.type, name: e.nickname || e.username, avatar: e.avatar_url, at: e.created_at, gift: e.data.gift || say("a gift"), count: count, coins: (e.data.diamonds || 0) * count, image: e.data.gift_image, guest: e.data.to_guest });
      }));
      look();
    });
    TN.on("live_event", function (e) {
      if (!known(e.type)) return;
      nothing.remove();
      const away = list.scrollTop, node = row({ type: e.type, name: e.nickname || e.username, avatar: e.avatar_url, at: e.created_at || Date.now(), gift: e.gift || say("a gift"), count: e.count || 1, coins: e.diamonds_total || 0, image: e.gift_image, guest: e.to_guest });
      node.classList.add("fresh");
      list.prepend(node);
      if (away > 4) list.scrollTop = away + node.offsetHeight;      // whoever reads further down keeps their place
      while (list.children.length > MOST) list.lastElementChild.remove();
      look();
      area.mark();
    });
  });
})();
