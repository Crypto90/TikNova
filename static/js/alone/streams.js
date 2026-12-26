/* The page "One game, two streams" of the start screen: which other pictures the game shows, a tall one for TikTok and a wide one for Twitch, each in a
   window of its own, and where the webcam goes in them. What it sets is kept by the program (tiknova/pictures.py), and the game follows at once
   (static/js/pictures.js). TikNova has the same as a card (static/js/dashboard/pictures.js); its drawing with the webcam to drag is the same one.

     ALONE.streams.make(kit)     builds the page out of the parts of menu.js
     ALONE.streams.said()        which of them are on, for the line that leads here
     ALONE.streams.changed       menu.js puts a function here: something is different now

   A controller has no mouse: with "Where I put it" there are buttons that move the webcam and make it larger, too. */
(function () {
  "use strict";
  const say = TN.say, KINDS = PICTURES.KINDS, NAMES = { tall: "TikTok", wide: "Twitch" }, STEP = 0.04;
  const streams = ALONE.streams = { changed: null }, drawings = {};
  let sets = null, app = false, asked = null, turn = Promise.resolve(), waiting = 0;
  const told = function (answer) { if (waiting || !answer || !answer.pictures || KINDS.some(function (kind) { return drawings[kind] && drawings[kind].held(); })) return; sets = answer.pictures; if (answer.app !== undefined) app = answer.app; if (streams.changed) streams.changed(); };
  const look = function () { if (!asked) asked = fetch("/api/play/pictures").then(function (answer) { return answer.json(); }).then(told).catch(function () { asked = null; }); return asked; };
  const set = function (kind, changes) {
    Object.assign(sets[kind], changes); if (streams.changed) streams.changed();      // seen at once, and the program has the last word
    // One after the other, and only the last answer counts: an earlier one does not know yet what was chosen after it.
    waiting += 1; turn = turn.then(function () { return fetch("/api/play/pictures", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ kind: kind }, changes)) }); }).then(function (answer) { return answer.json(); }).catch(function () { return null; /* the program has ended */ }).then(function (answer) { waiting -= 1; told(answer); });
  };
  TN.on("play_pictures", told);                                    // a window that is closed by hand is switched off
  look();
  streams.said = function () { const on = sets ? KINDS.filter(function (kind) { return sets[kind].on; }) : []; return on.length ? on.map(function (kind) { return NAMES[kind]; }).join(" + ") : say("Off"); };

  const CAMS = { tall: [["none", say("No webcam")], ["top", say("At the top")], ["bottom", say("At the bottom")], ["free", say("Where I put it")]], wide: [["none", say("No webcam")], ["left", say("Bottom left")], ["right", say("Bottom right")], ["free", say("Where I put it")]] };
  const LOOKS = [["broad", say("The whole view")], ["saving", say("Closer, for a slower computer")]];
  const SHAPES = [["16:9", say("16:9, fills the stream")], ["21:9", say("21:9, with room for your layout below")], ["bars", say("21:9 with black bars above and below")]];
  const WAYS = [["left", "M19 12H5M11 6l-6 6 6 6", -1, 0, say("Webcam further to the left")], ["right", "M5 12h14M13 6l6 6-6 6", 1, 0, say("Webcam further to the right")], ["up", "M12 19V5M6 11l6-6 6 6", 0, -1, say("Webcam higher")], ["down", "M12 5v14M6 13l6 6 6-6", 0, 1, say("Webcam lower")],
    ["less", "M5 12h14", -1, -1, say("Webcam smaller")], ["more", "M5 12h14M12 5v14", 1, 1, say("Webcam larger")]];

  const CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.500" y="6" width="13" height="12" rx="2.500"/><path d="M15.500 10.500 21.500 7v10l-6-3.500"/></svg>';

  streams.make = function (kit) {
    if (!sets) { const at = kit.body, wait = kit.el("p", "remark", say("One moment…")); at.appendChild(wait); look().then(function () { if (sets && wait.parentNode === at) { wait.remove(); streams.make(kit); if (streams.changed) streams.changed(); } }); return; }
    const el = kit.el, two = el("div", "two", ""); two.style.marginTop = 0;
    /** One of a few, each a button with its words. what: { key, word, all: [[value, word]], now(), set(value) } */
    const which = function (what) {
      const group = el("div", "which", ""), row = el("div", "", ""); group.setAttribute("role", "group"); group.setAttribute("aria-label", what.word); group.append(el("b", "", what.word), row);
      what.all.forEach(function (one) { const b = kit.button("", what.key + "-" + one[0], function () { what.set(one[0]); }); b.textContent = one[1]; kit.update(function () { b.setAttribute("aria-pressed", String(what.now() === one[0])); }); row.appendChild(b); });
      return group;
    };
    KINDS.forEach(function (kind) {
      const now = function () { return sets[kind]; }, sheet = el("div", "sheet " + kind, ""), scene = el("i", "", ""), cam = el("div", "cam", ""), corner = el("s", "", ""), panels = [el("u", "", ""), el("u", "", "")], half = el("div", "stream" + (kind === "wide" ? " wide-first" : ""), ""), side = el("div", "", "");
      cam.innerHTML = CAMERA; cam.appendChild(corner); cam.tabIndex = -1; sheet.setAttribute("aria-hidden", "true"); panels.forEach(function (panel) { scene.appendChild(panel); }); sheet.append(scene, cam);
      const drawing = drawings[kind] = PICTURES.Drawing(kind, { sheet: sheet, scene: scene, panels: panels, cam: cam, corner: corner }, { set: now, moved: function (changes) { set(kind, changes); } });
      const moves = el("div", "moves", ""); moves.setAttribute("role", "group"); moves.setAttribute("aria-label", say("Your webcam"));
      WAYS.forEach(function (way, n) {
        const b = kit.button("", kind + "-" + way[0], function () { drawing.shift(way[2] * STEP, way[3] * STEP, n > 3); }); b.setAttribute("aria-label", way[4]); b.title = way[4];
        b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + way[1] + '"/></svg>'; moves.appendChild(b);
      });
      const shows = kind === "tall" ? "all" : "plain";             // whose viewers are seen in which picture is decided there (templates/overlays/_world.html): nothing of TikTok gets into the one for Twitch
      side.append(
        which({ key: kind + "-cam", word: say("Your webcam"), all: CAMS[kind], now: function () { return now().cam; }, set: function (cam) { set(kind, cam === "free" && now().cam !== "free" && now().cam !== "none" ? { cam: cam, at: drawing.where() } : { cam: cam }); } }), moves,
        kind === "tall" ? which({ key: "tall-look", word: say("How much of the game"), all: LOOKS, now: function () { return now().look; }, set: function (look) { set(kind, { look: look }); } })
          : which({ key: "wide-shape", word: say("Shape"), all: SHAPES, now: function () { return now().shape; }, set: function (shape) { set(kind, { shape: shape }); } }),
        kit.flip({ key: kind + "-shows", word: say("Show time and progress"), on: function () { return now().shows !== "none"; }, set: function (on) { set(kind, { shows: on ? shows : "none" }); } }),
        app ? kit.flip({ key: kind + "-whole", word: say("As large as the stream, even over the edge of the screen"), on: function () { return now().whole; }, set: function (on) { set(kind, { whole: on }); } }) : "");
      half.append(sheet, side);
      const whole = kit.box("", [kit.flip({ key: kind + "-on", word: kind === "tall" ? say("Tall picture for TikTok") : say("Wide picture for Twitch"), on: function () { return now().on; }, set: function (on) { set(kind, { on: on }); } }), half], "streams");
      kit.update(function () { drawing.draw(); scene.style.backgroundImage = 'url("' + kit.picture() + '")'; half.classList.toggle("off", !now().on); moves.hidden = now().cam !== "free"; });
      two.appendChild(whole);
    });
    kit.body.append(two, el("p", "remark", say("The windows open with the game and come back where they were. Close one, and it is switched off here. In TikTok LIVE Studio or OBS, choose the window with the name of the game and \"TikTok\" or \"Twitch\" behind it, and put your webcam on the free place. Drag the webcam in the drawing, and pull its corner to make it larger. Do not minimise the window of the game, or everything stands still.")),
      el("p", "remark", app ? say("Look at the preview of your streaming program before you go live. If a picture is cut off there at the edge of the screen, switch \"As large as the stream\" off: its window is smaller then, in the same shape.") : say("Here the games open in your browser. It may block the other windows; then a button in the game opens them.")),
      el("p", "remark", say("If your viewers play along, they are seen only in the picture for their platform: those of TikTok in the tall one, those of Twitch in the wide one.")));
  };
})();
