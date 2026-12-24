/* What VacuumAdventure feels like in the hands of whoever steers with a controller (static/js/pad.js makes it shake).

   Every ground feels different, and it is felt by its sound: what the wheels run over is heard anyway (home_sound.js), so the table below
   says for every sound how it is in the hands. Coins click, snow is soft, popcorn crackles, syrup holds the wheels back. What is fine, dust above
   all, is hardly there, so that every piece that is not stands out; and nothing drones. Calm by default: only what the viewers send makes it wild.
   What the places are made of, and what is different in each of them, is in home_touch.js.

   HOME.FEEL            { runs, hits, near, heard }: the grounds, the things that happen once ([slow motor, quick motor, milliseconds], or several of
                        them), what is felt of things that stand nearby, and the sounds that are only heard. Every sound of the game stands in
                        one of them (tests/test_pads.py)
   HOME.feel(pad)       run, near, hit: called by home_sound.js for everything it plays; step(now, dt, how): once a frame, the rest of it
                        place(name, { mode, gifts, feel }): another place is played
                        bit(kind, at): a piece of dirt is taken; bump(blow, heading): it ran into something (P3.Rider)
                        crank, press, found, breath, event: what the game says when it happens */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};

  HOME.FEEL = {
    runs: {
      // indoors
      "home-floor": { at: 0.32, grain: [1.6, 0, 0.07, 8, "work"] },
      "home-rug": { at: 0.34, moves: [0.05, 0.01], wave: [0.55, 0.7], grain: [1.5, 0.08, 0.02, 40, "work"], weight: 0.05 },
      "home-ice": { at: 0.3, moves: [0, 0.03], wave: [3.2, 0.7], grain: [[1.6, 0.02, 0.20, 12], [0.42, 0, 0.14, 8, "work"]] },
      "home-crunch": { at: 0.28, grain: [[0.12, 0.05, 0.46, 15, "work"], [0.5, 0.12, 0.30, 20, "work"]], weight: 0.05 },
      "home-beads": { at: 0.28, grain: [0.13, 0.02, 0.50, 11, "work"], weight: 0.03 },
      "home-rice": { at: 0.28, grain: [0.09, 0, 0.26, 8, "work"] },
      "home-coins": { at: 0.28, grain: [[0.13, 0.05, 0.82, 14, "work"], [0.55, 0.16, 0.50, 60, "work"]], weight: 0.12, shape: "early" },
      "home-shavings": { at: 0.28, grain: [[0.26, 0.02, 0.26, 20, "work"], [1.1, 0.06, 0.34, 34, "work"]], weight: 0.03, shape: "late" },
      "home-noodles": { at: 0.28, moves: [0.03, 0], grain: [0.30, 0.26, 0.04, 44, "work"], weight: 0.12, shape: "late" },
      "home-rustle": { at: 0.28, grain: [0.26, 0.02, 0.24, 24, "work"] },
      // outdoors
      "home-mow": { at: 0.36, moves: [0.04, 0.01], wave: [0.5, 0.5] },
      "home-cut": { at: 0.7, work: [0.07, 0.04], grain: [0.14, 0.08, 0.28, 18, "work"], weight: 0.10, shape: "late" },
      "home-leaves": { at: 0.28, grain: [0.17, 0.02, 0.34, 20, "work"] },
      "home-rake": { at: 0.28, moves: [0.01, 0.03], wave: [0.24, 0.7], grain: [0.22, 0.02, 0.26, 14], weight: 0.05 },
      "home-snow": { at: 0.28, moves: [0.07, 0], work: [0.06, 0], wave: [0.9, 0.5], grain: [0.40, 0.30, 0.04, 48], weight: 0.18, shape: "early" },
      "home-sand": { at: 0.28, moves: [0.04, 0.01], work: [0.02, 0.01], wave: [1.5, 0.8], grain: [0.9, 0.04, 0.10, 20, "work"], weight: 0.12, shape: "late" },
      "home-grit": { at: 0.28, moves: [0.02, 0.02], grain: [[0.14, 0.06, 0.36, 13], [0.7, 0.32, 0.20, 24, "work"]], tremble: [0.16, 3.2], weight: 0.08 },
      "home-moss": { at: 0.28, moves: [0.03, 0], wave: [0.7, 0.6], grain: [0.50, 0.18, 0, 54, "work"], weight: 0.08, shape: "late" },
      "home-weed": { at: 0.28, moves: [0.02, 0.01], grain: [[0.34, 0.26, 0.08, 44, "work"], [1.2, 0.02, 0.36, 12, "work"]], weight: 0.14, shape: "late" },
      "home-rush": { at: 0.6, work: [0.03, 0.02], grain: [[0.14, 0.05, 0.34, 18, "work"], [0.8, 0.16, 0.18, 40, "work"]], weight: 0.10 },
      // what is wet
      "home-slurp": { at: 0.4, moves: [0.06, 0.01], wave: [0.34, 0.8], weight: 0.12 },
      "home-wade": { at: 0.2, moves: [0.07, 0.01], wave: [0.8, 0.7] },
      "home-syrup": { at: 0.28, moves: [0.08, 0], work: [0.04, 0], wave: [0.7, 0.8], grain: [0.50, 0.32, 0.04, 70], weight: 0.24, shape: "late" },
      "home-goo": { at: 0.28, moves: [0.07, 0.01], work: [0.04, 0], wave: [0.6, 0.8], grain: [[0.44, 0.34, 0.06, 60], [1.6, 0.10, 0.30, 14, "work"]], weight: 0.22, shape: "late" },
      "home-hose": { at: 0.3, work: [0, 0.05], wave: [0.4, 0.6], grain: [0.24, 0, 0.14, 12, "work"] },
      "home-bubbles": { at: 0.32, grain: [0.50, 0, 0.22, 22] },
      "home-under": { at: 0.34, moves: [0.05, 0], wave: [2.6, 0.9], weight: 0.08, shape: "late" },
      "home-water": { at: 0.42, moves: [0.07, 0.01], wave: [2.2, 0.9], weight: 0.06, shape: "late" },
      // what it rides on
      "home-boat": { at: 0.34, moves: [0.05, 0.02], wave: [1.6, 0.6], weight: 0.06 },
      "home-sweeper": { at: 0.34, moves: [0.03, 0.03], work: [0.01, 0.03], wave: [0.3, 0.5] },
      "home-dozer": { at: 0.34, moves: [0.08, 0.01], grain: [0.30, 0.42, 0.10, 40], tremble: [0.22, 1.8], weight: 0.18 },
      "home-blower": { at: 0.3, moves: [0.01, 0.04], wave: [0.45, 0.4] },
      "home-rotor": { at: 0.3, moves: [0.02, 0.05], wave: [0.5, 0.5] },
    },
    hits: {
      "home-corn": [[0.10, 0.62, 18], [0.02, 0.22, 12, 75]], "home-crumb": [0, 0.18, 10], "home-crunch": [[0.14, 0.62, 16], [0.06, 0.36, 12, 34]], "home-brick": [[0.34, 0.74, 20], [0.08, 0.34, 14, 50]], "home-coin": [[0.07, 0.90, 14], [0, 0.32, 12, 44]], "home-petal": [0, 0.10, 24], "home-paper": [[0.05, 0.28, 24], [0, 0.16, 20, 55]],
      "home-leaf": [0.02, 0.24, 22], "home-tock": [[0.30, 0.46, 20], [0.05, 0.16, 14, 60]], "home-glass": [[0.04, 0.80, 10], [0, 0.44, 8, 26]], "home-bead": [0, 0.56, 10], "home-pearl": [0, 0.30, 9], "home-balls": [[0.20, 0.20, 30], [0.12, 0.10, 26, 80]], "home-ivory": [[0.34, 0.86, 16], [0, 0.34, 12, 44]], "home-pot": [[0.44, 0.24, 34], [0.22, 0.10, 40, 90]], "home-net": [0.30, 0.04, 70], "home-channel": [[0.34, 0.12, 40], [0.26, 0.08, 36, 190], [0.20, 0.06, 32, 320], [0.14, 0.04, 28, 430]], "home-ball": [[0.36, 0.10, 44], [0.18, 0.05, 40, 130]], "home-apple": [0.42, 0.16, 34],
      "home-lump": [0.40, 0.05, 54], "home-sofa": [0.48, 0.01, 110], "home-bale": [[0.62, 0.10, 100], [0.16, 0.20, 40, 110]], "home-box": [[0.44, 0.22, 36], [0.14, 0.12, 30, 70]], "home-wood": [[0.44, 0.40, 28], [0.16, 0.18, 22, 60]], "home-cup": [[0.14, 0.52, 20], [0.04, 0.26, 16, 55]], "home-can": [[0.14, 0.62, 18], [0.08, 0.46, 16, 60], [0.03, 0.28, 14, 125]], "home-pan": [[0.30, 0.66, 26], [0.05, 0.34, 200, 30]],
      "home-trolley": [[0.42, 0.52, 40], [0.26, 0.40, 34, 60], [0.12, 0.30, 90, 110]], "home-clang": [[0.60, 0.70, 60], [0.20, 0.42, 340, 60]], "home-chains": [[0.24, 0.46, 24], [0.20, 0.40, 24, 55], [0.16, 0.36, 24, 100], [0.10, 0.28, 24, 160], [0.05, 0.20, 24, 230]], "home-noodle": [0.20, 0.05, 50], "home-splat": [[0.46, 0.12, 60], [0.10, 0.18, 40, 80]], "home-plop": [[0.74, 0.08, 240], [0.24, 0.04, 200, 260]], "home-splash": [[0.50, 0.16, 190], [0.08, 0.20, 60, 150]],
      "home-peel": [[0.05, 0.10, 40], [0.05, 0.24, 12, 45]], "home-sip": [[0.10, 0.14, 40], [0.10, 0.18, 40, 70], [0.05, 0.22, 60, 140]], "home-bubble": [0, 0.26, 20], "home-seeds": [[0, 0.16, 14], [0, 0.14, 14, 40], [0, 0.11, 14, 90], [0, 0.08, 14, 150]], "home-chime": [[0, 0.22, 14], [0, 0.10, 160, 14]], "home-key": [0.03, 0.22, 22], "home-jingle": [[0, 0.30, 10], [0, 0.24, 10, 45], [0, 0.20, 10, 95], [0, 0.14, 10, 150]],
      "home-thunder": [[1, 0.40, 700], [0.45, 0.10, 900, 620]], "home-cannon": [[1, 0.70, 320], [0.50, 0.12, 700, 260]], "home-gate": [[0.55, 0.20, 700], [0.80, 0.40, 160, 820]], "home-stone": [[0.55, 0.14, 700], [0.70, 0.30, 120, 700]], "home-roar": [[0.75, 0.24, 900], [0.40, 0.10, 500, 820]], "home-swarm": [0.02, 0.18, 300],
      "bump-1": [0.62, 0.30, 62], "pop-1": [0.10, 0.36, 24],
      // who and what is somewhere in the place, felt when the robot is close (see REACH for what carries farther)
      "home-cheer": [0.16, 0.24, 2200, 0, "swells"], "home-bell": [[0.12, 0.34, 20], [0.06, 0.14, 700, 20]], "home-toll": [[0.55, 0.22, 70], [0.24, 0.05, 1700, 70]], "home-shipbell": [[0.10, 0.48, 18], [0.04, 0.16, 400, 18], [0.10, 0.48, 18, 480], [0.04, 0.16, 500, 498]], "home-cuckoo": [[0, 0.30, 90], [0.12, 0.10, 120, 330]], "home-creak": [[0.12, 0.10, 40], [0.08, 0.16, 26, 90], [0.14, 0.08, 40, 170], [0.05, 0.14, 24, 260]],
      "home-frog": [[0.10, 0.10, 34], [0.10, 0.10, 34, 120]], "home-cow": [0.24, 0.02, 900, 0, "swells"], "home-horse": [[0.40, 0.14, 40], [0.30, 0.10, 40, 320], [0.36, 0.12, 40, 950]], "home-hen": [[0, 0.12, 20], [0, 0.12, 20, 70], [0, 0.12, 20, 150]], "home-cat": [0.06, 0.05, 500, 0, "swells"], "home-moan": [0.24, 0.01, 2200, 0, "swells"], "home-ghost": [0.12, 0.10, 1500, 0, "swells"], "home-wake": [[0.30, 0.08, 1100, 0, "swells"], [0.80, 0.30, 500, 1000]],
      // what the game itself says
      crank: [[0.70, 0.60, 44], [0.14, 0.24, 26, 60]], free: [[0.24, 0.80, 40], [0.05, 0.30, 90, 50]], press: [[0.85, 0.34, 150], [0.20, 0.26, 60, 170]], coin: [[0.10, 0.90, 16], [0, 0.40, 14, 45]], part: [0.05, 0.42, 40], helper: [0.12, 0.34, 30], step: [0.34, 0.16, 34], spark: [[0, 0.34, 8], [0, 0.18, 8, 34]],
    },
    /* What is felt of things that stand nearby, or that are in the air: only a hint, and only close by. */
    near: {
      "home-clock": { full: 0.20, every: 1000, turns: [[0, 0.16, 10], [0.06, 0.08, 12]] }, "home-fire": { from: 0.08, full: 0.5, every: 340, hit: [0.03, 0.22, 10], chance: true }, "home-train": { full: 0.16, every: 640, hit: [[0.18, 0.14, 24], [0.16, 0.12, 24, 120]] }, "home-film": { full: 0.14, every: 170, hit: [0, 0.08, 9] },
      "home-stream": { from: 0.06, full: 0.34, wave: [2600, 0.05, 0.03], every: 420, hit: [0, 0.10, 14], chance: true }, "home-sea": { from: 0.20, full: 0.52, wave: [7200, 0.16, 0.03] }, "home-ship": { from: 0.12, full: 0.36, wave: [5400, 0.16, 0.01] }, "home-crowd": { from: 0.24, full: 0.6, wave: [900, 0.05, 0.05], every: 110, hit: [0, 0.14, 10], chance: true },
      "home-wind": { from: 0.24, full: 0.7, wave: [1900, 0.10, 0.06] }, "home-breeze": { from: 0.34, full: 0.8, wave: [2300, 0.05, 0.05] }, "home-cooler": { from: 0.10, full: 0.30, wave: [1300, 0.03, 0.02] }, "home-lamps": { full: 0.08, every: 5200, hit: [[0, 0.12, 9], [0, 0.10, 9, 60], [0, 0.14, 9, 180]], chance: true }, "home-hum": { full: 0.22, wave: [4600, 0.04, 0] },
      "home-rain": { from: 0.04, full: 0.4, every: 80, hit: [0, 0.14, 8], chance: true }, "home-bubbles": { full: 0.26, every: 260, hit: [0.03, 0.18, 16], chance: true },
    },
    // Only heard: what sings and calls from far away.
    heard: ["home-birds", "home-night", "home-crow", "home-gull"],
  };
  // How far away something is still felt that carries farther than the seven metres of everything else.
  const REACH = { "home-thunder": 200, "home-cannon": 60, "home-toll": 60, "home-cheer": 200, "home-gate": 40, "home-stone": 40, "home-roar": 50, "home-wake": 60, "home-shipbell": 26, "home-bell": 20, "home-moan": 30, "home-ghost": 24, "home-clang": 14 };

  HOME.feel = function (pad) {
    const FEEL = HOME.FEEL, feel = pad ? pad.feel : window.PAD.Feel(FEEL), at = { x: 0, z: 0 }, TAU = Math.PI * 2, BRAKE = [0.30, 0.47];
    let pushed = 0, freed = -1e9, last = null, waited = [], here = {}, gifts = {}, engine = {}, awake = false, stood = true, backed = false, stepped = 0, beeped = 0, lately = 0, bitten = 0, stroke = -1, whirled = 0, blown = 0, darkest = 0, slid = 0, job = {}, lies = {}, over = "", hemmed = 0, wheels = ["", ""], rolled = [0, 0];
    const ease = function (from, to, by) { return from + (to - from) * by; }, any = function (list) { return list && list.length ? list[Math.floor(Math.random() * list.length)] : null; };
    const later = function (ms, run) { waited.push([performance.now() + ms, run]); };
    /** A few pieces of what the place is full of, one after the other. */
    const patter = function (many, every, force) { for (let n = 0; n < many; n++) later(n * every * (0.6 + 0.8 * Math.random()), function () { const spec = (FEEL.bits || {})[any(gifts.rain)]; if (spec) feel.strike(spec, force * (0.5 + 0.5 * Math.random()), Math.random() * 1.6 - 0.8); }); };
    const side = window.PAD.side;
    let heading = 0;
    return {
      /** Another place. what: { mode, gifts, feel: what the place itself brings } */
      place: function (name, what) {
        const its = what || {}; here = Object.assign({}, (FEEL.places || {})[name], its.feel); gifts = its.gifts || {}; engine = (FEEL.engines || {})[its.mode] || (FEEL.engines || {}).vacuum || {};
        const floors = FEEL.floors || {}, runs = Object.assign({}, here.runs); if (floors[here.floor] && !runs["home-floor"]) runs["home-floor"] = floors[here.floor]; if (floors[here.under]) runs["its own"] = Object.assign({}, floors[here.under], { at: 1 });
        job = runs.cleaning = here.cleaning || (FEEL.cleaning || {})[its.mode] || (FEEL.cleaning || {}).vacuum || {};
        feel.place({ runs: runs, near: here.near, hits: here.hits }); last = null; stood = true; stroke = -1; lies = {}; over = ""; wheels = ["", ""];
      },
      run: function (name, level) { feel.run(name, level); lies[name] = level; if (awake) feel.near(name, level); },
      /** Something that sounds from a place of its own: only close by. */
      near: function (name, level, from) { if (awake) feel.near(name, level * Math.pow(Math.max(0, 1 - Math.max(0, Math.hypot(from.x - at.x, from.z - at.z) - 3) / 11), 1.4)); },
      /** A sound of the place. What falls beside the robot is felt, on its side; what falls at the other end is not. */
      hit: function (name, o, force) {
        const dx = o.x === undefined ? 0 : o.x - at.x, dz = o.x === undefined ? 0 : o.z - at.z, near = Math.pow(Math.max(0, 1 - Math.max(0, Math.hypot(dx, dz) - 1.6) / (REACH[name] || 7)), 1.5);
        feel.hit(name, near * (0.35 + 0.65 * force) * Math.min(1.2, (o.gain === undefined ? 0.6 : o.gain) / 0.6), 0.8 * side(dx, dz, heading));
      },
      /** The brushes took a piece of dirt. Of what is fine and comes by the hundred little is left; what is big is always felt. */
      bit: function (kind, one, own) {
        const spec = (FEEL.bits || {})[kind]; if (!spec) return false;
        const now = performance.now(), first = Array.isArray(spec[0]) ? spec[0] : spec, big = Math.max(first[0], first[1]); lately *= Math.exp(-(now - bitten) / 260);
        const much = Math.min(1, big > 0.45 ? 1.15 - 0.12 * lately : 1 / (1 + 0.9 * lately)) * (own ? 1 : 0.25) * (0.75 + 0.35 * Math.random()); lately = Math.min(5, lately + 0.4 + 0.5 * big);
        if (big > 0.45 || now - bitten > 40) feel.strike(spec, Math.max(big > 0.45 ? 0.55 : 0, much) * (own ? 1 : 0.4), 0.9 * side(one.x - at.x, one.z - at.z, heading)); bitten = now; return true;
      },
      /** It ran into something. blow: { hard: 0 to 1, nx, nz: which way it was pushed, what: the thing, soft: it gives way } (P3.Rider) */
      bump: function (blow, turned) {
        heading = turned; feel.bump((FEEL.bumps || {})[material(blow)], blow, turned);
      },
      crank: function (left) { feel.hit(left ? "crank" : "free", left ? 0.8 + 0.2 * Math.random() : 1, left ? (left % 2 ? 0.4 : -0.4) : 0); feel.kick(left ? 0.4 : 0.7, left ? 0.4 : 0.7, left ? 50 : 120, left ? 30 : 60); if (!left) later(90, function () { feel.hit("free", 0.7); }); },
      /** The bin was full and is pressed out: a thump, and the trigger is light again. */
      press: function () { freed = performance.now(); feel.hit("press"); },
      found: function () { feel.hit("coin"); feel.kick(0.3, 0.3, 40, 60); later(95, function () { feel.hit("coin", 0.8); }); later(260, function () { feel.swell(0.05, 0.25, 420); }); },
      part: function (number) { for (let n = 0; n < Math.min(4, 1 + Math.floor(number / 2)); n++) later(n * 90, function () { feel.hit("part", 0.6 + 0.06 * number); }); },
      ready: function () { feel.swell(0.06, 0.22, 520); },
      won: function () { [0, 520, 1040].forEach(function (ms, n) { later(ms, function () { feel.swell(0.30 + 0.12 * n, 0.20 + 0.08 * n, 460); }); }); },
      /** What the viewers send, as it begins. What lasts is in step(). */
      event: function (what, times) {
        if (what === "pulse") { feel.swell(0.55, 0.12, 900); later(420, function () { feel.swell(0.15, 0.45, 700); }); later(500, function () { patter(8, 70, 0.8); }); }
        else if (what === "bubbles") for (let n = 0; n < 14; n++) later(n * 95 + Math.random() * 60, function () { feel.hit(gifts.wave === "sparks" ? "spark" : "home-bubble", 0.5 + 0.6 * Math.random(), Math.random() * 2 - 1); });
        else if (what === "turbo") { feel.swell(0.35, 0.50, 700); feel.hit("press", 0.5); }
        else if (what === "helper") for (let n = 0; n < Math.min(4, times); n++) later(n * 130, function () { feel.hit("helper"); });
        else if (what === "crew") [-0.9, 0, 0.9].forEach(function (from, n) { later(n * 150, function () { feel.hit("helper", 1.2, from); }); });
        else if (what === "sock") { feel.hit("home-lump", 1.3); feel.kick(0.7, 0.7, 160, 18); }
        else if (what === "dark") feel.swell(0.30, 0.02, 1200);
        else if (what === "popcorn") later(250, function () { patter(7, 160, 0.5); });
        else if (what === "party") { feel.strike([[0.30, 0.30, 30], [0.30, 0.30, 30, 110], [0.60, 0.40, 80, 220]]); }
        else if (what === "tornado") feel.swell(0.70, 0.40, 1300);
      },
      /** The last wave over the whole place. */
      finale: function () { feel.swell(0.40, 0.35, 2300); patter(18, 110, 0.7); },
      /** how: { x, z, heading, up, speed, moves, work, uneven: on which side there is more to clean (-1 to 1), rug: the carpet of the place, wet, held, jam, turbo, twist, quake, shake, veil, gust, murk: what takes the sight, dark: the lights are out, along: what it scrapes along, party, wild, throttle, light, playing } */
      step: function (now, dt, how) {
        const mx = last ? how.x - last.x : 0, mz = last ? how.z - last.z : 0, metres = Math.min(0.5, Math.hypot(mx, mz)), speed = metres / Math.max(0.001, dt), back = how.throttle < 0, s = now / 1000, up = how.up || 0, rose = last ? Math.abs(up - last.up) / Math.max(0.001, dt) : 0; last = { x: how.x, z: how.z, up: up };
        at.x = how.x; at.z = how.z; if (how.heading !== undefined) heading = how.heading;
        const due = waited.filter(function (one) { return now >= one[0]; }); if (due.length) { waited = waited.filter(function (one) { return now < one[0]; }); due.forEach(function (one) { one[1](); }); }      // first taken out, then run: one of them may put new ones in
        awake = how.playing;
        if (!how.playing) { pushed *= Math.exp(-dt * 6); stood = true; feel.light(how.light); return; }
        const lively = 1 + 0.35 * how.wild, edge = job.edge, busy = how.jam ? 0 : Math.min(1, (edge ? Math.max(0, how.work - edge[0]) / (edge[1] - edge[0]) : Math.sqrt(1.5 * Math.max(0, how.work))) * lively);      // a little is soon felt: either it takes something or it does not. With an edge it begins and ends at once
        if (busy > 0.1) feel.run("cleaning", busy, Math.abs(how.uneven || 0) > 0.15 ? how.uneven : 0);
        if (here.under && FEEL.floors[here.under]) feel.run("its own", 1);
        const along = how.along && how.moves > 0.12 && feel.since > 120 ? (FEEL.bumps || {})[material(how.along)] : null; if (along) { FEEL.runs["along " + material(how.along)] = along.scrape; feel.run("along " + material(how.along), 1, how.along.nx === undefined ? 0 : side(-how.along.nx, -how.along.nz, heading)); }
        feel.drive({ moves: how.moves * lively, metres: metres * (how.jam ? 0 : 1), work: busy, back: back, x: how.x, z: how.z });

        // From the hard floor onto a carpet, and down again. Right on the hem it is neither: it has to be clearly on one side. Where the place shows its
        // carpet, each wheel is felt in its own hand.
        const hem = (FEEL.hems || {})["home-rug"], c = Math.cos(heading), n_ = Math.sin(heading);
        if (how.rug && how.rug.on && hem) [-1, 1].forEach(function (one, n) {
          const share = how.rug.on(how.x - c * one * 0.7, how.z + n_ * one * 0.7), is = share > 0.6 ? "on" : share < 0.4 ? "off" : wheels[n]; if (is === wheels[n]) return;
          const first = !wheels[n]; wheels[n] = is; if (!first && how.moves > 0.1 && now - rolled[n] > 250) { rolled[n] = now; feel.strike(hem[is], 0.7 + 0.3 * how.moves, 0.9 * one); }
        }); else
        Object.keys(FEEL.hems || {}).forEach(function (name) {
          const soft = lies[name] || 0, hard = lies["home-floor"] || 0; if (soft + hard < 0.02) return;
          const share = soft / (soft + hard), is = share > 0.6 ? "on" : share < 0.4 ? "off" : over; if (is === over) return;
          const first = !over; over = is; if (!first && how.moves > 0.1 && now - hemmed > 250) { hemmed = now; feel.strike(FEEL.hems[name][is], 0.7 + 0.3 * how.moves); }
        });

        // How it drives: it sets off, changes its mind, goes over an edge, skids.
        if (how.moves > 0.10 && stood) { stood = false; if (engine.start) feel.strike(engine.start, 0.8); } else if (how.moves < 0.03) stood = true;
        if (back !== backed) { backed = back; if (how.moves > 0.05 && engine.turn) feel.strike(engine.turn, 0.9); }
        if (engine.back && back && how.moves > 0.1 && now - beeped > engine.back[0]) { beeped = now; feel.strike(engine.back[1], 1); }
        if (engine.hum) { const beat = 0.6 + 0.4 * Math.sin(s * TAU * engine.hum[2] * (0.6 + 0.4 * how.moves)); feel.hold(engine.hum[0] * beat * how.moves, engine.hum[1] * beat * how.moves); }
        if (!engine.steady && rose > 0.55 && how.moves > 0.15 && now - stepped > 240) { stepped = now; feel.hit("step", Math.min(1, rose / 2.4)); }
        const across = how.heading === undefined || !metres ? 0 : Math.abs(mx * Math.cos(heading) - mz * Math.sin(heading)) / Math.max(0.001, dt); slid = ease(slid, Math.min(1, across / 1.6), Math.min(1, dt * 10));
        if (here.slides && slid > 0.12) feel.hold(here.slides[0] * slid, here.slides[1] * slid);

        // What the viewers have sent, as long as it lasts.
        if (how.turbo) feel.hold(0.02, 0.05 + 0.03 * Math.sin(s * 21), 0, 0.10);
        if (how.veil > 0.02) {
          const it = (FEEL.weather || {})[how.murk] || { kind: "gusts", low: 0.10, high: 0.09 }, k = it.kind === "beats" ? 0.5 + 0.5 * Math.sin(s * TAU * it.hz) * (it.hz > 5 ? 0.6 + 0.4 * Math.sin(s * 5.3) : 1) : it.kind === "gusts" ? how.gust : 1;
          feel.hold(it.low * how.veil * k, it.high * how.veil * k); if (it.every && now > blown) { blown = now + it.every * (0.4 + 1.2 * Math.random()); feel.strike(it.hit, how.veil * (0.5 + 0.5 * Math.random()), Math.random() * 1.6 - 0.8); }
        }
        if (how.dark && !(how.veil > 0.3) && FEEL.darks) { const it = FEEL.darks[here.dark] || FEEL.darks.heart; if (now > darkest) { darkest = now + it[0]; feel.strike(it[1], 0.9); } }
        if (how.party > 0.1) {
          const beat = here.beat || [250, "X.x.X.x.", "..x...x."], turn = Math.floor(now / beat[0]);
          if (turn !== stroke) { stroke = turn; [beat[1], beat[2]].forEach(function (line, n) { const what = line[turn % line.length]; if (what === "x" || what === "X") feel.strike(n ? [0.03, 0.40, 15] : [0.44, 0.06, 52], (what === "X" ? 1 : 0.6) * how.party); }); }
        }
        if (how.quake) { const rough = Math.abs(Math.sin(s * 27) * Math.sin(s * 16.3 + 1)); feel.hold(0.42 + 0.45 * rough, 0.22 * rough, 0.3 * rough, 0.3 * rough); }
        const round = s * TAU * (here.whirl || 1.5);              // the tornado goes round in the hands, from the slow motor on one side to the quick one on the other, with what it carries
        if (how.twist) { feel.swing(0.32 + 0.28 * Math.sin(round), 0.32 + 0.28 * Math.sin(round + Math.PI), 0.25 + 0.25 * Math.sin(round + 0.8), 0.25 + 0.25 * Math.sin(round + 0.8 + Math.PI)); if (now > whirled) { whirled = now + 90 + 110 * Math.random(); feel.strike((FEEL.bits || {})[any(gifts.rain)], 0.7, Math.sin(round)); } }

        // The triggers. The brake has a light spring of its own, always the same. The one that drives gets heavier as the bin fills, in what is deep, wet or
        // sticky, and is light for a moment when it has been pressed out; on what is rough it shivers.
        const spring = ["slope", BRAKE[0], BRAKE[1]], pull = ["slope", pushed * 0.8, pushed * 1.15]; feel.full(how.jam ? 0 : how.held);
        if (how.jam) {
          const jam = (FEEL.jams || {})[gifts.jam] || [6.5, 0.20, 0.14, 0.5, 9], knock = Math.sin(s * TAU * jam[0]) > 0.2 ? 1 : 0; feel.hold(jam[1] * knock * (0.4 + 0.6 * how.moves), jam[2] * knock); feel.weigh(["buzz", jam[3] * 0.7, jam[4], spring], ["buzz", jam[3], jam[4], pull]);
        } else if (how.twist) feel.weigh(["buzz", 0.30, 26, spring], ["buzz", 0.42, 26, pull]);
        else {
          const ground = feel.ground, goal = now - freed < 350 ? 0 : 0.06 + 0.42 * how.held + 0.12 * how.wet + 0.05 * how.work + ground.weight, brake = ["slope", BRAKE[0], BRAKE[1]]; pushed = ease(pushed, goal, 1 - Math.exp(-dt * (goal < pushed ? 14 : 4)));
          if (now - freed < 350) feel.weigh(brake, null);
          else if (ground.tremble) { const shiver = ["buzz", ground.tremble[0] * (0.7 + 0.9 * how.held), 2 * Math.round(Math.min(40, Math.max(4, ground.tremble[1] * speed)) / 2), back ? spring : pull]; feel.weigh(back ? shiver : brake, back ? ["slope", pushed * 0.8, pushed * 1.15] : shiver); }
          else feel.weigh(brake, ground.shape === "late" ? ["slope", pushed * 0.5, pushed * 1.2] : ground.shape === "early" ? ["slope", pushed * 1.2, pushed * 0.5] : ["slope", pushed * 0.8, pushed * 1.15]);
        }
        feel.light(how.light);
      },
      stop: function () { waited = []; last = null; pushed = 0; stood = true; feel.quiet(); },
    };
    /** What it is made of that it ran into: what the thing says itself (feel), or what stands around, stands square or stands round in this place. */
    function material(blow) { const it = blow.what; return it && it.feel || (blow.soft ? "loose" : !it ? here.wall : it.r !== undefined ? here.post : it.y1 !== undefined || Math.max(it.hx, it.hz) < 1.2 ? here.stuff : here.wall) || "wood"; }
  };
})();
