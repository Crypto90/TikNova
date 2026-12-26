/* Several pictures of one 3D game at once: a tall one for TikTok and a wide one for Twitch, each in a window of its own, while the streamer plays
   in the window of the game, also in fullscreen. The game runs once, is drawn once and is heard once. What the streamer has set comes from the server
   (tiknova/pictures.py), the same for every 3D game.

   How it works: the window of the game (the "main" one) opens the other windows itself, so all of them run in one engine and may reach into each other.
   The game draws a little more than its window shows (kit.cuts in static/js/play3d.js), and every other window is handed its part of that drawing, inside
   the graphics card, never compressed. The panels are not part of the drawing: another window is the same page (templates/overlays/_world.html), opened
   with ?view=tall or ?view=wide, which does not play and makes no sound but is told everything it has to show. So every picture has the layout of its own shape.

   Pure sums, for the pages, the dashboard's drawing and the checks (tests/pictures_check.mjs):
   PICTURES.webcam(kind, set, width, height)    where the streamer's webcam goes: [left, top, width, height] as shares of the window, or null
   PICTURES.plan(kind, set, width, height)      → { cam, world: the part of the window the game is shown in (same shares), within: the webcam as shares of that part, if it lies in it, cut: what of the drawing (see kit.cuts) }
   PICTURES.beside(box, cam, high)              how far a panel moves up or down, and how much smaller it gets, so that the webcam does not cover it: { y, scale }
   PICTURES.Drawing(kind, nodes, how)           the little drawing of a picture where the streamer sets it, with the webcam to drag (see there)

   The main window:
   PICTURES.play({ game, canvas, map, words })  opens and closes the windows as the streamer has set it, from now on. In the game of its own also page: the address of
                                                this page; name: what the windows are called, because both games share them; refused(why): none can be opened here
   PICTURES.tell(what, …)                       something every other picture has to show, too
   PICTURES.mirrored(loading)                   the loading screen, shown in every picture

   Another window:
   PICTURES.view                                "tall" or "wide", or "" in the main window
   PICTURES.join(show, gone, game)              asks the main window for its picture of this game; show[what](…) is called with what it tells, gone() when there is none */
(function () {
  "use strict";
  const PICTURES = {}, KINDS = ["tall", "wide"], FULL = { tall: [1080, 1920], wide: [1920, 1080] }, BROAD = 64 / 27;      // what is sold as 21:9: 2560 x 1080, or 1920 x 810
  const SAVING = 2 / 3;                                            // the picture that costs next to nothing: it shows less, and so hardly anything has to be drawn besides the window
  const HEART = { x0: -260, x1: 260, y0: -430, y1: 130 };          // where the robot is and what lies right before it, counted from the middle of the picture in dots of the stream: no webcam covers that
  const clamp = function (value, least, most) { return Math.max(least, Math.min(most, value)); };
  PICTURES.KINDS = KINDS; PICTURES.FULL = FULL;
  /** What a phone does not show of a tall picture, in parts of it: so much of either side, TikTok's head and its chat (the same numbers stand in _play.html). */
  PICTURES.SAFE = { side: 0.14, over: 0.125, under: 0.3 };
  const view = new URLSearchParams(window.location ? window.location.search : "").get("view");
  PICTURES.view = KINDS.includes(view) ? view : "";

  // ── The layout ──
  /** How large a picture is, in dots of the stream. The wide one can be as broad as the cinema ("21:9"), so that the streamer has room for a layout under it, or show that between black bars ("bars"). */
  PICTURES.full = function (kind, set) { return kind === "wide" && set.shape === "21:9" ? [1920, Math.round(1920 / BROAD)] : FULL[kind]; };
  PICTURES.webcam = function (kind, set, width, height) {
    const strip = clamp(width * 9 / 16 / height, 0.2, 0.42), low = set.shape === "21:9" ? 0.36 : 0.3, slim = clamp(low * height * 16 / 9 / width, 0.1, 0.45);      // a webcam as wide as the picture, or in a corner of it, in its own shape
    if (set.cam === "top") return [0, 0, 1, strip];
    if (set.cam === "bottom") return [0, 1 - strip, 1, strip];
    if (set.cam === "left") return [0, 1 - low, slim, low];
    if (set.cam === "right") return [1 - slim, 1 - low, slim, low];
    if (set.cam !== "free" || !Array.isArray(set.at)) return null;
    const w = clamp(+set.at[2] || 0, 0.1, 1), h = clamp(+set.at[3] || 0, 0.05, 1);
    return [clamp(+set.at[0] || 0, 0, 1 - w), clamp(+set.at[1] || 0, 0, 1 - h), w, h];
  };
  PICTURES.plan = function (kind, set, width, height) {
    const cam = PICTURES.webcam(kind, set, width, height), broad = kind === "wide" && (set.shape === "21:9" || set.shape === "bars"), part = broad && set.shape === "bars" ? clamp(width / BROAD / height, 0.4, 1) : 1, full = broad ? [1080 * BROAD, 1080] : FULL[kind];      // broad: as high as the window of the game, and more to its sides
    const more = Math.min(full[0] / width, full[1] / height / part) * (kind === "tall" && set.look === "saving" ? SAVING : 1);      // how many dots of the stream one dot of the window is
    let left = 0, top = (1 - part) / 2, right = 1, bottom = 1 - top, x = 0, y = 0, edge = false;
    // A webcam from edge to edge: the game has the rest of the window for itself, and behind the webcam nothing is drawn.
    if (cam && cam[2] > 0.97 && cam[3] <= 0.6) { if (cam[1] < 0.03) { top = Math.max(top, cam[1] + cam[3]); edge = true; } else if (cam[1] + cam[3] > 0.97) { bottom = Math.min(bottom, cam[1]); edge = true; } }
    else if (cam && cam[3] > 0.97 && cam[2] <= 0.6) { if (cam[0] < 0.03) { left = cam[0] + cam[2]; edge = true; } else if (cam[0] + cam[2] > 0.97) { right = cam[0]; edge = true; } }
    const world = [left, top, right - left, bottom - top], half = [world[2] * width * more / 2, world[3] * height * more / 2];
    if (cam && !edge) {                                            // one that lies in the picture: if it covers the robot, the picture moves aside, by as little as it can
      const c = { x0: (cam[0] - 0.5) * width * more, x1: (cam[0] + cam[2] - 0.5) * width * more, y1: (0.5 - cam[1]) * height * more, y0: (0.5 - cam[1] - cam[3]) * height * more }, small = Math.min(1, half[0] / 540), heart = { x0: HEART.x0 * small, x1: HEART.x1 * small, y0: HEART.y0 * small, y1: HEART.y1 * small };
      if (c.x0 < heart.x1 && c.x1 > heart.x0 && c.y0 < heart.y1 && c.y1 > heart.y0) {
        const ways = [[c.x0 - heart.x1, 0], [c.x1 - heart.x0, 0], [0, c.y0 - heart.y1], [0, c.y1 - heart.y0]].filter(function (way) { return heart.x0 + way[0] > -half[0] && heart.x1 + way[0] < half[0] && heart.y0 + way[1] > -half[1] && heart.y1 + way[1] < half[1]; });      // where the robot goes in the picture
        ways.sort(function (a, b) { return Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]); }); if (ways.length) { x = -ways[0][0]; y = -ways[0][1]; }
      }
    }
    return { cam: cam, world: world, within: cam && !edge ? [(cam[0] - left) / world[2], (cam[1] - top) / world[3], cam[2] / world[2], cam[3] / world[3]] : null, cut: { x0: x - half[0], y0: y - half[1], x1: x + half[0], y1: y + half[1] } };
  };
  /** box and cam: [left, top, width, height] in dots of the window; high: how much of the window is there for the panel. */
  PICTURES.beside = function (box, cam, high) {
    const gap = high * 0.012, stays = { y: 0, scale: 1 };
    if (!cam || !box[2] || !box[3] || box[0] >= cam[0] + cam[2] || box[0] + box[2] <= cam[0] || box[1] >= cam[1] + cam[3] + gap || box[1] + box[3] <= cam[1] - gap) return stays;
    const over = cam[1] - gap * 2, under = high - cam[1] - cam[3] - gap * 2, below = under >= over, room = Math.max(1, below ? under : over), scale = clamp(room / box[3], 0.4, 1), tall = box[3] * scale;
    return { y: (below ? Math.max(cam[1] + cam[3] + gap, Math.min(box[1], high - gap - tall)) : clamp(box[1], gap, Math.max(gap, cam[1] - gap - tall))) - box[1], scale: scale };
  };

  // ── The little drawing of a picture, where the streamer sets it ──
  const PANELS = {                                                 // what the display looks like, roughly: [left, top, width, height] as shares of the part the game has
    tall: { all: [[0.04, 0.02, 0.92, 0.15], [0.04, 0.81, 0.92, 0.17]], plain: [[0.04, 0.02, 0.92, 0.12]], none: [] },
    wide: { all: [[0.02, 0.03, 0.21, 0.56], [0.77, 0.03, 0.21, 0.6]], plain: [[0.02, 0.03, 0.21, 0.3]], none: [] },
  };
  /** Laid out with the same sums as the picture itself, so what makes room here makes room there. The webcam in it can be dragged and pulled larger.
      nodes: { sheet: the picture, scene: the game in it, panels: [two of the display], cam, corner: what the webcam is pulled larger by }
      how: { set(): the settings, moved(changes): the webcam is somewhere else, told a few times a second while it is dragged and once more when it is let go }
      → { draw(), where(): the webcam now, shift(x, y, larger): move it by so much, in shares of the picture, held(): it is being moved, and what the server says now is older } */
  PICTURES.Drawing = function (kind, nodes, how) {
    const cam = nodes.cam, put = function (node, at) { ["left", "top", "width", "height"].forEach(function (side, n) { node.style[side] = (at[n] * 100).toFixed(2) + "%"; }); };
    let hand = null, waiting = 0;
    const draw = function () {
      const set = how.set(), full = PICTURES.full(kind, set), plan = PICTURES.plan(kind, set, full[0], full[1]), world = plan.world;
      nodes.sheet.style.aspectRatio = full[0] + " / " + full[1]; put(nodes.scene, world);
      nodes.panels.forEach(function (panel, n) {
        const at = PANELS[kind][set.shows][n]; panel.classList.toggle("hidden", !at); if (!at) return;
        const high = full[1] * world[3], place = [at[0] * full[0], at[1] * high, at[2] * full[0], at[3] * high], within = plan.within, go = within ? PICTURES.beside(place, [within[0] * full[0], within[1] * high, within[2] * full[0], within[3] * high], high) : { y: 0, scale: 1 };
        put(panel, [at[0], (place[1] + go.y) / high, at[2] * go.scale, at[3] * go.scale]);
      });
      cam.classList.toggle("hidden", !plan.cam); if (plan.cam) put(cam, plan.cam);
    };
    const where = function () { const set = how.set(), full = PICTURES.full(kind, set); return PICTURES.webcam(kind, set, full[0], full[1]); };
    const tell = function () { waiting = 0; how.moved({ cam: "free", at: how.set().at }); };
    const soon = function () { if (!waiting) waiting = setTimeout(tell, 200); };      // at most five times a second
    /** From wherever it stood: one that is dragged stands where the streamer puts it. */
    const move = function (from, x, y, larger) {
      const at = from.slice(), set = how.set();
      if (larger) { at[2] = clamp(at[2] + x, 0.1, 1 - at[0]); at[3] = clamp(at[3] + y, 0.05, 1 - at[1]); } else { at[0] = clamp(at[0] + x, 0, 1 - at[2]); at[1] = clamp(at[1] + y, 0, 1 - at[3]); }
      set.cam = "free"; set.at = at.map(function (share) { return Math.round(share * 10000) / 10000; }); draw();
    };
    cam.addEventListener("pointerdown", function (event) {
      if (!how.set()) return; event.preventDefault(); cam.focus(); cam.setPointerCapture(event.pointerId);
      hand = { x: event.clientX, y: event.clientY, from: where(), larger: event.target === nodes.corner, moved: false };
    });
    cam.addEventListener("pointermove", function (event) {
      if (!hand) return; const size = nodes.sheet.getBoundingClientRect();
      hand.moved = hand.moved || Math.hypot(event.clientX - hand.x, event.clientY - hand.y) > 2; if (!hand.moved) return;      // only touched: a webcam at the top stays at the top
      move(hand.from, (event.clientX - hand.x) / size.width, (event.clientY - hand.y) / size.height, hand.larger); soon();
    });
    const loose = function () { if (!hand) return; const moved = hand.moved; hand = null; if (moved) { clearTimeout(waiting); tell(); } };      // the last word counts
    cam.addEventListener("pointerup", loose); cam.addEventListener("pointercancel", loose);
    return { draw: draw, where: where, held: function () { return hand !== null || waiting !== 0; }, shift: function (x, y, larger) { const from = where(); if (from) { move(from, x, y, larger); soon(); } } };
  };

  // ── Names in the air: every picture hangs them up itself ──
  /** A picture that shows names: `at` says for a place in the drawing (dots of the stream, from the middle) where it is in this window. */
  const Sheet = function (doc, before) {
    const box = doc.createElement("div"), had = new Map(); box.id = "names"; box.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;isolation:isolate"; if (doc.body.names) doc.body.names.remove(); doc.body.names = box; before.after(box);      // those from before the page of the game was loaded anew are still there, and nobody else takes them away. Isolated: the nearer name lies over the farther one, but none of them over a panel
    return { box: box, away: function () { box.remove(); had.clear(); },
      draw: function (names, cut, width, height, tall) {      // tall: this is the picture for phones, also where a webcam leaves the game a part that is wider than high
        const now = new Set(), k = width / (cut.x1 - cut.x0), side = tall ? width * PICTURES.SAFE.side : 0;      // up to 12 of 100 parts of a tall picture are cut off on the longest phones, and a little air
        names.forEach(function (one) {
          const wide = one.wide * k, high = one.high * k; let x = (one.x - cut.x0) * k, y = (cut.y1 - one.y) * k; if (x < 0 || x > width || y < -high || y > height + high) return;      // who is not in this picture has no name in it
          x = wide < width - 2 * side ? clamp(x, side + wide / 2, width - side - wide / 2) : width / 2; y = high < height ? clamp(y, high / 2, height - high / 2) : height / 2;      // and a name is never cut off at the edge
          let it = had.get(one.sprite); const from = one.sprite.userData.canvas, map = one.sprite.material.map;
          if (!it) { const node = doc.createElement("canvas"); node.width = from.width; node.height = from.height; node.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform"; box.appendChild(node); it = { node: node, version: -1 }; had.set(one.sprite, it); }
          if (it.version !== map.version) { it.version = map.version; const g = it.node.getContext("2d"); g.clearRect(0, 0, from.width, from.height); g.drawImage(from, 0, 0); }      // the profile picture has come
          Object.assign(it.node.style, { transform: "translate(" + (x - wide / 2).toFixed(1) + "px," + (y - high / 2).toFixed(1) + "px) scale(" + (wide / from.width).toFixed(4) + "," + (high / from.height).toFixed(4) + ")", opacity: String(clamp(one.solid, 0, 1)), zIndex: String(Math.max(1, Math.round(9000 - one.far * 10))) });
          now.add(one.sprite);
        });
        had.forEach(function (it, sprite) { if (!now.has(sprite)) { it.node.remove(); had.delete(sprite); } });
      } };
  };
  /** Where the names of the scene are in the drawing. */
  PICTURES.names = function (kit) {
    const THREE = kit.THREE, camera = kit.camera, near = (kit.tall ? 960 : 540) / Math.tan(camera.fov * Math.PI / 360), at = new THREE.Vector3(), size = new THREE.Vector3(), list = [];
    window.P3.names.all.forEach(function (sprite) {
      let one = sprite; while (one && one !== kit.scene) { if (!one.visible) return; one = one.parent; } if (!one) return;
      at.setFromMatrixPosition(sprite.matrixWorld).applyMatrix4(camera.matrixWorldInverse); size.setFromMatrixScale(sprite.matrixWorld); const far = -at.z; if (far < 0.4) return;
      const wide = size.x / far * near, high = size.y / far * near, less = window.P3.names.least(sprite, wide, high);
      list.push({ sprite: sprite, x: at.x / far * near, y: at.y / far * near, wide: wide * less, high: high * less, far: far, solid: sprite.material.opacity });
    });
    return list;
  };

  // ── The main window ──
  const book = {}, views = new Map(), windows = new Map(), closed = new Map();      // what was told last, the pictures that have joined, their windows, and since when one of them is gone
  let given = null, kit = null, wanted = {}, stream = null, sheet = null, reach = 0, level = 0, frames = 0, slow = 0, way = "", ask = null, waits = false; const opening = new Set(), blocked = new Set(); let turn = Promise.resolve();
  const post = function (path, data) { return fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(function (answer) { return answer.json(); }); };
  const each = function (run) { views.forEach(function (one, kind) { try { run(one, kind); } catch (error) { console.warn("[TikNova] a picture could not be reached", error); } }); };      // its window may close at any moment

  PICTURES.tell = function (what) {
    const told = Array.prototype.slice.call(arguments, 1);
    if (what === "hud") book.hud = Object.assign(book.hud || {}, told[0]); else if (what !== "line" && what !== "cannons") book[what] = told;
    each(function (one) { one.show[what].apply(null, told); });
    if (what === "paint" && waits && told[0].enabled) { waits = false; obey(wanted); }      // the streamer plays this game again: its pictures come back
  };
  PICTURES.mirrored = function (loading) {
    if (PICTURES.view) return loading;
    const all = {}; book.loading = { share: 0, key: "", open: false };
    all.to = function (share, key) { loading.to(share, key); Object.assign(book.loading, { share: Math.max(share, book.loading.share), key: key || book.loading.key }); each(function (one) { one.show.loading("to", share, key); }); };
    ["open", "close", "away", "back"].forEach(function (how) { all[how] = function () { Object.assign(book.loading, { open: how === "open" || how === "away" }, how === "close" ? { share: 0, key: "" } : {}); each(function (one) { one.show.loading(how); }); return loading[how](); }; });
    return all;
  };
  /** The parts of the drawing the other windows need, whenever one of them, its settings or the game have changed. */
  const lay = function () {
    if (!kit) return; const cuts = []; let sharp = 0;
    each(function (one, kind) { const w = one.win.innerWidth, h = one.win.innerHeight; if (w > 40 && h > 40) one.plan = PICTURES.plan(kind, one.set, w, h); one.laid = null; if (one.plan) sharp = Math.max(sharp, one.plan.world[2] * w * (one.win.devicePixelRatio || 1) / (one.plan.cut.x1 - one.plan.cut.x0)); if (one.plan) cuts.push(kind === "tall" ? { x0: one.plan.cut.x0 + Math.min(0, reach), y0: one.plan.cut.y0, x1: one.plan.cut.x1 + Math.max(0, reach), y1: one.plan.cut.y1 } : one.plan.cut); });
    window.P3.names.apart(cuts.length > 0); window.P3.names.hide(Array.from(views.values()).some(function (one) { return one.set.shows !== "all"; })); kit.cuts(cuts, sharp);
    if (cuts.length && !sheet) sheet = Sheet(document, given.canvas); else if (!cuts.length && sheet) { sheet.away(); sheet = null; }
    if (!cuts.length && stream) { stream.getTracks().forEach(function (track) { track.stop(); }); stream = null; }
  };
  /** What a picture shows in this moment. Where the game has put the robot aside, to make room for a panel in its own window (kit.lead), a tall picture goes along: it
      would cut the robot in half. */
  const shown = function (one, kind) { const by = kind === "tall" && reach ? Math.sign(reach) * clamp(kit.lead * Math.sign(reach), 0, Math.abs(reach)) : 0, cut = one.plan.cut; return by ? { x0: cut.x0 + by, y0: cut.y0, x1: cut.x1 + by, y1: cut.y1 } : cut; };
  const follow = function () {                                     // how far it may have to go along: the drawing is made wide enough once, not in every picture
    const far = Math.abs(kit.lead) > 4 ? Math.sign(kit.lead) * Math.ceil(Math.abs(kit.lead) / 120) * 120 : 0; level = far ? 0 : level + 1;
    if (far && (Math.sign(far) !== Math.sign(reach) || Math.abs(far) > Math.abs(reach)) || !far && reach && level > 30) { reach = far; setTimeout(lay, 0); }      // not now: the picture that has just been drawn would be gone
  };
  /** How the drawing gets into another window. Copied inside the graphics card where the engine does that (Chrome, Edge and what is built on them). Safari's engine, which every
      Mac app has, would fetch it out of the card and back, 27 thousandths of a second for each picture: there the canvas is shown as a film of itself, which costs nothing.
      An engine nobody has thought of is found out by the clock. */
  const copy = function (one, cut) {
    const all = kit.wider, canvas = given.canvas; if (!all) return;
    if (!way) way = /Apple/.test(navigator.vendor || "") && canvas.captureStream ? "film" : "copy";
    const left = all.x + cut.x0 * all.dot, top = all.y - cut.y1 * all.dot, wide = (cut.x1 - cut.x0) * all.dot, high = (cut.y1 - cut.y0) * all.dot;
    if (way === "film") {
      if (!stream) stream = canvas.captureStream();
      if (one.laid === all && one.at === cut.x0 && one.film && one.film.srcObject === stream) return;
      one.laid = all; one.at = cut.x0; if (!one.film) one.film = one.show.film();
      if (one.film.srcObject !== stream) { one.film.srcObject = stream; const plays = one.film.play(); if (plays && plays.catch) plays.catch(function () { /* its window has just closed */ }); }
      Object.assign(one.film.style, { left: -left / wide * 100 + "%", top: -top / high * 100 + "%", width: all.width / wide * 100 + "%", height: all.height / high * 100 + "%" }); return;
    }
    const sheet_ = one.show.canvas(), ratio = one.win.devicePixelRatio || 1, w = Math.max(2, Math.round(Math.min(wide, one.plan.world[2] * one.win.innerWidth * ratio))), h = Math.max(2, Math.round(w * high / wide));
    if (sheet_.width !== w || sheet_.height !== h) { sheet_.width = w; sheet_.height = h; one.pen = null; }
    if (!one.pen) { one.pen = sheet_.getContext("2d", { alpha: false }); one.pen.imageSmoothingQuality = "high"; }
    const from = performance.now(); one.pen.drawImage(canvas, left, top, wide, high, 0, 0, w, h);
    slow += ((performance.now() - from) - slow) * 0.05; if (slow > 6 && frames > 120 && canvas.captureStream) { way = "film"; each(function (other) { other.laid = null; other.pen = null; }); }
  };
  const drawn = function () {                                      // after every picture of the game
    if (!views.size) return; frames += 1;
    const names = PICTURES.names(kit), half = [(kit.tall ? 960 : 540) * kit.camera.aspect, kit.tall ? 960 : 540];
    if (sheet) sheet.draw(names, { x0: -half[0], x1: half[0], y0: -half[1], y1: half[1] }, window.innerWidth, window.innerHeight, window.innerHeight > window.innerWidth);
    each(function (one, kind) {
      if (one.win.closed || !one.plan) return; const cut = shown(one, kind); copy(one, cut);
      if (one.set.shows === "all") one.sheet.draw(names, cut, one.plan.world[2] * one.win.innerWidth, one.plan.world[3] * one.win.innerHeight, kind === "tall"); else one.sheet.draw([], cut, 1, 1);
      if (frames % 12 === 0 && given.map && one.set.shows !== "none") one.show.map(given.map);
    });
    follow();
  };
  if (window.P3) window.P3.booted = function (made) { kit = made; kit.after = drawn; if (views.size) lay(); };      // the game draws

  const part = function (kind) { const one = views.get(kind); views.delete(kind); if (one) try { one.win.removeEventListener("resize", one.sized); } catch (error) { /* it is gone */ } lay(); };
  /** Another window has loaded its page and asks for its picture, and goes on asking: true at once when it has it. The same window with a new page is another one. Not before the settings are here: until then nobody knows what it must not show. */
  PICTURES.joined = function (win, kind, show, game) {
    if (game && given && game !== given.game) return false;      // it still shows the other game: its window is just going over to this one
    if (!given || !KINDS.includes(kind) || !wanted[kind]) return false; if (views.has(kind)) { if (views.get(kind).win === win && views.get(kind).show === show) return true; part(kind); }
    const one = { win: win, show: show, set: wanted[kind] || {}, plan: null, laid: null, film: null, pen: null, sized: function () { if (views.get(kind) === one) lay(); } };
    one.sheet = Sheet(win.document, show.place()); windows.set(kind, win); closed.delete(kind); show.set(one.set);
    if (book.where) show.where.apply(null, book.where); if (book.paint) show.paint.apply(null, book.paint); if (book.count) show.count.apply(null, book.count); if (book.hud) show.hud(book.hud); if (book.copied) show.copied.apply(null, book.copied);
    show.loading("to", book.loading.share, book.loading.key); if (book.loading.open) show.loading("away");
    win.addEventListener("resize", one.sized); views.set(kind, one); lay(); return true;
  };

  const open = function (kind) {
    if (opening.has(kind) || views.has(kind)) return; opening.add(kind);
    // One after the other: not every system says which address the window is for that it is asked to open, so the one that was announced last has to be the one that comes.
    turn = turn.then(function () { return post("/api/play/picture", { game: given.game, kind: kind }); }).then(function (told) {      // the server keeps where this window was, and tells the program that opens it
      if (!told.success && given.refused) given.refused(told.error);
      if (told.waits) waits = true;                                // another game is being played, and this one is only still open: that one has the pictures now
      if (told.waits || !told.success || views.has(kind) || !wanted[kind] || !wanted[kind].on) return;
      const app = new URLSearchParams(window.location.search).has("app") ? "&app=1" : "", win = window.open((given.page || "/overlay/" + given.game) + "?view=" + kind + app, (given.name || "tiknova-" + given.game) + "-" + kind, "popup=1,width=" + told.width + ",height=" + told.height);
      if (win) { windows.set(kind, win); blocked.delete(kind); if (window.focus) window.focus(); } else blocked.add(kind);      // a browser only opens a window when somebody clicks
      asking();
    }).catch(function (error) { console.warn("[TikNova] the other picture could not be opened", error); }).finally(function () { opening.delete(kind); });
  };
  const shut = function (kind) { const win = windows.get(kind); windows.delete(kind); closed.delete(kind); blocked.delete(kind); part(kind); if (win && !win.closed) try { win.close(); } catch (error) { /* it was faster */ } asking(); };
  const asking = function () {                                     // only in a browser: there the streamer opens the other windows with a click
    if (!blocked.size) { if (ask) { ask.remove(); ask = null; } return; }
    if (ask) return; ask = document.createElement("button"); ask.type = "button"; ask.id = "more-pictures"; ask.textContent = given.words.open;
    ask.addEventListener("click", function () { Array.from(blocked).forEach(function (kind) { blocked.delete(kind); open(kind); }); ask.blur(); }); document.body.appendChild(ask);
  };
  const obey = function (pictures) {
    wanted = pictures || {};
    KINDS.forEach(function (kind) { const set = wanted[kind]; if (!set || !set.on) { if (windows.has(kind) || blocked.has(kind)) shut(kind); } else if (views.has(kind)) { const one = views.get(kind); one.set = set; one.show.set(set); } else if (!windows.has(kind)) open(kind); });
    if (views.size) lay();
  };
  /** A window the streamer has closed is switched off, so it does not come back by itself. Not at once: when the game itself is being closed, its other windows close
      a moment before this page is gone, and next time they should be there again. And not while another game with the same settings is being played: the server knows. */
  const watch = function () {
    windows.forEach(function (win, kind) {
      if (!win.closed) { closed.delete(kind); return; } if (views.has(kind)) part(kind);
      if (!closed.has(kind)) { closed.set(kind, performance.now()); return; } if (performance.now() - closed.get(kind) < 2000) return;
      windows.delete(kind); closed.delete(kind); if (wanted[kind] && wanted[kind].on) { wanted[kind] = Object.assign({}, wanted[kind], { on: false }); post("/api/play/pictures", { kind: kind, on: false, game: given.game }).then(function (told) { if (told.waits) { waits = true; wanted = told.pictures; } }).catch(function () { /* the app has ended */ }); }
    });
  };
  PICTURES.play = function (options) {
    if (given || PICTURES.view || window.obsstudio) return; given = options;      // in OBS the game is a source, and a source opens no windows
    window.TN.on("play_pictures", function (told) { obey(told.pictures); }); setInterval(watch, 500);
    fetch("/api/play/pictures").then(function (answer) { return answer.json(); }).then(function (told) { if (told.success) obey(told.pictures); }).catch(function () { /* then there is one picture, as always */ });
  };

  // ── Another window ──
  /** Every picture has exactly the shape of its stream. A window of the app cannot be pulled larger at all (tiknova/picturewindow.py, windows/GameWindow.cs); one of a
      browser can, so it goes back to its size as soon as the streamer lets go. Once each time: a browser that does not do it is left alone. → what to call with the settings. */
  const keep = function () {
    if (!window.opener || !window.resizeTo || new URLSearchParams(window.location.search).has("app")) return function () {};
    let size = null, waiting = 0, last = -1e9;
    const back = function () {
      clearTimeout(waiting); waiting = setTimeout(function () {
        if (performance.now() - last < 1500 || Math.abs(window.innerWidth - size[0]) < 2 && Math.abs(window.innerHeight - size[1]) < 2) return;
        last = performance.now(); window.resizeTo(size[0] + window.outerWidth - window.innerWidth, size[1] + window.outerHeight - window.innerHeight);
      }, 400);
    };
    window.addEventListener("resize", function () { if (size) back(); });
    return function (set) { const full = PICTURES.full(PICTURES.view, set), wide = size ? size[0] : Math.round(Math.min(window.innerWidth, window.innerHeight * full[0] / full[1])); size = [wide, Math.round(wide * full[1] / full[0])]; back(); };
  };
  PICTURES.join = function (show, gone, game) {
    let main = null, since = performance.now(), told = false;
    try { main = window.opener || (window.parent !== window ? window.parent : null); } catch (error) { main = null; }      // the window that opened it, or the page that shows it in a frame
    if (!main) { gone(); return; } const sized = keep(), set = show.set; show.set = function (next) { set(next); sized(next); };
    const look = function () {
      let there = false;
      try { if (main.closed) { window.close(); return; } there = !!main.PICTURES && main.PICTURES.joined(window, PICTURES.view, show, game); } catch (error) { there = false; }
      if (there) { since = performance.now(); told = false; } else if (!told && performance.now() - since > 12000) { told = true; gone(); }      // the game is loading its page anew, or it is not there any more
    };
    look(); setInterval(look, 400);
    ["keydown", "keyup"].forEach(function (what) {                 // the streamer has clicked into this window and goes on playing: the keys are meant for the game
      window.addEventListener(what, function (event) {
        try { const key = new main.KeyboardEvent(what, { code: event.code, key: event.key, repeat: event.repeat, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey, bubbles: true, cancelable: true }); main.document.body.dispatchEvent(key); if (key.defaultPrevented) event.preventDefault(); } catch (error) { /* the game is gone */ }
      });
    });
  };
  window.PICTURES = PICTURES;
})();
