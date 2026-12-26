/* The Companion, the lists behind two numbers of the area Live: every gift of this stream, one by one, by viewer and by gift, and who followed
   in it. They hold the same as those of the dashboard, and an open list goes on with the stream. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, FEW = 40, PAUSE = 5000;    // rows at first, and how soon the computer is asked again while a list is open
  const VIEWS = [["each", say("One by one")], ["by_viewer", say("By viewer")], ["by_gift", say("By gift")]];
  const many = function (n, one, more) { return say(TN.plural(n, one, more), [TN.format(n)]); };
  const picture = function (url) { return url ? TN.picture(url) : TN.art("giftbox", 34); };
  let open = null;                                          // the list that is open: { node, load, draw, answer, news, next }
  const reads = function () { return CP.$("sheet-body").scrollTop > 4; };      // whoever reads further down keeps their rows; the new ones come once they are back at the top

  /** A row as in the area Activity: a picture, a name, what there is to say about it, and what stands at its end. */
  function row(front, name, about, end) {
    const words = CP.box("words", el("b", "", name), about);
    words.dir = "auto";
    return CP.box("act", front, words, end);
  }
  const face = function (who) { return TN.avatar(who.avatar_url, who.nickname, 42); };
  const coins = function (value, sign) { return CP.box("worth", sign, el("b", "", TN.short(value))); };
  const ROWS = {
    each(one) {
      const gift = (one.count > 1 ? TN.format(one.count) + "\u00d7 " : "") + one.gift, did = CP.box("did", el("span", "", one.to_guest ? say("sent {0} to {1}", [gift, one.to_guest.nickname]) : gift), el("time", "", CP.clock(one.created_at)));
      if (!one.counted) did.append(el("time", "", say("not counted")));
      return row(face(one), one.nickname, did, coins(one.coins, picture(one.image_url)));
    },
    by_viewer(who) {
      const gave = CP.box("gave", ...who.gifts.slice(0, 6).map(function (one) { const node = CP.box("", picture(one.image_url), el("span", "", TN.format(one.count))); node.title = one.gift; return node; }));
      if (who.gifts.length > 6) gave.append(el("span", "", "+" + (who.gifts.length - 6)));
      return row(face(who), who.nickname, gave, coins(who.coins, TN.art("coin", 24)));
    },
    by_gift(one) { return row(CP.box("thing", picture(one.image_url)), TN.format(one.count) + "\u00d7 " + one.gift, el("span", "", say("Most of them from {0}", [one.from.nickname])), coins(one.coins, TN.art("coin", 24))); },
  };

  /** Opens a sheet with a list. ask() brings what stands in it, paint(answer, whole) puts it there; whole: not only the first rows. */
  function show(title, above, address, paint) {
    const list = CP.box("people"), about = el("p", "hint"), node = CP.box("given" + (above.length ? " steady" : ""), ...above, about, list), state = { node: node, next: 0, news: false, answer: null, whole: false, busy: false };
    const more = CP.button(say("Load more"), function () { state.whole = true; draw(); }, "small", "down");
    node.append(more);
    more.hidden = true;
    function draw() {
      const made = paint(state.answer), rows = state.whole ? made.rows : made.rows.slice(0, FEW);
      about.textContent = made.about;
      about.hidden = !made.about;
      list.replaceChildren(...(rows.length ? rows.map(made.row) : [CP.nothing(made.nothing)]));
      more.hidden = rows.length === made.rows.length;
    }
    state.load = async function () {
      if (state.busy) return null;
      state.busy = true; state.news = false;
      const asked = Date.now(), answer = await CP.get(address);
      state.busy = false; state.next = Date.now() + Math.max(PAUSE, 10 * (Date.now() - asked));      // a stream with very many gifts costs the computer more, so it is asked less often
      if (answer.success === false) { state.news = true; if (!state.answer && node.isConnected) list.replaceChildren(CP.nothing(answer.error)); return; }
      if (state.answer && reads()) { state.news = true; return; }      // who scrolled down in the meantime
      state.answer = answer;
      if (node.isConnected) draw();
    };
    state.draw = function () { state.whole = false; if (state.answer) { draw(); CP.$("sheet-body").scrollTop = 0; } };
    open = state;
    CP.sheet(title, [node]);
    state.load();
    return state;
  }

  CP.given = {
    gifts() {
      let view = "each";
      const choice = CP.choice(VIEWS, view, function (next) { view = next; sheet.draw(); });
      const sheet = show(say("Gifts of this stream"), [choice], "/api/stats/gifts", function (data) {
        return { rows: data[view], row: ROWS[view], nothing: data.entries ? say("None of these gifts counted: they went to guests.") : say("No gifts yet. They appear here while you are live."),
          about: data.entries ? [many(data.gifts, "{0} gift", "{0} gifts"), many(data.coins, "{0} coin", "{0} coins"), many(data.viewers, "from {0} viewer", "from {0} viewers")].join(" \u00b7 ") : "" };
      });
    },
    followers() {
      show(say("New followers of this stream"), [], "/api/stats/followers", function (data) {
        return { rows: data.viewers, nothing: say("Nobody yet. The list fills up while you are live."), about: data.total > data.viewers.length ? say("The latest {0} of {1} are listed.", [TN.format(data.viewers.length), TN.format(data.total)]) : "",
          row: function (who) { return row(face(who), who.nickname, el("span", "", "@" + who.username), el("time", "", CP.clock(who.created_at))); } };
      });
    },
  };
  TN.on("live_event", function (event) { if (open && (event.type === "gift" || event.type === "follow")) open.news = true; });
  TN.on("stats", function (stats) {                         // "Reset counters", or another stream
    if (open && open.answer && ((stats.gifts === 0 && open.answer.gifts) || (stats.followers === 0 && open.answer.total))) open.news = true;
  });
  TN.sync(function () { if (open) open.news = true; });      // after a break of the connection
  CP.every(function () {
    if (open && !open.node.isConnected) open = null;
    if (open && open.news && TN.socket.connected && Date.now() >= open.next && !reads()) open.load();
  });
})();
