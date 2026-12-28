/* TikNova overlay runtime: one socket, a few helpers, shared by every overlay.
   An overlay page loads socket.io, then this file, then its own script. */
(function () {
  "use strict";
  const params = new URLSearchParams(window.location.search);
  const preview = params.has("preview"), page = document.documentElement.dataset;
  if (preview) document.documentElement.classList.add("tn-preview");
  // In a preview the page must not claim the role of the real overlay,
  // otherwise sound would be routed into the dashboard's preview frame.
  // The alerts overlay for screen 2 to 8 has a role of its own ("alerts-2"): only the one for screen 1 plays the sounds.
  const screen = parseInt(params.get("screen"), 10) || 1;
  const role = preview ? "preview" : (page.role || "overlay") + (page.role === "alerts" && screen > 1 ? "-" + screen : "");
  const query = { role: role, v: page.version || "" };
  const socket = page.door ? io(page.door, { query: query, transports: ["websocket"] }) : io({ query: query });       // the Companion has a line of its own, and its door lets nothing else through (tiknova/companion.py)

  // The browser says when a page is hidden, and so does OBS, which lets a source that is not shown run on without calling it
  // hidden. OBS says nothing to a page that opens while its scene is away: its first word that the page is shown tells both.
  let shown = true;                                                 // what OBS said last
  const watchers = [];
  function tell(away) { watchers.forEach(function (run) { run(away); }); }
  document.addEventListener("visibilitychange", function () { tell(TN.hidden()); });
  window.addEventListener("obsSourceVisibleChanged", function (event) {
    const visible = (event.detail || {}).visible !== false;
    if (visible && !TN.hidden()) tell(true);
    shown = visible;
    tell(TN.hidden());
  });

  // The page tells the server which events it listens for and gets no others: with ten sources in OBS, most of what the app
  // sends would be thrown away ten times, on the computer that encodes the stream. A page that says nothing gets everything.
  const heard = new Set(), listen = socket.on;
  const ask = function () { if (socket.connected && heard.size) socket.emit("listen", Array.from(heard)); };
  listen.call(socket, "connect", ask);                              // again after every reconnect, before anything is loaded
  socket.on = function (event, handler) {
    if (event !== "connect" && event !== "disconnect" && !heard.has(event)) { heard.add(event); ask(); }
    return listen.call(socket, event, handler);
  };

  const TN = {
    socket: socket,
    params: params,
    preview: preview,
    /** Text option from the link, or the fallback. */
    param(name, fallback) {
      const value = params.get(name);
      return value === null || value === "" ? fallback : value;
    },
    /** Whole-number option, clamped. */
    num(name, fallback, min, max) {
      const value = parseInt(params.get(name), 10);
      if (Number.isNaN(value)) return fallback;
      return Math.min(max === undefined ? value : max, Math.max(min === undefined ? value : min, value));
    },
    /** On/off option. */
    flag(name, fallback) {
      const value = params.get(name);
      if (value === null) return fallback;
      return value === "1" || value === "true" || value === "on";
    },
    /** The name of a game as a title: VacuumAdventure in its two colours (.va-name), every other text as it is. */
    name(node, text) {
      if (text !== "VacuumAdventure") { node.textContent = text; return; }
      const mark = document.createElement("span"), second = document.createElement("em");
      mark.className = "va-name"; mark.textContent = "Vacuum"; second.textContent = "Adventure";
      mark.appendChild(second); node.replaceChildren(mark);
    },
    /** Make any text safe to put into HTML. */
    esc(value) {
      return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (ch) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
      });
    },
    /** Create an element with a class and plain text (never HTML). */
    el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    },
    /** Keep a line of one row inside its box in every language: whenever its words change (or the page's
     *  size does), the letters get a little smaller until the line fits; a line that would have to shrink
     *  below `least` of its size (0.8) is set in two rows instead, which the box must have the height for. */
    fitLine(node, least) {
      if (!node) return;
      const words = document.createRange();
      const fit = function () {
        node.style.fontSize = node.style.whiteSpace = node.style.lineHeight = node.style.textAlign = "";
        const style = getComputedStyle(node);
        const room = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const full = parseFloat(style.fontSize);
        const drawn = node.getBoundingClientRect().width / (node.offsetWidth || 1) || 1;      // a line that comes in with a scale is measured without it
        const wide = function () { return words.getBoundingClientRect().width / drawn; };
        let size = full;
        if (room <= 0) return;
        words.selectNodeContents(node);
        while (wide() > room && size > full * (least || 0.8)) {
          size -= 0.5;
          node.style.fontSize = size + "px";
        }
        if (wide() <= room) return;
        size = full * 0.86;                                         // two rows
        node.style.cssText += ";white-space:normal;text-align:center;line-height:1.2;font-size:" + size + "px";
        while (node.scrollHeight > node.clientHeight + 1 && size > full * 0.5) {
          size -= 0.5;
          node.style.fontSize = size + "px";
        }
      };
      new MutationObserver(fit).observe(node, { childList: true, characterData: true, subtree: true });
      window.addEventListener("resize", function () { requestAnimationFrame(fit); });
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
      fit();
    },
    /** Thank a viewer whose gift a game keeps for its next round: a line at the foot of the scene, above whatever is celebrated there. */
    thank(gift, text) {
      let box = document.getElementById("tn-thanks");
      if (!box) { box = TN.el("div"); box.id = "tn-thanks"; document.body.appendChild(box); }
      const row = TN.el("div");
      row.append(TN.avatar(gift.avatar_url, gift.nickname, 32), TN.el("span", "", text), TN.el("b", "", (gift.count > 1 ? gift.count + "× " : "") + gift.gift));
      box.prepend(row);
      while (box.children.length > 3) box.lastChild.remove();
      setTimeout(function () { row.remove(); }, 6000);
    },
    /** Round avatar; falls back to the first letter when there is no picture. */
    avatar(url, name, size) {
      const px = (size || 40) + "px";
      const fallback = function () {
        const node = TN.el("div", "tn-avatar-fallback", window.ART.letter(name));
        node.style.width = node.style.height = px;
        node.style.fontSize = Math.round((size || 40) * 0.45) + "px";
        return node;
      };
      if (!url) return fallback();
      const img = document.createElement("img");
      img.className = "tn-avatar";
      img.style.width = img.style.height = px;
      img.alt = "";
      img.addEventListener("error", function () { if (img.parentNode) img.parentNode.replaceChild(fallback(), img); });
      img.src = url;
      return img;
    },
    /** One of TikNova's own drawings (see art.js) as an element. */
    art(name, size, className) { return window.ART.el(name, size, className); },
    /** The badges TikTok shows on this side of a name, as an element (see ART.badges). */
    badges(list, side) { const span = document.createElement("span"); span.innerHTML = window.ART.badges(list, side, TN.say); span.style.display = "contents"; return span; },
    /** The picture of a gift. One that does not load (no internet, an old link) becomes our drawing of a gift box. */
    picture(url, className) {
      const img = TN.standIn(document.createElement("img"));
      img.alt = "";
      if (className) img.className = className;
      img.src = url;
      return img;
    },
    /** The same for an <img> that is in the page already and gets one picture after another. */
    standIn(img) {
      img.addEventListener("error", function () { const own = window.ART.image("giftbox").src; if (img.src !== own) img.src = own; });
      return img;
    },
    /** The page's own words in the language of the viewers (Settings). What people type, their names and what the streamer named are never looked up. */
    say(text, values) {
      return ((window.TN_I18N || {})[text] || text || "").replace(/\{(\d+)\}/g, function (all, index) { return values && values[index] !== undefined ? values[index] : all; });
    },
    /** A finished sentence of the server: where it holds a number, the catalogue has a gap. */
    sayDone(text) {
      const words = window.TN_I18N || {}, numbers = [], open = String(text || "").replace(/\d+/g, function (number) { return "{" + (numbers.push(number) - 1) + "}"; });
      return words[text] || !words[open] ? TN.say(text) : TN.say(open, numbers);
    },
    /** The same with elements in the gaps, as a list for append(…) or replaceChildren(…). */
    sayWith(text, nodes) {
      return TN.say(text).split(/(\{\d+\})/).filter(Boolean).map(function (part) { const gap = /^\{(\d+)\}$/.exec(part); return gap ? nodes[Number(gap[1])] : part; });
    },
    /** One of a thing or several: TN.say(TN.plural(n, "{0} vote", "{0} votes"), [n]) */
    plural(count, one, many) { return window.TN_PLURAL ? window.TN_PLURAL(count, one, many) : Number(count) === 1 ? one : many; },
    /** 1234567 -> "1,234,567", as the viewers write it */
    format(value) { return Number(value || 0).toLocaleString(window.TN_LANG || "en-US"); },
    /** 1234567 -> "1.2M" */
    short(value) {
      const n = Number(value || 0), write = function (part, digits) { return part.toLocaleString(window.TN_LANG || "en-US", { maximumFractionDigits: digits }); };
      if (n >= 1e6) return write(n / 1e6, n >= 1e7 ? 0 : 1) + "M";
      if (n >= 1e4) return write(n / 1e3, n >= 1e5 ? 0 : 1) + "K";
      return TN.format(n);
    },
    on(event, handler) { socket.on(event, handler); },
    async get(url) {
      const response = await fetch(url, { cache: "no-store" });
      return response.json();
    },
    /** Runs now and again after every reconnect, so an overlay is never stale. */
    sync(loader) {
      const run = function () { Promise.resolve().then(loader).catch(function (error) { console.error("[TikNova]", error); }); };
      socket.on("connect", run);
      if (socket.connected) run();
    },
    /** Whether its scene is away, so that nobody sees the page. */
    hidden() { return document.hidden || !shown; },
    /** Runs handler(away) when the page goes out of sight and when it comes back. */
    onSight(handler) { watchers.push(handler); },
    /** Runs when the page can be seen again after its scene was away. What it missed meanwhile is over: drop it here. */
    onReturn(handler) { watchers.push(function (away) { if (!away) handler(); }); },
    /** A page that must not be loaded again right now answers true here (see renew). A 3D game holds the round it plays. */
    async busy() {
      if (!page.plays || preview) return false;
      const game = (await TN.get("/api/" + page.role)).state;
      return game.enabled && game.phase === "play";
    },
  };

  // After an update of TikNova the pages that are open in OBS still run the scripts of the version before. The server says its
  // version at every connection, and a page that is older loads itself again, a few seconds later so that not all of them do it
  // at the same moment. It does so only when the server really answers with a page of that version, and once for each version:
  // whatever stands in between, it can never go round in circles.
  let renewal = 0;
  async function renew(version) {
    renewal = 0;
    if (!socket.connected) return;                                  // the next connection asks again
    let ready = false;
    try {
      if (await TN.busy()) { renewal = setTimeout(renew, 10000, version); return; }
      if (sessionStorage.getItem("tiknova_version") === version) return;
      ready = (await (await fetch(window.location.href, { cache: "reload" })).text()).includes('data-version="' + version + '"');
      if (ready) sessionStorage.setItem("tiknova_version", version);
    } catch (error) { ready = false; }                              // the app is just closing: a page loaded now would stay empty
    if (ready) window.location.reload();
  }
  socket.on("app_version", function (data) {
    if (!page.version || data.version === page.version || renewal) return;
    renewal = setTimeout(renew, 2000 + Math.random() * 6000, data.version);
  });
  // Every page follows the language chosen in Settings; the server knows where it
  // stood. It waits as long as the page must not be loaded again (TN.busy): a 3D game plays its round to the end first.
  let wanted = "", waiting = 0;
  const change = async function () {
    clearTimeout(waiting);
    let busy = true;
    try { busy = wanted !== window.TN_LANG && await TN.busy(); } catch (error) { /* the app is just closing: a page loaded now would stay empty */ }
    if (wanted === window.TN_LANG) return;
    if (busy) waiting = setTimeout(change, 5000); else window.location.reload();
  };
  const follow = function (now) {
    const language = window.TN_FOR === "viewers" ? now.audience : now.language;      // a dock speaks to the streamer
    if (window.TN_I18N && language) { wanted = language; change(); }
  };
  socket.on("language_changed", follow);
  socket.on("connect", function () { if (window.TN_I18N) TN.get("/api/i18n").then(follow).catch(function () { /* the app is restarting */ }); });      // chosen while this page was loading or away
  window.TN = TN;
})();
