/* The card "One game, two streams" of the 3D Games tab: which other pictures a 3D game shows, each in a window of its own (tiknova/pictures.py),
   and where the webcam goes in them. The little drawings, in which the webcam is dragged and pulled larger, are PICTURES.Drawing (static/js/pictures.js),
   because VacuumAdventure without TikNova has them, too. A game that is open follows at once. */
"use strict";
(function () {
  const { $, $$, api, post } = TN;
  const boxOf = function (kind) { return $('[data-picture="' + kind + '"]'); }, drawings = {};
  const held = function () { return PICTURES.KINDS.some(function (kind) { return drawings[kind].held(); }); };
  let sets = null, asked = 0; const busy = function () { return asked || held(); };      // the webcam is being moved, or what was changed is still on its way. What the server says meanwhile is older than what one sees

  function draw(kind) {
    const box = boxOf(kind), level = $$("#section-worlds [data-now-picture], #section-worlds .tn-level-picture").find(function (one) { return one.style.backgroundImage; });
    drawings[kind].draw(); $("[data-scene]", box).style.backgroundImage = level ? level.style.backgroundImage : ""; $("[data-sheet]", box).classList.toggle("opacity-50", !sets[kind].on);
  }
  function paint() {
    PICTURES.KINDS.forEach(function (kind) { const box = boxOf(kind); TN.form.fill(box, sets[kind]); $("[data-picture-more]", box).classList.toggle("opacity-50", !sets[kind].on); draw(kind); });
  }
  const store = async function (kind, changes) { let told = null; asked += 1; try { told = await post("/api/play/pictures", Object.assign({ kind: kind }, changes)); } finally { asked -= 1; } if (!busy()) { sets = told.pictures; paint(); } };
  function touch(kind) {
    const box = boxOf(kind), cam = $("[data-cam]", box);
    drawings[kind] = PICTURES.Drawing(kind, { sheet: $("[data-sheet]", box), scene: $("[data-scene]", box), panels: $$("[data-panel]", box), cam: cam, corner: $("[data-corner]", box) }, {
      set: function () { return sets && sets[kind]; }, moved: function (changes) { $("[name='cam']", box).value = "free"; store(kind, changes); },
    });
    cam.addEventListener("keydown", function (event) {
      const way = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[event.key]; if (!way) return;
      event.preventDefault(); drawings[kind].shift(way[0], way[1], event.shiftKey);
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
  TN.on("pictures.config", async function (input) { const box = input.closest("[data-picture]"), kind = box.dataset.picture, set = TN.form.read(box); if (set.cam === "free" && sets[kind].cam !== "free" && sets[kind].cam !== "none") set.at = drawings[kind].where(); await store(kind, set); });      // a webcam that gets a free place begins where it stood
})();
