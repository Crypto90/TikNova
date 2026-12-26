/* The card "One game, two streams" of the 3D Games tab: which other pictures a 3D game shows, each in a window of its own (tiknova/pictures.py),
   and where the webcam goes in them. The little drawings are laid out with the same sums as the pictures themselves (static/js/pictures.js), so what
   makes room here makes room there. The webcam can be dragged and pulled larger in them, and a game that is open follows at once. */
"use strict";
(function () {
  const { $, $$, api, post } = TN;
  const PANELS = {                                               // what the display looks like, roughly: [left, top, width, height] as shares of the part the game has
    tall: { all: [[0.04, 0.02, 0.92, 0.15], [0.04, 0.81, 0.92, 0.17]], plain: [[0.04, 0.02, 0.92, 0.12]], none: [] },
    wide: { all: [[0.02, 0.03, 0.21, 0.56], [0.77, 0.03, 0.21, 0.6]], plain: [[0.02, 0.03, 0.21, 0.3]], none: [] },
  };
  const boxOf = function (kind) { return $('[data-picture="' + kind + '"]'); };
  const put = function (node, at) { ["left", "top", "width", "height"].forEach(function (side, n) { node.style[side] = (at[n] * 100).toFixed(2) + "%"; }); };
  let sets = null, held = null, asked = 0; const waiting = {}, busy = function () { return held || asked || PICTURES.KINDS.some(function (kind) { return waiting[kind]; }); };      // busy: the webcam is being moved, or what was changed is still on its way. What the server says meanwhile is older than what one sees

  function draw(kind) {
    const box = boxOf(kind), set = sets[kind], full = PICTURES.full(kind, set), plan = PICTURES.plan(kind, set, full[0], full[1]), world = plan.world, cam = $("[data-cam]", box), sheet = $("[data-sheet]", box), scene = $("[data-scene]", box);
    const level = $$("#section-worlds [data-now-picture], #section-worlds .tn-level-picture").find(function (one) { return one.style.backgroundImage; });
    sheet.style.aspectRatio = full[0] + " / " + full[1]; put(scene, world); scene.style.backgroundImage = level ? level.style.backgroundImage : ""; sheet.classList.toggle("opacity-50", !set.on);
    $$("[data-panel]", box).forEach(function (panel, n) {
      const at = PANELS[kind][set.shows][n]; panel.classList.toggle("hidden", !at); if (!at) return;
      const high = full[1] * world[3], place = [at[0] * full[0], at[1] * high, at[2] * full[0], at[3] * high], within = plan.within, go = within ? PICTURES.beside(place, [within[0] * full[0], within[1] * high, within[2] * full[0], within[3] * high], high) : { y: 0, scale: 1 };
      put(panel, [at[0], (place[1] + go.y) / high, at[2] * go.scale, at[3] * go.scale]);
    });
    cam.classList.toggle("hidden", !plan.cam); if (plan.cam) put(cam, plan.cam);
  }
  function paint() {
    PICTURES.KINDS.forEach(function (kind) { const box = boxOf(kind); TN.form.fill(box, sets[kind]); $("[data-picture-more]", box).classList.toggle("opacity-50", !sets[kind].on); draw(kind); });
  }
  const store = async function (kind, changes) { let told = null; asked += 1; try { told = await post("/api/play/pictures", Object.assign({ kind: kind }, changes)); } finally { asked -= 1; } if (!busy()) { sets = told.pictures; paint(); } };
  /** While the webcam is dragged: at most five times a second, and the last word counts. */
  const soon = function (kind, now) {
    if (now) { clearTimeout(waiting[kind]); waiting[kind] = 0; store(kind, { cam: "free", at: sets[kind].at }); return; }
    if (!waiting[kind]) waiting[kind] = setTimeout(function () { waiting[kind] = 0; store(kind, { cam: "free", at: sets[kind].at }); }, 200);
  };
  /** The webcam somewhere else or as large as something else, in shares of the picture. From wherever it stood: one that is dragged stands where the streamer puts it. */
  function shift(kind, from, x, y, larger) {
    const set = sets[kind], at = from.slice();
    if (larger) { at[2] = Math.max(0.1, Math.min(1 - at[0], at[2] + x)); at[3] = Math.max(0.05, Math.min(1 - at[1], at[3] + y)); }
    else { at[0] = Math.max(0, Math.min(1 - at[2], at[0] + x)); at[1] = Math.max(0, Math.min(1 - at[3], at[1] + y)); }
    set.cam = "free"; set.at = at.map(function (share) { return Math.round(share * 10000) / 10000; }); $("[name='cam']", boxOf(kind)).value = "free"; draw(kind);
  }
  const where = function (kind) { const full = PICTURES.full(kind, sets[kind]); return PICTURES.webcam(kind, sets[kind], full[0], full[1]); };
  function touch(kind) {
    const cam = $("[data-cam]", boxOf(kind)), sheet = $("[data-sheet]", boxOf(kind));
    cam.addEventListener("pointerdown", function (event) {
      if (!sets) return; event.preventDefault(); cam.focus(); cam.setPointerCapture(event.pointerId);
      held = { kind: kind, x: event.clientX, y: event.clientY, from: where(kind), larger: !!event.target.closest("[data-corner]"), moved: false };
    });
    cam.addEventListener("pointermove", function (event) {
      if (!held || held.kind !== kind) return; const size = sheet.getBoundingClientRect();
      held.moved = held.moved || Math.hypot(event.clientX - held.x, event.clientY - held.y) > 2; if (!held.moved) return;      // only touched: a webcam at the top stays at the top
      shift(kind, held.from, (event.clientX - held.x) / size.width, (event.clientY - held.y) / size.height, held.larger); soon(kind);
    });
    const let_go = function () { if (!held || held.kind !== kind) return; const moved = held.moved; held = null; if (moved) soon(kind, true); };
    cam.addEventListener("pointerup", let_go); cam.addEventListener("pointercancel", let_go);
    cam.addEventListener("keydown", function (event) {
      const way = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[event.key]; if (!way) return;
      event.preventDefault(); shift(kind, where(kind), way[0], way[1], event.shiftKey); soon(kind);
    });
  }
  TN.pictures = {
    async show() {
      const told = await api("/api/play/pictures");
      if (!sets) { PICTURES.KINDS.forEach(touch); TN.socket.on("play_pictures", function (next) { if (busy()) return; sets = next.pictures; paint(); }); }      // also when a window is closed by hand: then it is switched off
      sets = told.pictures; $$("[data-own-window]").forEach(function (node) { node.classList.toggle("hidden", !told.app); }); $("#pictures-browser").classList.toggle("hidden", told.app); paint();
    },
    draw() { if (sets) PICTURES.KINDS.forEach(draw); },
  };
  TN.on("pictures.config", async function (input) { const box = input.closest("[data-picture]"), kind = box.dataset.picture, set = TN.form.read(box); if (set.cam === "free" && sets[kind].cam !== "free" && sets[kind].cam !== "none") set.at = where(kind); await store(kind, set); });      // a webcam that gets a free place begins where it stood
})();
