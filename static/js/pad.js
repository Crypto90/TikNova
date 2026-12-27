/* Game controllers on a page: what the streamer steers with, and what they feel in their hands while they do.

   It knows nothing of TikNova. It speaks through two functions it is given, with whatever runs tiknova/gamepad.py; where that is not
   there, or has no controller, the browser's own Gamepad API stands in, as far as each browser goes (Firefox cannot shake one, none
   makes a trigger heavy).

   const pad = PAD.open({ say, hear, table });
     say(what, data), hear(what, run)    to the server and back: pad_here, pad_feel; pad_state, pad_now (tiknova/pads.py)
     table                               how things feel in this game: { runs, hits, near } (static/js/games/home_feel.js)
     asleep                              it waits for pad.awake(true)
   pad.pad                               the controller that plays: { name, kind, labels, shakes, trigger_shakes, heavy, shines, via }, or null
   pad.steer() · pad.throttle()          -1 to 1: the left stick and the cross; the right trigger is forward, the left one back
   pad.busy() · pad.last                 is it being driven with; when somebody last did (performance.now)
   pad.press(button)                     set by whoever wants the buttons (P3.input): called once for every press
   pad.pressed.start = …                 one button on its own
   pad.looks(function (x, y, near, dt))  the camera: the right stick, and the buttons on the shoulders (near: 1 closer, -1 further away)
   pad.menu(element, { back, moved })    a dialog is open: stick and cross go through its buttons, the lower button chooses, the right one
                                         closes it. pad.menu(null): it is closed. beside: a way of its own from one button to the next, instead
                                         of PAD.beside
   pad.name("south")                     what is printed on that button of this controller: A, B, ×
   pad.used · pad.changed(run)           was the controller the last thing touched, rather than keys or mouse; called when that changes,
                                         or when another controller comes: then the page names other buttons
   pad.awake(false)                      nobody needs it for a while: it stops looking, and the controller is let go
   pad.feel                              what is felt, see below

   It only plays while its window is in front, exactly like the keyboard: a streamer may play something else with the same controller. */
(function () {
  "use strict";
  const PAD = window.PAD = {};
  const DOWN = ["south", "east", "west", "north", "shoulder_left", "shoulder_right", "", "", "back", "start", "stick_left", "stick_right", "up", "down", "left", "right", "guide"];      // the browsers' order (W3C "standard")
  const PRINTED = {
    ps5: { back: "Create", start: "Options" }, ps4: { back: "Share", start: "Options" }, xbox: { back: "View", start: "Menu", shoulder_left: "LB", shoulder_right: "RB", trigger_left: "LT", trigger_right: "RT" },
    switch: { back: "−", start: "+", shoulder_left: "L", shoulder_right: "R", trigger_left: "ZL", trigger_right: "ZR" }, steam: { back: "View", start: "Menu" }, other: { back: "Back", start: "Start" },
  };
  const COMMON = { shoulder_left: "L1", shoulder_right: "R1", trigger_left: "L2", trigger_right: "R2", stick_left: "L3", stick_right: "R3" }, SHAPES = { cross: "×", circle: "○", square: "□", triangle: "△" };
  const STRENGTH = { off: 0, soft: 0.5, medium: 0.75, strong: 1 }, FIRM = { off: 0.2, soft: 0.2, medium: 0.7, strong: 1.2 };      // how hard it shakes, and how heavy the triggers get: the hand is on them all the time
  const LIGHTEST = 1 / 8;      // the least a heavy trigger can do, the first of its eight steps: less than that is nothing at all
  const CLEANED = 0.4;      // how much of a ground is left once it is clean: it runs smoothly there, and one feels at once where there is still something to do
  const clamp = function (value, low, high) { return Math.max(low, Math.min(high, value)); };
  const both = function (a, b) { return a > 1 || b > 1 ? Math.max(a, b) : 1 - (1 - a) * (1 - b); };      // two things felt at once: never more than everything (a blow may be more than that before the strength the streamer wants takes its share)
  /** What a stick or a trigger means: nothing near its middle (sticks never rest exactly there), everything a little before its end. */
  const past = PAD.past = function (value, from, to, bend) { return Math.sign(value) * Math.pow(clamp((Math.abs(value) - from) / (to - from), 0, 1), bend || 1); };

  // ── What is felt ───────────────────────────────────────────────────────
  //
  // Two motors: a slow, deep one in the left hand and a quick, fine one in the right (even, below, spreads it); some controllers have two more in their triggers, and
  // those of a DualSense can push back. A game says what happens, once a frame or once at all, and mix() makes of it how hard everything
  // shakes right now. What goes on all the time is kept so low that it is hardly there: one feels single things, not a drone.

  /** What each kind of controller has in it, so that the same thing feels as right as it can on every one of them.
        click: the shortest click that is still felt, in milliseconds, stretch: how much longer short things last, spread: how much farther apart the parts of
        one thing come, apart: the least time between two grains of the ground, starts: what a motor needs to move at all (slow, quick, and those in the
        triggers), least: what is less than that is left out, even: there is one motor in each hand.
      On most of them the slow motor is in the left hand and the quick one in the right. Both are always driven with the same strength: what is stronger in
      one hand seems to be broken. Only what happens on one side of the robot is stronger there, and weaker in the other hand. A Switch controller has both
      motors in each hand and knows no sides.
      Motors with a weight on their axle (Xbox, PlayStation 4, most others) take 50 to 100 milliseconds to spin up and do not turn at all when they get too
      little; coils and resonant ones (DualSense, Steam Controller of 2026, Switch) answer at once and know very soft things. */
  PAD.HANDS = {
    ps5: { click: 18, stretch: 1, spread: 1, apart: 34, starts: [0, 0, 0, 0], least: 0.008, even: true },
    steam: { click: 24, stretch: 1.1, spread: 1.1, apart: 42, starts: [0.03, 0.03, 0, 0], least: 0.02, even: true },
    switch: { click: 26, stretch: 1.2, spread: 1.15, apart: 46, starts: [0.04, 0.05, 0, 0], least: 0.02 },
    ps4: { click: 48, stretch: 1.6, spread: 1.5, apart: 85, starts: [0.09, 0.09, 0, 0], least: 0.03, even: true },
    xbox: { click: 48, stretch: 1.6, spread: 1.5, apart: 80, starts: [0.09, 0.09, 0.06, 0.06], least: 0.03, even: true },
    other: { click: 60, stretch: 1.8, spread: 1.7, apart: 110, starts: [0.14, 0.14, 0, 0], least: 0.04, even: true },
  };

  const OWN = { menu: [0, 0.24, 14], choose: [0.18, 0.34, 26] };

  /** What it is like to run into something, whatever it is made of. A place may have its own: feel.place({ bump }).
        light, hard: how much both handles rattle at the lightest and at the hardest blow, ms, longer: for how long, and how much longer at the hardest,
        rate: how fast, against what the thing itself says, hit: the first knock, made of what was hit, calm: what is left of the ground meanwhile,
        left, right: what the triggers get of it, after: how far into it they begin (on a DualSense: as long as one of its triggers shakes its motors are
        silent, so the hands come first), lasts: their milliseconds */
  PAD.BUMP = { light: 0.6, hard: 1, ms: 260, longer: 160, rate: 1, hit: 1, calm: 0.25, left: 0.75, right: 0.75, after: 0.5, lasts: 140 };

  /** On which side of something that looks along heading a place lies that is dx, dz away: -1 left, 1 right. */
  PAD.side = function (dx, dz, heading) { const far = Math.hypot(dx, dz); return far < 0.3 ? 0 : -(dx * Math.cos(heading) - dz * Math.sin(heading)) / far; };

  /** table.runs[name], a ground the wheels run over: { at: how loud it is when it is all there is,
        moves: [low, high] by driving over it, work: [low, high] by cleaning it, wave: [metres, how much of it comes and goes],
        grain: [metres between two of them, low, high, milliseconds, "work": only where something is cleaned], or several of those,
        joint: { x, z: how large a slab, a tile or a plank is, skew: every other row is shifted by this share, hit: what is felt when the wheels go over
                 the gap between two of them, covered: how much of it the dirt on top swallows (0.7) }. They lie where they lie: driving along a plank
                 nothing is felt, driving across it every one of them,
        weight: how much heavier the trigger gets, shape: "early" (it gives way when it is pressed further) or "late" (it gets heavier),
        tremble: [force, times a metre]: it shivers instead,
        always: it is no floor that gets smoother when it is clean, but something wet, or a wall }
      table.hits[name], something that happens once: [low, high, milliseconds], or a list of them, each with how many milliseconds later it comes and,
        if it is to come and go like a breath, "swells"
      table.near[name], something that stands nearby or is in the air: { from, full: how loud it is when it is first felt and when all of it is felt,
        wave: [milliseconds, low, high] it comes and goes, every: milliseconds, hit or turns: what is felt then (turns: one after the other), chance: not on the beat } */
  PAD.Feel = function (table) {
    let own = {};                                                 // what is different in the place that is played
    const find = function (kind, name) { return own[kind] && own[kind][name] || table && table[kind] && table[kind][name]; };      // looked up when it is needed: a level that arrives later may bring its own
    const under = {}, sides = {}, around = {}, grains = {}, cells = {}, beats = {}, pulses = [];
    let strength = 1, struck = -1e9, hardest = 0, calmer = 1, swung = [0, 0], motion = { moves: 0, metres: 0, work: 0, back: false }, held = [0, 0, 0, 0], weights = [null, null], light = null, way = 0, grained = 0, kicked = null, filled = 0, knocked = 0, ground = { weight: 0, shape: "", tremble: null };
    /** What each hand gets of a slow and a quick part: the same in both, unless it lies on one side (-1: all on the left, 1: all on the right). */
    const hands = function (parts, side, hand) {
      if (!hand.even) return [parts[0], parts[1]];
      const most = Math.max(parts[0], parts[1]), mean = Math.sqrt((parts[0] * parts[0] + parts[1] * parts[1]) / 2), same = mean + (most - mean) * Math.min(1, most), aside = Math.min(1, Math.abs(side || 0)), near = same * (1 + 0.25 * aside), far = same * (1 - 0.75 * aside);      // what is soft stays as soft when it is in both, what is strong is all of it in both
      return side > 0 ? [far, near] : [near, far];
    };
    const pulse = function (ms, parts, shape, after, side, rate) { if (pulses.length >= 28) pulses.shift(); pulses.push({ at: null, ms: ms, parts: parts, shape: shape, after: after || 0, side: side || 0, rate: rate || 0 }); };      // its time runs from the first frame that has felt it, so that no click is over before it was there
    /** One thing that happens, or several that belong together. side: -1 at the left hand, 1 at the right one, 0 in both. */
    const strike = function (spec, much, side, shape) {
      if (!spec || !(much > 0.03)) return;
      (Array.isArray(spec[0]) ? spec : [spec]).forEach(function (one) {
        pulse(one[2], [one[0] * much, one[1] * much, 0, 0], one[4] || (one[2] > 70 ? "fades" : shape || "click"), one[3], side);
      });
    };
    /** A blow against the whole controller: both hands get all of it, what comes first is held for a moment and not only a click, and with half the strength it is nearly as strong: it has to be noticed. */
    const slam = function (spec, much, side) {
      much /= Math.pow(Math.max(0.2, strength), 0.85);
      (Array.isArray(spec[0]) ? spec : [spec]).forEach(function (one, n) {
        const all = n ? 0 : Math.max(one[0], one[1]);
        pulse(one[2] * 1.5, [Math.max(all, one[0]) * much, Math.max(all, one[1]) * much, 0, 0], one[3] ? one[2] > 70 ? "fades" : "click" : "blow", (one[3] || 0) * 1.5, side);
      });
    };
    const feel = {
      /** The place that is played: { runs, hits, near }, what is there in place of the table's own. */
      place: function (over) { own = over || {}; [grains, cells, beats].forEach(function (list) { Object.keys(list).forEach(function (key) { delete list[key]; }); }); },
      /** Once a frame for everything that is under the wheels, by the name of its sound; what the table does not know is only heard. side: -1 it is only on the left, 1 only on the right. */
      run: function (name, level, side) { const it = find("runs", name); if (it && level > 0.004) { under[name] = Math.max(under[name] || 0, Math.min(1, level / (it.at || 0.3))); sides[name] = side || 0; } },
      /** Once a frame for everything that is around: how loud it is here. */
      near: function (name, level) { const it = find("near", name); if (!it) return; const from = it.from || 0, much = Math.min(1, (level - from) / Math.max(0.01, (it.full || 0.3) - from)); if (much > 0.03) around[name] = Math.max(around[name] || 0, much); },
      hit: function (name, force, side) { strike(find("hits", name) || OWN[name], force === undefined ? 1 : Math.min(1.4, force), side); },
      strike: function (spec, force, side) { strike(spec, force === undefined ? 1 : Math.min(1.4, force), side); },
      /** It ran into something. spec: { hit, kick: [force, times a second, milliseconds] } or nothing, when nobody knows what it is; blow: what P3.Rider says of it: { hard: 0 to 1, nx, nz: which way it was pushed, soft: it gives way }; heading: where it looks.
          It goes through all of the controller, through both hands and both triggers, most where it was hit, and a hard one swings out. Light taps are felt as well. */
      bump: function (spec, blow, heading) {
        const now = performance.now(), hard = Math.min(1, blow.hard * 1.5), it = spec || { hit: [[0.9, 0.45, 100]], kick: [0.55, 36, 90] }; if (hard < 0.09 || now - struck < (hard > hardest * 1.6 ? 20 : 320)) return false; struck = now; hardest = hard;
        const aside = PAD.side(-blow.nx, -blow.nz, heading), side = Math.sign(aside) * Math.max(0, Math.min(1, (Math.abs(aside) - 0.12) / 0.7));      // straight ahead it is the same in both hands, and the farther out it was hit the more it moves over to that side
        const how = Object.assign({}, PAD.BUMP, own.bump);
        slam(it.hit, (blow.soft ? 0.25 + 0.4 * hard : 0.4 + 0.8 * hard) * how.hit, side);
        const ms = (how.ms + how.longer * hard) * (blow.soft ? 0.6 : 1), all = (how.light + (how.hard - how.light) * hard) * (blow.soft ? 0.6 : 1) / Math.pow(Math.max(0.2, strength), 0.85);      // both handles rattle with it, the same in both
        pulse(ms, [all, all, 0, 0], "rattles", 0, side, Math.max(9, Math.min(16, it.kick[1] / 3)) * how.rate);
        const force = Math.min(1, it.kick[0] * (0.8 + 0.7 * hard)) * (blow.soft ? 0.5 : 1); feel.kick(force * how.left * (1 - 0.6 * Math.max(0, side)), force * how.right * (1 + 0.6 * Math.min(0, side)), how.lasts, Math.min(50, it.kick[1]), ms * how.after); calmer = how.calm;      // the handles first, then the triggers
        return true;
      },
      /** How long ago it ran into something, in milliseconds. */
      get since() { return performance.now() - struck; },
      /** One long breath: it comes and goes. */
      swell: function (low, high, ms) { pulse(ms, [low, high, 0, 0], "swells"); },
      /** A blow in the triggers: how hard (left, right: 0 to 1), how long, and how often a second it knocks. after: so many milliseconds later (70) on a DualSense, whose motors are silent as long as one of its triggers shakes: the hands get theirs first. */
      kick: function (left, right, ms, rate, after) { if (Math.max(left, right) > 0.04) kicked = { at: null, ms: ms, force: [left, right], rate: rate || 40, after: after === undefined ? 70 : after }; },
      /** This frame only: how hard it shakes, as long as something lasts. The last two are the triggers. */
      hold: function (low, high, left, right) { held = [both(held[0], low), both(held[1], high), both(held[2], left || 0), both(held[3], right || 0)]; },
      /** The same for what goes from one hand to the other: this one is not evened out. */
      swing: function (left, right, left_, right_) { swung = [both(swung[0], left), both(swung[1], right)]; feel.hold(0, 0, left_, right_); },
      /** This frame only: how heavy the triggers are: a number (0 to 1), ["slope", where it begins, at its end], or ["buzz", force, times a second,
          what a trigger with springs does in its place]: as long as a trigger of a DualSense shakes its motors are silent, so what lasts belongs into the hands. */
      weigh: function (left, right) { weights = [left, right]; },
      /** This frame only: how full it is (0 to 1). Where no trigger can get heavier, a soft knock says so, the fuller the more often. */
      full: function (part) { filled = part; },
      light: function (rgb) { light = rgb; },
      /** Once a frame, how it drives: { moves: 0 to 1, and a little more when it gets wild, metres: since the last frame, work: 0 to 1, back: backwards, x, z: where it is }. */
      drive: function (how) { motion = how; },
      /** What the ground does to the trigger: { weight, shape, tremble }. */
      get ground() { return ground; },
      get weight() { return ground.weight; },
      quiet: function () { pulses.length = 0; held = [0, 0, 0, 0]; swung = [0, 0]; kicked = null; },
      /** What to do now: { feel: [low, high, left trigger, right trigger], weights, light }. how: { hand: one of PAD.HANDS, triggers: they have motors of their own, heavy: they can be made heavy, much: how strong the streamer wants it }. */
      mix: function (now, how) {
        strength = how.much === undefined ? 1 : how.much;
        const floor = [0, 0], beside = [0, 0], air = [0, 0], hand = how.hand || PAD.HANDS.ps5, apart = hand.apart; let widest = 0; way += motion.metres; ground = { weight: 0, shape: "", tremble: null };
        Object.keys(under).forEach(function (name) {
          const it = find("runs", name), much = under[name]; delete under[name];
          if (!it) return;
          const drives = it.moves || [0, 0], works = it.work || [0, 0], swings = it.wave ? 1 - it.wave[1] * (0.5 + 0.5 * Math.sin(way / it.wave[0] * Math.PI * 2)) : 1, there = much * Math.max(motion.moves, motion.work), rest = it.always ? 1 : CLEANED + (1 - CLEANED) * Math.min(1, motion.work * 1.5);
          const side = sides[name] || 0, part = [0, 1].map(function (n) { return Math.min(1, much * swings * (drives[n] * motion.moves * rest + works[n] * motion.work)); }), into = side ? beside : floor;
          (side ? hands(part, side, hand) : part).forEach(function (one, n) { into[n] = both(into[n], one); });
          ground.weight = Math.max(ground.weight, (it.weight || 0) * much * Math.min(1, motion.moves));
          if (there > widest && (it.shape || it.tremble)) { widest = there; ground.shape = it.shape || ""; ground.tremble = it.tremble && motion.moves > 0.2 ? [it.tremble[0] * much * motion.moves * rest, it.tremble[1]] : null; }
          if (it.joint && motion.x !== undefined) {
            const j = it.joint, row = j.z ? Math.floor(motion.z / j.z) : 0, col = j.x ? Math.floor(motion.x / j.x + (row % 2 ? j.skew || 0 : 0)) : 0, was = cells[name]; cells[name] = [col, row];
            if (was && (was[0] !== col || was[1] !== row) && motion.metres > 0 && now - grained > apart) { grained = now; strike(j.hit, much * (0.45 + 0.55 * motion.moves) * (1 - (j.covered === undefined ? 0.7 : j.covered) * motion.work), 0, "grain"); }
          }
          if (it.grain) (Array.isArray(it.grain[0]) ? it.grain : [it.grain]).forEach(function (grain, layer) {
            const key = name + layer, worked = grain[4] === "work", only = worked ? motion.work : 1; let next = grains[key] === undefined ? grain[0] * Math.random() : grains[key]; next -= motion.metres * much * only;
            if (next <= 0) {
              next = grain[0] * (0.35 + 1.3 * Math.random());      // never in step: grains lie as they fell
              if (now - grained > apart) { grained = now; const hard = (0.5 + 0.5 * Math.random()) * Math.max(1, motion.moves) * Math.sqrt(much) * (worked ? 0.45 + 0.55 * only : rest); pulse(grain[3], [grain[1] * hard, grain[2] * hard, 0, 0], "grain", 0, side); }
            }
            grains[key] = next;
          });
        });
        Object.keys(around).forEach(function (name) {
          const it = find("near", name), much = around[name]; delete around[name];
          if (!it) return;
          if (it.wave) { const k = Math.pow(0.5 - 0.5 * Math.cos(now / it.wave[0] * Math.PI * 2), 1.5) * much; air[0] = both(air[0], it.wave[1] * k); air[1] = both(air[1], it.wave[2] * k); }
          if (!it.every) return;
          const due = beats[name]; if (!due || now > due.at + it.every * 3) { beats[name] = { at: now + it.every * Math.random(), turn: due ? due.turn : 0 }; return; }
          if (now >= due.at) { due.at += it.every * (it.chance ? 0.3 + 1.4 * Math.random() : 1); strike(it.turns ? it.turns[due.turn % it.turns.length] : it.hit, much * (it.chance ? 0.5 + 0.5 * Math.random() : 1)); due.turn += 1; }
        });
        const out = hands(held, 0, hand).concat(held.slice(2)), aside = how.triggers ? [0.6, motion.back ? 2 : 3] : null;      // the ground is felt in the trigger that drives, where it has a motor
        const add = function (low, high, share) { out[0] = both(out[0], low * share); out[1] = both(out[1], high * share); };
        const sky = hands(air, 0, hand), earth = hands(floor, 0, hand); add(swung[0], swung[1], 1); add(sky[0], sky[1], 1); const calm = now - struck < 400 ? calmer : 1; add(earth[0], earth[1], (aside ? 0.55 : 1) * calm); add(beside[0], beside[1], (aside ? 0.55 : 1) * calm);      // while it rattles from a blow the ground steps back
        if (aside) out[aside[1]] = both(out[aside[1]], Math.min(1, aside[0] * Math.max(floor[0], floor[1], beside[0], beside[1])));
        for (let n = pulses.length - 1; n >= 0; n--) {
          const one = pulses[n]; if (one.at === null) one.at = now + one.after * hand.spread;
          const ms = one.shape === "swells" || one.shape === "fades" ? one.ms : Math.max(hand.click, one.ms * hand.stretch), t = (now - one.at) / ms;
          if (t < 0) continue;                                    // its turn comes later
          if (t >= 1) { pulses.splice(n, 1); continue; }
          const k = one.shape === "rattles" ? (Math.sin((now - one.at) / 1000 * one.rate * Math.PI * 2) >= 0 ? 1 : 0.35) * Math.pow(1 - t, 0.6) : one.shape === "blow" ? t < 0.45 ? 1 : Math.pow((1 - t) / 0.55, 1.3) : one.shape === "swells" ? Math.pow(Math.sin(t * Math.PI), 1.4) : one.shape === "fades" ? Math.pow(1 - t, 1.3) : 1;
          const mine = aside && one.shape === "grain", here = hands(one.parts, one.side, hand); add(here[0] * k, here[1] * k, (mine ? 0.4 : 1) * (one.shape === "grain" ? calm : 1)); if (mine) out[aside[1]] = both(out[aside[1]], Math.max(one.parts[0], one.parts[1]) * 0.8);
        }
        if (how.heavy) weights = weights.map(function (what) { return what && what[0] === "buzz" && what[3] ? what[3] : what; });
        if (kicked) {
          if (kicked.at === null) kicked.at = now + (how.triggers ? 0 : kicked.after);
          const left = 1 - (now - kicked.at) / kicked.ms;
          if (left <= 0) kicked = null; else if (left <= 1) for (let n = 0; n < 2; n++) if (kicked.force[n] > 0.04) { weights[n] = ["buzz", kicked.force[n], kicked.rate]; if (how.triggers) out[2 + n] = both(out[2 + n], kicked.force[n] * left); }
        }
        if (how.triggers) for (let n = 0; n < 2; n++) if (weights[n] && weights[n][0] === "buzz") out[2 + n] = both(out[2 + n], weights[n][1] * (Math.sin(now / 1000 * Math.PI * 2 * Math.min(9, weights[n][2])) > 0 ? 0.7 : 0.1));      // it cannot be made to shiver: its motor does
        if (!how.heavy && filled > 0.5 && motion.moves > 0.2 && now > knocked) { const much = (filled - 0.5) * 2; knocked = now + 1700 - 900 * much; if (aside) kicked = kicked || { at: null, ms: 90, force: aside[1] === 3 ? [0, 0.16 + 0.24 * much] : [0.16 + 0.24 * much, 0], rate: 20 }; else pulse(70, [0.14 + 0.16 * much, 0, 0, 0], "fades"); }
        filled = 0;
        const said = { feel: out, weights: weights, light: light };
        held = [0, 0, 0, 0]; swung = [0, 0]; weights = [null, null]; motion = { moves: 0, metres: 0, work: 0, back: false };      // a game that stands still says nothing, and nothing is felt
        return said;
      },
    };
    return feel;
  };

  // ── The controllers the browser sees ───────────────────────────────────

  const kindOf = PAD.kindOf = function (id) {
    const name = String(id).toLowerCase();
    if (/dualsense|0ce6|0df2/.test(name)) return "ps5";
    if (/054c|dualshock|playstation/.test(name)) return "ps4";
    if (/057e|pro controller|joy-con|nintendo/.test(name)) return "switch";
    if (/28de|steam/.test(name)) return "steam";
    return /xbox|xinput|045e/.test(name) ? "xbox" : "other";
  };
  const LETTERS = PAD.LETTERS = { ps5: ["cross", "circle", "square", "triangle"], ps4: ["cross", "circle", "square", "triangle"], switch: ["B", "A", "Y", "X"] };
  function browsers() {                                            // [what it is, what is held, the thing that shakes] of the one touched last
    let found = null; const all = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let n = 0; n < all.length; n++) if (all[n] && all[n].connected && all[n].mapping === "standard" && (!found || all[n].timestamp > found.timestamp)) found = all[n];
    if (!found) return null;
    const kind = kindOf(found.id), motor = found.vibrationActuator || null, effects = motor && motor.effects || (motor && motor.playEffect ? ["dual-rumble"] : []), trigger = function (n) { return found.buttons[n] ? found.buttons[n].value : 0; };
    return {
      about: { id: "browser-" + found.index, name: found.id.replace(/\s*\(.*$/, "").replace(/^\w{4}-\w{4}-/, ""), kind: kind, labels: LETTERS[kind] || ["A", "B", "X", "Y"], link: "", battery: null, shakes: effects.indexOf("dual-rumble") >= 0, trigger_shakes: effects.indexOf("trigger-rumble") >= 0, heavy: false, shines: false, via: "browser" },
      axes: [found.axes[0] || 0, found.axes[1] || 0, found.axes[2] || 0, found.axes[3] || 0, trigger(6), trigger(7)],
      down: DOWN.filter(function (name, n) { return name && found.buttons[n] && found.buttons[n].pressed; }), motor: motor,
    };
  }

  /** From the button the focus is on to the next one that way, by where they stand on the screen; the first one if the focus is on none of them, nothing if there is none that way.
      What stands in the same group comes first: in a long list that is scrolled, the row above can lie behind the button that closes it.
      To the left and the right only what stands in the same row counts: at the end of a row the way does not lead somewhere else. */
  PAD.beside = function (element, now, x, y) {
    const all = Array.from(element.querySelectorAll("button")).filter(function (button) { return !button.disabled && button.getClientRects().length; }), from = all.indexOf(now) >= 0 ? now : null;
    let best = from || all[0], least = Infinity;
    if (from && (x || y)) {
      const middle = function (button) { const box = button.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2, box.height / 2]; }, here = middle(from); best = null;
      [from.parentNode, element].some(function (group) {
        all.forEach(function (button) {
          if (!group.contains(button)) return;
          const there = middle(button), dx = there[0] - here[0], dy = there[1] - here[1], along = dx * x + dy * y, off = Math.abs(dx * y) + Math.abs(dy * x);
          if (along > (y ? Math.max(4, Math.min(here[2], there[2])) : 4) && (y || off < here[2] + there[2]) && along + off * 2.4 < least) { least = along + off * 2.4; best = button; }
        });
        return best;
      });
    }
    return best;
  };

  // ── One page's controller ──────────────────────────────────────────────

  const AWAY = 60000;      // a controller nobody has touched for this long lies on the table, and does not rattle there
  PAD.open = function (o) {
    const state = { config: o.config || { on: false, feel: "soft", triggers: true, flip: false }, library: "", pads: [], used: null }, told = [], eyes = [], REST = [0, 0, 0, 0, 0, 0], began = performance.now();
    let axes = REST, down = [], now_ = { axes: REST, down: [] }, front = document.hasFocus(), fronted = began, dialog = null, repeat = 0, at = null, before = performance.now(), number = 0, sent = "", sentAt = -1e9, felt = false, motor = null, shaken = "0,0,0,0", shakenAt = -1e9, closed = !!o.asleep;
    const pad = { pad: null, config: state.config, last: -1e9, hand: -1e9, used: false, pressed: {}, press: null, feel: PAD.Feel(o.table), state: state };
    const tell = function () { told.forEach(function (run) { run(pad); }); };
    const touched = function (yes) { if (pad.used !== yes) { pad.used = yes; tell(); } };
    const stick = function (n) { return past(axes[n], 0.13, 0.94, 1.5); };
    const cross = function (less, more) { return (down.indexOf(more) >= 0 ? 1 : 0) - (down.indexOf(less) >= 0 ? 1 : 0); };
    pad.steer = function () { return dialog ? 0 : clamp(stick(0) + cross("left", "right"), -1, 1); };
    pad.throttle = function () { return dialog ? 0 : clamp(past(axes[5], 0.04, 0.95) - past(axes[4], 0.04, 0.95) - past(axes[1], 0.3, 0.8) + cross("down", "up"), -1, 1); };      // the stick alone is enough to drive; a hand that only steers with it does not push it far enough
    pad.busy = function () { return pad.steer() !== 0 || pad.throttle() !== 0; };
    const touching = function () { return down.length > 0 || axes[4] > 0.04 || axes[5] > 0.04 || [0, 1, 2, 3].some(function (n) { return stick(n) !== 0; }); };
    pad.held = function (button) { return down.indexOf(button) >= 0; };
    pad.looks = function (run) { eyes.push(run); };
    pad.changed = function (run) { told.push(run); run(pad); };
    pad.name = function (button) {
      const kind = pad.pad ? pad.pad.kind : "other", face = ["south", "east", "west", "north"].indexOf(button);
      if (face >= 0) { const label = pad.pad && pad.pad.labels[face] || "ABXY"[face]; return SHAPES[label] || label; }
      return (PRINTED[kind] || PRINTED.other)[button] || COMMON[button] || button;
    };
    pad.menu = function (element, options) {
      if (dialog && at) at.classList.remove("pad-at");
      dialog = element ? Object.assign({ element: element }, options) : null; at = null; repeat = Infinity;      // a stick that is still held from driving does not go through the dialog
      if (dialog && pad.used) go(0, 0);
    };
    pad.awake = function (yes) {
      if (yes === !closed) return;
      closed = !yes;
      if (closed) { pad.feel.quiet(); still(); } else { before = performance.now(); front = document.hasFocus(); fronted = before; hello(); requestAnimationFrame(turn); }
    };

    function go(x, y) {
      const best = (dialog.beside || PAD.beside)(dialog.element, document.activeElement, x, y);
      if (!best) return;
      if (at) at.classList.remove("pad-at");
      if (best !== at && (x || y)) pad.feel.hit("menu");
      at = best; at.classList.add("pad-at"); at.focus({ preventScroll: false });
      if (dialog.moved) dialog.moved();
    }
    function inDialog(button) {
      if (button === "south") { const chosen = at || document.activeElement; if (chosen && dialog.element.contains(chosen)) { pad.feel.hit("choose"); chosen.click(); } else go(0, 0); }
      else if (button === "east" && dialog.back) dialog.back();
      else { const way = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[button]; if (way) { repeat = performance.now() + 420; go(way[0], way[1]); } }
    }
    function press(button) {
      pad.last = performance.now(); touched(true);
      if (dialog && button !== "start") inDialog(button); else if (pad.pressed[button]) pad.pressed[button](); else if (pad.press && !dialog) pad.press(button);
    }
    /** What is held now. A window that is not in front hears nothing, and what was held when it came to the front does not count as pressed. */
    function take(next) {
      const fresh = next.down.filter(function (button) { return down.indexOf(button) < 0; });
      axes = next.axes; down = next.down;
      if (Math.abs(axes[0]) > 0.4 || Math.abs(axes[1]) > 0.4 || Math.abs(axes[2]) > 0.4 || Math.abs(axes[3]) > 0.4 || axes[4] > 0.2 || axes[5] > 0.2) touched(true);
      fresh.forEach(press);
    }

    // ── Which controller it is ──
    const own = function () { const pads = state.pads.filter(function (one) { return one.id === state.used; }); return pads[0] || state.pads[0] || null; };
    const missing = function () { return state.library === null || (state.library === "" ? performance.now() - began > 4000 : true); };      // it comes up in a moment, and then it knows more than the browser
    let seen = null;
    function look() {
      const mine = state.config.on ? own() : null, browser = state.config.on && (!mine ? missing() : mine.kind === "xbox" && !mine.trigger_shakes && !mine.heavy) ? browsers() : null;
      const next = mine ? Object.assign({}, mine, { via: "app" }) : browser ? browser.about : null;
      // On Windows only the browser reaches the motors in the triggers of an Xbox controller, and only for the window in front: then it does all of the shaking.
      motor = browser && (!mine || browser.about.kind === "xbox" && browser.about.trigger_shakes) ? browser : null;
      if (mine && motor) next.trigger_shakes = true;
      const key = next ? JSON.stringify([next.id, next.name, next.kind, next.labels, next.via, next.trigger_shakes]) : "";
      if (key !== seen) { seen = key; pad.pad = next; if (!next) { take({ axes: REST, down: [] }); pad.used = false; } tell(); } else if (next) pad.pad = next;
      if (front) { if (mine) { if (now_.axes !== axes || now_.down !== down) take(now_); } else if (browser) take(browser); }
    }

    // ── What it feels ──
    function still() { if (felt) { felt = false; sent = ""; send({ feel: [0, 0, 0, 0], weights: [null, null], light: null }); } shakes([0, 0, 0, 0]); }
    function send(what) { number += 1; o.say("pad_feel", Object.assign({ n: number }, what)); }
    function shakes(parts) {                                       // the browser's way: an effect that lasts a moment, and is said again before it ends
      const box = motor && motor.motor, key = parts.map(function (part) { return Math.round(part * 24); }).join(), now = performance.now(), any = parts.some(function (part) { return part > 0.02; });
      if (!box || !box.playEffect || (key === shaken ? !any || now - shakenAt < 110 : now - shakenAt < 40 && any)) return;
      shaken = key; shakenAt = now;
      const done = any ? box.playEffect(motor.about.trigger_shakes ? "trigger-rumble" : "dual-rumble", { startDelay: 0, duration: 170, strongMagnitude: parts[0], weakMagnitude: parts[1], leftTrigger: parts[2], rightTrigger: parts[3] }) : box.reset ? box.reset() : null;
      if (done && done.catch) done.catch(function () { /* another effect took its place */ });
    }
    const fine = function (level) { const many = level < 0.1 ? 160 : 40; return Math.round(level * many) / many; };      // what is soft needs smaller steps, or it is there one moment and gone the next
    function touch(now) {
      const it = pad.pad, hand = it && PAD.HANDS[it.kind] || PAD.HANDS.other, how = { hand: hand, triggers: !!it && it.trigger_shakes && state.config.triggers, heavy: !!it && it.heavy && state.config.triggers, much: STRENGTH[state.config.feel] || 0 }, said = pad.feel.mix(now, how);
      if (!it || !front) return;
      if (touching()) pad.hand = now;
      if (!o.always && (!pad.used && !pad.busy() || now - pad.hand > AWAY)) { still(); return; }      // somebody plays with the keys, or auto mode does and the controller was put down
      const much = how.much, parts = said.feel.map(function (part, n) { const level = clamp(part * much, 0, 1); return n > 1 && !how.triggers || level < hand.least ? 0 : fine(hand.starts[n] + (1 - hand.starts[n]) * level); });
      if (motor) shakes(parts);
      if (it.via !== "app") return;
      const firm = FIRM[state.config.feel] || FIRM.soft;
      const steps = function (force, by, many) { return Math.round(clamp(force * by, 0, 1) * many) / many; };
      const spring = function (force, many) { return force < 0.02 ? 0 : steps(LIGHTEST + firm * Math.max(0, force - 0.15), 1, many); };      // light is the first step, never nothing, and everything else goes on from there
      const heavy = function (what) {                              // a trigger knows eight steps, and where it gets heavier on its way a spring lies in between
        if (!it.heavy || !state.config.triggers || !what) return null;
        if (what[0] === "buzz") { if (!much) return ["weight", LIGHTEST]; const force = steps(what[1], 0.5 + 0.5 * much, 8); return force ? ["buzz", force, Math.max(1, Math.round(what[2]))] : ["weight", LIGHTEST]; }
        if (what[0] !== "slope") { const force = spring(what, 8); return force ? ["weight", force] : null; }
        return Math.max(what[1], what[2]) < 0.02 ? null : ["slope", spring(Math.max(0.02, what[1]), 16), spring(Math.max(0.02, what[2]), 16)];
      };
      const next = { feel: motor ? [0, 0, 0, 0] : parts, weights: said.weights.map(heavy), light: it.shines && said.light ? said.light.map(function (part) { return Math.round(clamp(part, 0, 1) * 15) * 17; }) : null };
      const key = JSON.stringify(next), shaking = next.feel.some(Boolean), anything = shaking || next.weights.some(Boolean) || !!next.light;
      if (!anything && !felt) return;                              // silence is said once, and not to a controller that never felt anything
      if (key === sent ? !anything || now - sentAt < (shaking ? 120 : 900) : now - sentAt < 14) return;      // as long as something is felt it is said again and again: the other end lets go when nobody speaks
      sent = key; sentAt = now; felt = anything; send(next);
    }

    // ── Every frame ──
    function turn(now) {
      if (closed) return;
      requestAnimationFrame(turn);
      const dt = Math.min(0.05, Math.max(0.001, (now - before) / 1000)); before = now;
      if (front !== document.hasFocus()) focus(!front);
      look();
      if (pad.busy()) pad.last = performance.now();
      if (dialog) {
        const x = Math.abs(axes[0]) > 0.55 ? Math.sign(axes[0]) : cross("left", "right"), y = Math.abs(axes[1]) > 0.55 ? Math.sign(axes[1]) : cross("up", "down");
        if (!x && !y) repeat = 0; else if (repeat !== Infinity && performance.now() > repeat) { repeat = performance.now() + (repeat ? 150 : 420); if (Math.abs(axes[1]) > Math.abs(axes[0]) || !x) go(0, y); else go(x, 0); }
      } else {
        const x = stick(2), y = stick(3) * (state.config.flip ? -1 : 1), near = cross("shoulder_left", "shoulder_right");
        eyes.forEach(function (run) { run(x, y, near, dt); });
      }
      touch(performance.now());
    }
    function focus(yes) {
      front = yes; fronted = performance.now();
      if (yes) { hello(); down = now_.down; axes = now_.axes; } else { axes = REST; down = []; pad.feel.quiet(); still(); }
    }
    /** "This page needs the controllers." For a while after another window came to the front, too; then they are free for whatever is played there. */
    function hello() { if (!closed && (front || performance.now() - fronted < 30000)) o.say("pad_here", {}); }

    o.hear("pad_state", function (next) { Object.assign(state, next); pad.config = state.config; if (!state.config.on || !state.pads.length) now_ = { axes: REST, down: [] }; if (!state.config.on) still(); tell(); });
    o.hear("pad_now", function (next) { now_ = next; if (!closed && front && state.config.on && own() && next.down.some(function (button) { return down.indexOf(button) < 0; })) look(); });      // a press is not left for the next frame: it may be over by then
    window.addEventListener("focus", function () { if (!front && !closed) focus(true); });
    window.addEventListener("blur", function () { if (front && !closed) focus(false); });
    pad.leave = function () { touched(false); if (at) { at.classList.remove("pad-at"); at = null; } };      // keys or the mouse take over
    ["keydown", "pointerdown"].forEach(function (name) { window.addEventListener(name, pad.leave, true); });
    setInterval(hello, 2000); hello();
    if (!closed) requestAnimationFrame(turn);
    return pad;
  };
})();
