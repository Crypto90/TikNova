/* What Station Shine feels like in the hands of whoever steers with a controller (static/js/pad.js makes it shake): the floor of every deck,
   what the pod runs into, what lies loose, the weather, a trigger that gets heavier as the pod fills and lighter when a load is shot into the heart of
   the station; and in zero gravity nothing holds it any more. The dust itself is hardly there, so that everything else stands out.

   SHINE.FEEL           the tables. runs, hits, near: see PAD.Feel in static/js/pad.js; bumps: what it is like to run into something: { hit, kick: [force,
                        times a second, milliseconds] in the triggers, scrape: along it }; loose: a loose thing that is hit, by the sound it has
   SHINE.FEEL.decks     one entry for every deck (ORDER in shine_decks.js): { deck: the floor, dust: what its dirt is like in the brushes, wall: the rim, stuff: what is
                        square, post: what is round, dark: the beat while the power is cut, storm: what a squall is like, slides: [low, high] it skids, near }
   SHINE.feel(pad)      what the game calls: place(name): another deck; bump(blow, heading): it ran into something (P3.Rider); clink(sound, hard, x, z): something
                        loose was hit; ring(what, much, x, z): something of the deck answered; step(now, dt, how): once a frame; hit, load, crank, event, finale */
(function () {
  "use strict";
  const SHINE = window.SHINE = window.SHINE || {}, TAU = Math.PI * 2;
  const fine = { at: 1, grain: [0.55, 0, 0.09, 9, "work"] };
  SHINE.FEEL = {
    runs: {
      deck: fine, dust: fine, cleaning: { at: 1, work: [0.05, 0.06], wave: [0.40, 0.7], grain: [0.38, 0.05, 0.14, 9, "work"], weight: 0.10 },      // cleaning: the brushes take something, on every deck; where it is clean they only turn
      heap: { at: 1, always: true, grain: [0.30, 0.20, 0.10, 30], weight: 0.08 },                                    // it digs into a heap
      slime: { at: 1, always: true, moves: [0.05, 0], wave: [0.7, 0.8], grain: [0.55, 0.30, 0.03, 70], weight: 0.22, shape: "late" },      // slime holds it, lets go, holds it
    },
    hits: {
      crank: [[0.70, 0.60, 44], [0.14, 0.24, 26, 60]], free: [[0.24, 0.80, 40], [0.05, 0.30, 90, 50]], load: [[0.75, 0.30, 150], [0.10, 0.34, 60, 170], [0.40, 0.10, 120, 420]], slam: [[1, 0.45, 520], [0.40, 0.10, 400, 460]], pop: [0.10, 0.36, 24], part: [[0.05, 0.42, 30], [0.02, 0.26, 24, 90]],
      splat: [[0.55, 0.20, 80], [0.10, 0.34, 20, 70], [0.05, 0.26, 18, 130], [0.02, 0.18, 18, 200]], meteor: [[1, 0.45, 220], [0.30, 0.20, 60, 230], [0.12, 0.22, 24, 330], [0.06, 0.18, 20, 400]], heart: [[0.34, 0.06, 90], [0.20, 0.03, 80, 230]], drone: [0.06, 0.30, 26],
      // what the decks do by themselves
      spring: [[0.60, 0.60, 40], [0.30, 0.30, 60, 70], [0.12, 0.14, 60, 160]], drum: [[0.85, 0.12, 130], [0.30, 0.04, 200, 140]], gong: [[0.50, 0.34, 60], [0.22, 0.10, 1500, 60]], string: [[0, 0.44, 12], [0, 0.20, 160, 14]], chime: [0, 0.20, 40], pylon: [[0.20, 0.30, 40], [0.10, 0.40, 500, 40, "swells"]],
    },
    loose: { "bump-": [[0.60, 0.26, 60], [0.14, 0.10, 40, 90]], "pin-": [[0.16, 0.62, 16], [0.06, 0.34, 14, 60]], "glass-": [[0.05, 0.76, 12], [0, 0.34, 120, 14]], "pop-": [[0.22, 0.24, 26], [0.10, 0.12, 24, 80]], "tick-": [0, 0.40, 10] },
    bumps: {
      plate: { hit: [[1, 0.75, 70], [0.24, 0.30, 90, 80]], kick: [0.65, 60, 80], scrape: { at: 1, moves: [0.03, 0.08], grain: [0.40, 0.06, 0.26, 10] } },
      steel: { hit: [[0.95, 0.95, 60], [0.35, 0.45, 220, 60]], kick: [0.70, 80, 100], scrape: { at: 1, moves: [0.04, 0.14], grain: [0.22, 0.08, 0.36, 11] } },      // a container: it booms
      soft: { hit: [[0.75, 0.05, 180]], kick: [0.30, 14, 120], scrape: { at: 1, moves: [0.05, 0], wave: [0.9, 0.5] } },
      planter: { hit: [[0.90, 0.45, 90], [0.03, 0.22, 30, 130], [0.02, 0.16, 30, 210]], kick: [0.55, 40, 90], scrape: { at: 1, moves: [0.04, 0.04], grain: [0.36, 0.10, 0.18, 18] } },
      coral: { hit: [[0.75, 0.80, 40], [0.20, 0.40, 14, 60], [0.10, 0.28, 12, 110]], kick: [0.55, 56, 80], scrape: { at: 1, moves: [0.04, 0.08], grain: [0.14, 0.14, 0.36, 12] } },
      ice: { hit: [[0.85, 0.95, 40], [0.04, 0.42, 10, 60], [0.02, 0.26, 10, 100]], kick: [0.55, 70, 70], scrape: { at: 1, moves: [0, 0.12], wave: [0.6, 0.6] } },
      crystal: { hit: [[0.60, 1, 34], [0.05, 0.44, 260, 34]], kick: [0.50, 90, 70], scrape: { at: 1, moves: [0, 0.10], grain: [0.18, 0.03, 0.40, 9] } },
      rock: { hit: [[1, 0.60, 90], [0.24, 0.40, 14, 100], [0.10, 0.26, 12, 170]], kick: [0.75, 44, 80], scrape: { at: 1, moves: [0.09, 0.10], grain: [0.14, 0.26, 0.34, 15] } },
      cake: { hit: [[0.70, 0.02, 220], [0.04, 0.20, 20, 160]], kick: [0.28, 10, 160], scrape: { at: 1, moves: [0.05, 0], wave: [0.8, 0.7] } },
      sugar: { hit: [[0.70, 0.90, 34], [0.05, 0.46, 12, 50], [0, 0.32, 12, 95]], kick: [0.55, 70, 60], scrape: { at: 1, moves: [0, 0.07], grain: [0.12, 0.02, 0.32, 8] } },
      wood: { hit: [[0.90, 0.60, 80], [0.24, 0.30, 26, 105]], kick: [0.60, 40, 80], scrape: { at: 1, moves: [0.05, 0.04], grain: [0.42, 0.14, 0.14, 18] } },
      stone: { hit: [[1, 0.80, 70], [0.30, 0.05, 70, 80]], kick: [0.75, 50, 70], scrape: { at: 1, moves: [0.05, 0.10], grain: [0.18, 0.10, 0.34, 11] } },
      speaker: { hit: [[1, 0.30, 110], [0.50, 0.08, 140, 130], [0.24, 0.04, 140, 280]], kick: [0.60, 22, 180], scrape: { at: 1, moves: [0.08, 0.03], grain: [0.20, 0.16, 0.10, 14] } },
      pylon: { hit: [[0.80, 0.90, 50], [0.10, 0.50, 160, 60], [0.05, 0.34, 120, 240]], kick: [0.65, 100, 120], scrape: { at: 1, moves: [0.02, 0.18], wave: [0.3, 0.5] } },      // it hums under current
      rubber: { hit: [[0.75, 0.20, 70], [0.40, 0.08, 80, 110], [0.20, 0.04, 80, 220]], kick: [0.45, 26, 180], scrape: { at: 1, moves: [0.05, 0.02], wave: [0.5, 0.6] } },
    },
    decks: {
      observatory: { deck: { at: 1, joint: { x: 2.7, z: 2.7, hit: [0.04, 0.17, 11] } }, dust: fine, wall: "plate", stuff: "plate", post: "soft", dark: [2600, [0.14, 0.02, 1200, 0, "swells"]], storm: [0.10, 0.10, 90, [0, 0.16, 8]] },
      lagoon: { deck: { at: 1, moves: [0.04, 0], wave: [2.4, 0.9], grain: [2.2, 0.03, 0.10, 20] }, dust: { at: 1, moves: [0.01, 0], grain: [0.7, 0.05, 0.07, 22, "work"] }, wall: "plate", stuff: "coral", post: "coral", dark: [3200, [0.20, 0, 1500, 0, "swells"]], storm: [0.16, 0.04, 140, [0.06, 0.10, 20]] },
      cargo: { deck: { at: 1, joint: { x: 0.74, z: 2.9, hit: [0.15, 0.13, 14] } }, dust: { at: 1, grain: [[0.5, 0.02, 0.14, 10, "work"], [1.8, 0.14, 0.22, 20, "work"]] }, wall: "plate", stuff: "steel", post: "plate", dark: [1100, [[0.26, 0.14, 24], [0.12, 0.06, 24, 160]]], storm: [0.14, 0.12, 80, [0.05, 0.24, 11]] },      // tread plates, and rust that flakes
      candy: { deck: { at: 1, joint: { x: 1.15, z: 1.15, hit: [0.13, 0.02, 34] } }, dust: { at: 1, grain: [0.30, 0, 0.13, 8, "work"] }, wall: "sugar", stuff: "cake", post: "sugar", dark: [1500, [[0.14, 0.02, 60], [0.14, 0.02, 60, 200]]], storm: [0.05, 0.14, 60, [0, 0.20, 8]] },
      reactor: { deck: { at: 1, moves: [0, 0.03], wave: [0.4, 0.6], joint: { x: 1.9, z: 1.9, hit: [0.06, 0.20, 12] } }, dust: { at: 1, grain: [0.8, 0.04, 0.05, 26, "work"] }, wall: "plate", stuff: "steel", post: "pylon", dark: [760, [[0.30, 0.10, 40], [0.05, 0.20, 16, 120]]], storm: [0.16, 0.08, 110, [0.04, 0.28, 10]] },
      biodome: { deck: { at: 1, moves: [0.05, 0.01], wave: [0.8, 0.8], grain: [0.9, 0.09, 0.03, 34] }, dust: { at: 1, grain: [1.0, 0, 0.06, 26, "work"] }, wall: "plate", stuff: "planter", post: "wood", dark: [2100, [[0.03, 0.12, 20], [0.02, 0.10, 20, 90], [0.02, 0.08, 20, 190]]], storm: [0.08, 0.08, 150, [0, 0.14, 26]] },
      ice: { deck: { at: 1, moves: [0, 0.02], wave: [3.4, 0.8], grain: [1.3, 0.02, 0.22, 11] }, dust: { at: 1, moves: [0.02, 0], grain: [0.6, 0.10, 0.01, 44, "work"] }, wall: "ice", stuff: "ice", post: "ice", slides: [0.02, 0.20], dark: [2900, [[0.03, 0.30, 12], [0, 0.14, 300, 14]]], storm: [0.20, 0.05, 120, [0.05, 0.14, 18]] },
      music: { deck: { at: 1, joint: { x: 0.98, hit: [[0.10, 0.12, 18], [0, 0.10, 12, 70]] } }, dust: fine, wall: "wood", stuff: "speaker", post: "speaker", dark: [480, [0.24, 0.04, 40]], storm: [0.12, 0.12, 125, [0.12, 0.16, 18]] },
      zen: { deck: { at: 1, moves: [0.01, 0.03], wave: [0.26, 0.8], grain: [0.45, 0.03, 0.10, 12] }, dust: { at: 1, grain: [1.2, 0, 0.07, 30, "work"] }, wall: "wood", stuff: "wood", post: "stone", dark: [4200, [[0.18, 0.10, 40], [0.12, 0.04, 1500, 40]]], storm: [0.05, 0.08, 170, [0, 0.12, 30]] },
      mine: { deck: { at: 1, joint: { x: 1.3, hit: [0.26, 0.08, 26] }, grain: [0.55, 0.12, 0.12, 16], tremble: [0.14, 2.2] }, dust: { at: 1, grain: [[0.4, 0.06, 0.16, 12, "work"], [1.5, 0.24, 0.24, 24, "work"]], weight: 0.05 }, wall: "rock", stuff: "wood", post: "crystal", dark: [1700, [[0.14, 0.20, 14], [0.03, 0.10, 40, 90]]], storm: [0.24, 0.10, 70, [0.18, 0.20, 16]] },
      arcade: { deck: { at: 1, joint: { x: 1.5, z: 1.5, hit: [[0, 0.14, 10], [0, 0.11, 10, 55]] } }, dust: { at: 1, grain: [0.42, 0, 0.11, 7, "work"] }, wall: "rubber", stuff: "plate", post: "rubber", dark: [380, [0.02, 0.22, 12]], storm: [0.04, 0.18, 70, [0, 0.26, 9]] },
    },
  };
  Object.keys(SHINE.FEEL.bumps).forEach(function (name) { SHINE.FEEL.bumps[name].scrape.always = true; });
  SHINE.feel = function (pad) {
    const FEEL = SHINE.FEEL, feel = pad ? pad.feel : window.PAD.Feel(FEEL), at = { x: 0, z: 0 };
    let pushed = 0, freed = -1e9, here = FEEL.decks.observatory, heading = 0, waited = [], last = null, slid = 0, darkest = 0, blown = 0, clinked = -1e9, loudest = 0, rattles = 0, rattled = 0, stood = true;
    const later = function (ms, run) { waited.push([performance.now() + ms, run]); };
    const close = function (x, z, reach) { return Math.pow(Math.max(0, 1 - Math.max(0, Math.hypot(x - at.x, z - at.z) - 1.6) / reach), 1.5); };
    const material = function (what) { return here[!what ? "wall" : what.r !== undefined ? "post" : "stuff"]; };
    return {
      place: function (name) { here = FEEL.decks[name] || FEEL.decks.observatory; feel.place({ runs: Object.assign({ deck: here.deck, dust: here.dust }, here.cleaning ? { cleaning: here.cleaning } : null), near: here.near }); last = null; },
      hit: function (name, force, x, z) { feel.hit(name, (force === undefined ? 1 : force) * (x === undefined ? 1 : close(x, z, 9)), x === undefined ? 0 : 0.7 * window.PAD.side(x - at.x, z - at.z, heading)); },
      ring: function (what, much, x, z) { feel.hit(what, much * close(x, z, what === "gong" ? 16 : 6), 0.7 * window.PAD.side(x - at.x, z - at.z, heading)); },
      bump: function (blow, turned) { heading = turned; feel.bump(blow.soft ? { hit: [[0.45, 0.25, 50]], kick: [0.25, 40, 45] } : FEEL.bumps[material(blow.what)], blow, turned); },
      /** Something loose was hit. Of a whole row that falls the nearest is felt, and what goes on rattling gets fainter: the first knock counts. */
      clink: function (sound, hard, x, z) {
        const now = performance.now(); rattles *= Math.exp(-(now - rattled) / 700); rattled = now;
        const much = Math.min(1, 0.2 + hard / 6) * close(x, z, 6) / (1 + 1.6 * rattles); if (much < 0.06 || now - clinked < 90 && much < loudest * 1.4) return;
        clinked = now; loudest = much; rattles = Math.min(4, rattles + 1); feel.strike(FEEL.loose[sound] || FEEL.loose["pop-"], much, 0.8 * window.PAD.side(x - at.x, z - at.z, heading));
      },
      load: function () { freed = performance.now(); feel.hit("load"); feel.kick(0, 0.45, 110, 30); },
      crank: function (left) { feel.hit(left ? "crank" : "free", 1, left ? (left % 2 ? 0.4 : -0.4) : 0); feel.kick(left ? 0.4 : 0.7, left ? 0.4 : 0.7, left ? 50 : 120, left ? 30 : 60); },
      event: function (what) {
        if (what === "pulse") { feel.swell(0.55, 0.30, 800); later(420, function () { feel.swell(0.10, 0.35, 600); }); } else if (what === "wave") { feel.swell(0.30, 0.45, 1400); later(500, function () { feel.swell(0.55, 0.10, 1200); }); }
        else if (what === "turbo") { feel.hit("load", 0.5); feel.swell(0.35, 0.50, 700); } else if (what === "storm") { feel.swell(0.45, 0.15, 1500); later(900, function () { feel.swell(0.35, 0.25, 1200); }); }
        else if (what === "blackout") { feel.hit("slam", 0.5); later(260, function () { feel.swell(0.40, 0, 1300); }); } else if (what === "zero") feel.swell(0.65, 0.35, 1500);
        else if (what === "airlock") { feel.kick(0.5, 0.5, 300, 20); later(500, function () { feel.swell(0.70, 0.50, 2300); }); } else if (what === "jam") { feel.hit("crank", 1.2); feel.kick(0.7, 0.7, 180, 16); }
        else if (what === "slime") feel.hit("splat", 0.5); else if (what === "crew") [-0.9, 0, 0.9].forEach(function (side, n) { later(n * 150, function () { feel.hit("drone", 1.2, side); }); });
        else if (what === "drone") feel.hit("drone"); else if (what === "dust") later(560, function () { feel.hit("heart", 0.6); }); else feel.hit("pop");
      },
      finale: function () { feel.swell(0.40, 0.35, 2000); for (let n = 0; n < 5; n++) later(300 + n * 260, function () { feel.hit("part", 0.6 + 0.1 * n); }); later(2100, function () { feel.hit("heart", 1.2); }); },
      /** how: { playing, x, z, heading, speed, work, uneven: on which side there is more to clean (-1 to 1), heap: how thick it lies before the brushes, slimy: how much of it is slime, full: of the pod, jam, turbo, floats, dark: the power is cut, storm, along: what it scrapes along, beat: of the heart, wild, light } */
      step: function (now, dt, how) {
        feel.light(how.light); const due = waited.filter(function (one) { return now >= one[0]; }); if (due.length) { waited = waited.filter(function (one) { return now < one[0]; }); due.forEach(function (one) { one[1](); }); }      // first taken out, then run: one of them may put new ones in
        if (!how.playing) { pushed = 0; stood = true; return; }
        const x = how.x || 0, z = how.z || 0, mx = last ? x - last[0] : 0, mz = last ? z - last[1] : 0; last = [x, z]; at.x = x; at.z = z; if (how.heading !== undefined) heading = how.heading;
        const moves = Math.min(1, Math.abs(how.speed) / 5.4), s = now / 1000, lively = 1 + 0.35 * how.wild, slimy = how.slimy || 0;
        if (!how.floats) { feel.run("deck", 1); feel.run("dust", 1 - slimy); if (how.work > 0.1 && !how.jam) feel.run("cleaning", how.work * (1 - 0.6 * slimy), Math.abs(how.uneven || 0) > 0.15 ? how.uneven : 0); feel.run("heap", (how.heap || 0) * (1 - slimy)); feel.run("slime", slimy); }
        const along = how.along && !how.floats && moves > 0.12 && feel.since > 120 ? material(how.along.what) : null; if (along) { FEEL.runs["along " + along] = FEEL.bumps[along].scrape; feel.run("along " + along, 1, how.along.nx === undefined ? 0 : window.PAD.side(-how.along.nx, -how.along.nz, heading)); }
        feel.drive({ moves: moves * lively, metres: Math.abs(how.speed) * dt, work: how.jam ? 0 : Math.min(1, how.work * lively), back: how.speed < 0, x: x, z: z });
        if (moves > 0.10 && stood) { stood = false; feel.strike([0.10, 0.12, 60], 0.9); } else if (moves < 0.03) stood = true;
        const across = Math.abs(mx * Math.cos(heading) - mz * Math.sin(heading)) / Math.max(0.001, dt); slid += (Math.min(1, across / 1.6) - slid) * Math.min(1, dt * 10); if (here.slides && slid > 0.12 && !how.floats) feel.hold(here.slides[0] * slid, here.slides[1] * slid);
        if (how.turbo) feel.hold(0.02, 0.05 + 0.03 * Math.sin(s * 21), 0, 0.10);
        if (how.floats) feel.hold(0.06 + 0.06 * Math.sin(s * 2.4), 0.05 + 0.05 * Math.sin(s * 3.1 + 1));
        if (how.dark && now > darkest) { darkest = now + here.dark[0]; feel.strike(here.dark[1], 0.9); }
        if (how.storm) { const gust = 0.5 + 0.5 * Math.sin(s * 2.1) * Math.sin(s * 0.9 + 1), it = here.storm; feel.hold(it[0] * gust, it[1] * gust); if (now > blown) { blown = now + it[2] * (0.4 + 1.2 * Math.random()); feel.strike(it[3], 0.5 + 0.5 * Math.random(), Math.random() * 1.6 - 0.8); } }
        feel.full(how.jam || how.floats ? 0 : how.full);
        if (how.jam) { const knock = Math.sin(s * 41) > 0.2 ? 1 : 0; feel.hold(0.20 * knock * (0.4 + 0.6 * moves), 0.14 * knock); feel.weigh(["buzz", 0.35, 9, ["slope", 0.30, 0.47]], ["buzz", 0.5, 9, ["slope", pushed * 0.8, pushed * 1.15]]); return; }
        const ground = feel.ground, goal = how.floats || now - freed < 350 ? 0 : 0.06 + 0.42 * how.full + 0.05 * how.work + ground.weight; pushed += (goal - pushed) * (1 - Math.exp(-dt * (goal < pushed ? 14 : 4)));
        const brake = how.floats ? null : ["slope", 0.30, 0.47], push = ground.shape === "late" ? ["slope", pushed * 0.5, pushed * 1.2] : ["slope", pushed * 0.8, pushed * 1.15];      // the brake has a light spring of its own, always the same
        if (ground.tremble && now - freed >= 350) { const shiver = ["buzz", ground.tremble[0] * (0.7 + 0.9 * how.full), 2 * Math.round(Math.min(40, Math.max(4, ground.tremble[1] * Math.abs(how.speed))) / 2), how.speed < 0 ? brake : push]; feel.weigh(how.speed < 0 ? shiver : brake, how.speed < 0 ? push : shiver); } else feel.weigh(brake, how.floats ? null : push);
      },
    };
  };
})();
