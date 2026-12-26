/* The designs of everything on the stream that shows songs. One design is one look for all three: the player (widget.html), the answers
   to requests (songreply.html) and "Next Songs" (nextsongs.html); the Song Requests tab shows them all as small moving cards. The older
   looks (static/css/songlooks.css, first part) are one box in many colours; a design has a shape, a layout and movements of its own.
   Everything is drawn here or in that style sheet. The strings of markup below are ours alone: what a viewer wrote, titles and names,
   only ever goes in as text. No words are made here, the page that shows a card brings them along in its language. */
(function () {
  "use strict";
  const many = function (count, make) { return Array.from({ length: count }, function (_, index) { return make(index); }).join(""); };
  const svg = function (width, height, inside, className) { return '<svg class="' + (className || "") + '" viewBox="0 0 ' + width + " " + height + '" width="' + width + '" height="' + height + '">' + inside + "</svg>"; };
  /** A few numbers that look like chance and are the same every time. */
  const chance = function (index, most) { return (index * 7919 + 13) % 97 / 97 * most; };

  const NOTE = '<g fill="currentColor"><ellipse cx="16" cy="47" rx="9.5" ry="7" transform="rotate(-20 16 47)"/><ellipse cx="44" cy="41" rx="9.5" ry="7" transform="rotate(-20 44 41)"/><path d="M21.500 47V15.500L53 8v33h-3.800V20.500L25.300 26v21z"/></g>';
  const QUAVER = '<g fill="currentColor"><ellipse cx="7" cy="30" rx="6" ry="4.400" transform="rotate(-22 7 30)"/><path d="M10.900 29V5h2c.4 5 7.600 6.500 7 14-1.600-4.400-4.400-5.600-6.800-6v16z"/></g>';
  const HUB = svg(40, 40, '<circle cx="20" cy="20" r="19" fill="#f6f2e8"/><circle cx="20" cy="20" r="12.500" fill="#23262e"/><g fill="#f6f2e8">' + many(6, function (i) { return '<rect x="17.700" y="7" width="4.600" height="7" rx="1.200" transform="rotate(' + i * 60 + ' 20 20)"/>'; }) + "</g>", "hub go");
  const CLEF = '<path d="M21 60c-6 0-7-9 0-10 9-1 13 8 8 15-6 8-21 5-22-7C6 45 18 39 24 29c5-9 4-21 0-21-5 0-7 11-6 20l7 47c1 9-7 12-11 8-3-4 1-9 5-6" fill="none" stroke="currentColor" stroke-width="3.200" stroke-linecap="round"/>';
  const SCREW = '<div class="screw a"></div><div class="screw b"></div><div class="screw c"></div><div class="screw d"></div>';
  const bars = function (count) { return many(count, function (i) { return '<i class="go" style="animation-duration:' + (0.7 + chance(i, 0.8)).toFixed(2) + "s;animation-delay:-" + chance(i + 5, 2).toFixed(2) + 's"></i>'; }); };

  /* back and front lie behind and in front of the whole card; under and over behind and in front of the cover. "run": the title is one
     line that moves along if it is too long, else it may have two lines. Whatever moves for as long as the song plays is a ".go". */
  const LOOKS = {
    vinyl: {
      under: '<div class="platter"></div><div class="disc go"></div>',
      over: '<div class="sheen"></div>' + svg(124, 94, '<circle cx="109" cy="17" r="11" fill="#2b2b30"/><circle cx="109" cy="17" r="7.500" fill="#c9ccd4"/><g class="arm"><path d="M109 17 104 50 84 68" fill="none" stroke="#e4e6ec" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round"/><path d="m87 60-11 9 5 6 11-9z" fill="#1c1c20"/><circle cx="109" cy="17" r="3.500" fill="#6b6f7a"/></g>', "deck"),
      front: '<div class="lamp go"></div>',
    },
    cassette: {
      run: true,
      back: '<div class="shell"></div><div class="paper"></div>' + SCREW + '<div class="window"><div class="tape"></div>' + HUB + HUB + "</div>",
    },
    neonsign: {
      back: '<div class="board"></div><div class="tube go"></div>',
      front: svg(60, 60, NOTE, "sign go"),
    },
    jukebox: {
      back: '<div class="cabinet"></div><div class="strip"></div>',
      under: '<div class="arch"></div><div class="glow go"></div><div class="tubes">' + many(8, function (i) { return '<i class="go" style="' + (i % 2 ? "right" : "left") + ":" + (1 + chance(i, 4)).toFixed(1) + "px;animation-duration:" + (2 + chance(i, 1.6)).toFixed(2) + "s;animation-delay:-" + chance(i + 3, 4).toFixed(2) + 's"></i>'; }) + "</div>",
      over: '<div class="grille"></div>',
    },
    ticket: {
      back: '<div class="torn"><div class="main"></div><div class="stub"><div class="code"></div></div></div>',
      front: '<div class="foil"><div class="shine go"></div></div>',
    },
    photo: {
      back: '<div class="paper"></div>',
      over: '<div class="develop"></div><div class="tape"></div>',
    },
    led: {
      run: true,
      back: '<div class="panel"></div>',
      under: '<div class="bars">' + bars(5) + "</div>",
      front: '<div class="dots"></div>',
    },
    equalizer: {
      back: '<div class="panel"></div><div class="bars">' + bars(20) + "</div>",
      over: '<div class="fade"></div>',
    },
    video: {
      run: true,
      wash: true,
      back: '<div class="panel"></div>',
      front: '<div class="lines"></div><div class="noise go"></div><div class="tracking go"></div>',
    },
    boombox: {
      run: true,
      back: '<div class="handle"></div><div class="body"></div><div class="display"></div><div class="keys"><i></i><i></i><i></i><i></i><i></i></div>',
      under: '<div class="cone go"></div>',
      over: '<div class="ring"></div>',
      front: '<div class="speaker"><div class="cone go"></div><div class="cap go"></div><div class="ring"></div></div>',
    },
    chalkboard: {
      back: '<div class="board"></div>' + svg(92, 60, '<g fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"><path d="M12 46c-5-2-9 1-8 5s9 4 10-1V18l20-6v26"/><path d="M34 39c-5-2-9 1-8 5s9 4 10-1"/><path d="M14 25l20-6"/><path d="m66 10 3.500 8 8.500 1-6.500 6 1.700 8.500L66 29l-7.500 4.500 1.700-8.500-6.500-6 8.500-1z"/><path d="M50 52c5-6 8 4 13-2s8 4 13-2"/></g>', "doodle"),
      front: '<div class="ledge"></div>',
    },
    sheet: {
      back: '<div class="paper"></div><div class="staff"></div>' + svg(40, 92, CLEF, "clef") + '<div class="notes">' + many(6, function (i) { return '<span class="go" style="left:' + (16 + i * 14.5) + "%;top:" + [16, 6, 11, 1, 13, 5][i] + "px;animation-delay:-" + (i * 0.37).toFixed(2) + 's">' + svg(20, 36, QUAVER) + "</span>"; }) + "</div>",
    },
    marquee: {
      back: '<div class="body"></div><div class="light"></div><div class="bulbs odd go"></div><div class="bulbs even go"></div>',
    },
    glow: {
      wash: true,
      front: '<div class="edge"></div><div class="sweep go"></div>',
    },
    planet: {
      back: '<div class="sky"></div><div class="stars go"></div><div class="stars far go"></div>',
      under: '<div class="halo"></div>' + svg(116, 88, '<path d="M4 58C-4 44 28 28 62 22s54-2 52 8" fill="none" stroke="#9cc8ff" stroke-width="4.500" stroke-linecap="round" opacity=".55"/>', "orbit"),
      over: '<div class="shade"></div>' + svg(116, 88, '<path d="M4 58c8 12 44 8 74-3s42-23 36-33" fill="none" stroke="#cfe5ff" stroke-width="4.500" stroke-linecap="round"/>', "orbit") + '<div class="moon go"><i></i></div>',
    },
    comic: {
      back: '<div class="panel"></div>',
      under: svg(110, 110, '<path class="burst go" d="' + "M" + many(32, function (i) { const r = i % 2 ? 40 : 53, a = i / 32 * Math.PI * 2; return (i ? "L" : "") + (55 + Math.cos(a) * r).toFixed(1) + " " + (55 + Math.sin(a) * r).toFixed(1); }) + 'z" fill="#ff3b30" stroke="#111" stroke-width="3" stroke-linejoin="round"/>'),
    },
    pill: {
      run: true,
      back: '<div class="body"></div>',
      front: '<div class="bars">' + bars(4) + "</div>",
    },
  };

  function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }
  /** Our own drawings, never anything a viewer wrote. */
  function ours(className, markup) { const node = el("div", className); if (markup) node.innerHTML = markup; return node; }
  function picture(node, url, own) {
    if (!url) { own(); return node; }
    const img = el("img");
    img.alt = "";
    img.addEventListener("error", own);
    img.src = url;
    node.appendChild(img);
    return node;
  }
  const RIGHT_TO_LEFT = /^[^A-Za-z\u00C0-\u024F\u0370-\u052F]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
  function direction(title) { return RIGHT_TO_LEFT.test(title || "") ? "rtl" : "ltr"; }
  function write(node, what) { node.replaceChildren.apply(node, Array.isArray(what) ? what : [what]); }
  function draw(node, look, what) {
    const design = LOOKS[look], pic = el("div", "pic"), cover = el("div", "cover"), words = el("div", "words"), title = el("div", "title"), line = el("span", "", what.title);
    picture(cover, what.cover, function () { cover.replaceChildren(ours("blank", svg(60, 60, NOTE))); });
    pic.append(ours("under", design.under), cover, ours("over", design.over));
    if (what.mark) pic.append(what.mark);
    title.dir = direction(what.title);
    title.appendChild(line);
    words.append(el("div", "label", what.label));
    if (what.why) { const why = el("div", "why"); write(why, what.why); words.append(why); }
    if (what.title) words.append(title);
    if (what.by) { const by = el("div", "by"); write(by, what.by); words.append(by); }
    const back = ours("back", design.back), front = ours("front", design.front);
    if (design.wash && what.cover) { const wash = el("div", "wash go"); back.appendChild(picture(wash, what.cover, function () { wash.remove(); })); }
    node.className = "songcard " + what.kind + (design.run ? " runs" : "") + (what.paused ? " paused" : "");
    node.replaceChildren(back, pic, words, front);
    SONGLOOK.fit(node);
    sizes.observe(node);
  }
  // The cards of the choice: as large as their tile, and still while nobody sees them.
  const tiles = new ResizeObserver(function (all) { all.forEach(function (one) { one.target.shadowRoot.lastElementChild.style.transform = "scale(" + one.target.clientWidth / 484 + ")"; }); });
  const seen = new IntersectionObserver(function (all) { all.forEach(function (one) { one.target.shadowRoot.lastElementChild.classList.toggle("still", !one.isIntersecting); }); });
  // A source may get its size only after the card is up, and it can be pulled wider or narrower at any time.
  const sizes = new ResizeObserver(function (all) { setTimeout(function () { all.forEach(function (one) { SONGLOOK.fit(one.target); }); }, 0); });

  /** The simple looks: a cover and three lines in a box. The overlays make this card themselves; here it is for the choice in the dashboard. */
  function plain(node, what) {
    const cover = el("div", "songcover"), frame = el("span", "frame"), words = el("div", "words"), by = el("div", "by");
    picture(frame, what.cover, function () { frame.replaceChildren(ours("blank", svg(60, 60, NOTE))); });
    cover.append(frame);
    if (what.mark) cover.append(what.mark);
    write(by, what.why || what.by);
    words.append(el("div", "label", what.label), el("div", "title", what.title), by);
    node.className = "songbox text-content plain";
    node.replaceChildren(cover, words);
  }

  const SONGLOOK = {
    /** The designs, in the order of the Song Requests tab. */
    names: Object.keys(LOOKS),
    has(name) { return Object.prototype.hasOwnProperty.call(LOOKS, name); },
    /** Puts a look on a page (its body) or on one card of the choice in the dashboard. Answers whether that changed anything. */
    wear(node, look) {
      const name = "theme-" + String(look || "modern").replace(/\s+/g, "-"), before = node.className, others = before.split(/\s+/).filter(function (one) { return one && one !== "design" && !one.startsWith("theme-"); });
      const after = others.concat(name, SONGLOOK.has(look) ? "design" : []).join(" ");
      if (after !== before) node.className = after;
      return after !== before;
    },
    /** Shows a song on the card of a design. what: kind ("now", "yes" or "no"), label, title, by (a text or nodes), why (nodes, only for
        a "no"), cover, mark (a drawing that says yes or no) and paused. A card that shows the same kind already is only written anew,
        unless it is "fresh": then it arrives as a new one does. The node has to be in the page: the title is measured. */
    show(node, look, what, fresh) {
      const known = node.dataset, form = [look, what.kind, Boolean(what.by)].join(" ");
      if (fresh || what.kind === "no" || known.form !== form) { known.form = form; known.cover = what.cover || ""; draw(node, look, what); return; }
      const title = node.querySelector(".title"), by = node.querySelector(".by");
      node.querySelector(".label").textContent = what.label;
      title.dir = direction(what.title);
      title.firstElementChild.textContent = what.title;
      if (by) write(by, what.by);
      if (known.cover !== (what.cover || "")) { known.cover = what.cover || ""; draw(node, look, what); node.classList.add("kept"); }
      node.classList.toggle("paused", Boolean(what.paused));
      SONGLOOK.fit(node);
    },
    /** One card of the choice in the dashboard. The page there has styles of its own, so the card stands in a shadow root and loads ours. */
    sample(host, look, what) {
      const paint = function () {
        const stage = host.shadowRoot.lastElementChild, node = stage.firstElementChild;
        SONGLOOK.wear(stage, look);
        if (SONGLOOK.has(look)) SONGLOOK.show(node, look, host.what, true); else plain(node, host.what);
      };
      host.what = what;
      if (host.shadowRoot) { if (host.ready) paint(); return; }
      const root = host.attachShadow({ mode: "open" }), styles = el("link"), stage = el("div", "songstage");
      host.style.aspectRatio = "484 / 136";
      styles.rel = "stylesheet";
      styles.addEventListener("load", function () { host.ready = true; paint(); });
      styles.href = "/static/css/songlooks.css";
      stage.append(el("div"));
      root.append(styles, stage);
      tiles.observe(host);
      seen.observe(host);
    },
    /** A cover for songs that do not exist. */
    cover: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#2a1a6e"/><stop offset=".6" stop-color="#e0457b"/><stop offset="1" stop-color="#ffb35c"/></linearGradient></defs><path fill="url(#a)" d="M0 0h160v90H0z"/><circle cx="80" cy="50" r="22" fill="#ffe08a"/><path d="M0 62h160v28H0z" fill="#170f3d"/><path d="M70 62h20l26 28H44z" fill="#2c2266"/><path d="M79 66h2v5h-2zM78 76h4v9h-4z" fill="#ffe08a"/><path d="M0 62V40h12v10h10V32h14v30zM160 62V36h-12v12h-9V28h-13v34z" fill="#170f3d"/></svg>'),
    /** After a change of the size: a narrow card leaves something out, and a line that is too long moves along. */
    fit(node) {
      const title = node.querySelector(".title"), line = title && title.firstElementChild;
      node.classList.toggle("slim", node.offsetWidth < 340);
      if (!line || !node.classList.contains("runs")) return;
      const over = line.offsetWidth - title.clientWidth;
      line.classList.toggle("go", over > 2);
      line.style.setProperty("--far", (title.dir === "rtl" ? over : -over) + "px");
      line.style.animationDuration = (4 + over / 34).toFixed(1) + "s";
    },
  };
  window.SONGLOOK = SONGLOOK;
  // OBS often lets a source that is not shown run on without telling the browser: then nothing has to move.
  window.addEventListener("obsSourceVisibleChanged", function (event) { document.body.classList.toggle("still", (event.detail || {}).visible === false); });
})();
