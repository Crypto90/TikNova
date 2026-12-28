/* VacuumAdventure: the streamer drives a classic round robot through real places: a living room after film night, a garden full of flowers
   (tiknova/home.py). The places are in files of their own (home_site.js says how one is built); this is the game: the robot,
   what it picks up, what the gifts do, the camera, the panels. The page (templates/overlays/home.html) gives the words;
   HOME.start(THREE, options) builds everything step by step (a generator for P3.build) and returns what the page calls when the
   server speaks: event(data), state(next), round(next), won(). It stands still until the page calls open(). */
(function () {
  "use strict";
  const HOME = window.HOME, TAU = Math.PI * 2, TOTAL = 100000;     // TOTAL: what a dirty place counts as, whatever its size
  const MUCH = { small: 0.6, medium: 1, large: 1.5 }, PACE = { small: 1.05, medium: 1, large: 0.84 };      // how much dirt there is, and how fast the robot is with it
  // The recorded sound of every effect (scripts/game_sounds.py), and the signal the band of the place plays for it (static/js/music.js). While the music is off, the plain sound is heard instead.
  const SOUND = { helper: "pop-1", turbo: "pop-3", crew: "pop-2", bubbles: "pop-2", pulse: "pop-1", popcorn: "pop-2", spill: "home-cup", sock: "jam", dark: "home-tock-1", pillows: "home-sofa", party: "pop-3", tornado: "storm" };
  const TUNED = { helper: "helper", turbo: "turbo", crew: "crew", bubbles: "bubbles", pulse: "pulse", dark: "dark", party: "party", tornado: "tornado" };
  const DIRT = { corn: [0.86, 0.72, 0.42], crumb: [0.45, 0.25, 0.09], chip: [0.80, 0.50, 0.12], sweet: [0.75, 0.18, 0.12], fluff: [0.40, 0.38, 0.36], hair: [0.34, 0.27, 0.21], feather: [0.86, 0.85, 0.82], confetti: [0.85, 0.30, 0.55], leaf: [0.60, 0.13, 0.03], skin: [0.60, 0.31, 0.10], bean: [0.15, 0.066, 0.028], loop: [0.82, 0.42, 0.16], brick: [0.10, 0.26, 0.62], paper: [0.80, 0.79, 0.76], straw: [0.66, 0.48, 0.18], crayon: [0.62, 0.16, 0.44], stone: [0.42, 0.40, 0.37], grit: [0.46, 0.42, 0.36], shard: [0.62, 0.42, 0.28], twig: [0.26, 0.16, 0.08], nut: [0.34, 0.16, 0.05], screw: [0.52, 0.54, 0.57], coin: [0.85, 0.62, 0.16], star: [0.92, 0.74, 0.24], gum: [0.80, 0.16, 0.26], wrap: [0.75, 0.24, 0.55], mallow: [0.94, 0.80, 0.84], ribbon: [0.75, 0.10, 0.16], slip: [0.88, 0.80, 0.62], flask: [0.40, 0.62, 0.70], gem: [0.30, 0.55, 0.85], marble: [0.20, 0.45, 0.70], puff: [0.86, 0.88, 0.92], flake: [0.88, 0.94, 1.0], dust: [0.45, 0.41, 0.36] };      // how it looks in the clear bin
  const NOISE = { corn: ["home-corn", 0.55], crumb: ["home-crumb", 0.30], chip: ["home-crunch", 0.55], sweet: ["home-brick", 0.45], feather: ["home-petal", 0.16], confetti: ["home-crumb", 0.22], leaf: ["home-crunch", 0.30], skin: ["home-crunch", 0.26], bean: ["home-crumb", 0.42], loop: ["home-corn", 0.45], brick: ["home-brick", 0.60], paper: ["home-paper", 0.45], straw: ["home-crumb", 0.26], crayon: ["home-brick", 0.40], stone: ["home-brick", 0.42], grit: ["home-crumb", 0.34], shard: ["home-cup", 0.24], twig: ["home-crunch", 0.34], nut: ["home-tock", 0.34], screw: ["home-can", 0.24], coin: ["home-coin", 0.34], star: ["home-crumb", 0.36], gum: ["home-corn", 0.40], wrap: ["home-paper", 0.30], mallow: ["home-corn", 0.32], ribbon: ["home-petal", 0.24], slip: ["home-paper", 0.22], flask: ["home-ball", 0.40], gem: ["home-coin", 0.26], marble: ["home-tock", 0.30], puff: ["home-petal", 0.20], flake: ["home-crumb", 0.24] };
  // The pieces of home_bits.js bring their own. They are looked up when they are needed: a level that is sold brings pieces of its own, and its files come after this one
  const dirtOf = function (kind) { return (HOME.BITS && HOME.BITS[kind] || {}).dirt || DIRT[kind] || DIRT.dust; }, noiseOf = function (kind) { return (HOME.BITS && HOME.BITS[kind] || {}).noise || NOISE[kind]; };
  const POUR = HOME.POUR = { beer: { air: [0.86, 0.56, 0.12], bin: [0.66, 0.40, 0.06], map: [228, 168, 60] }, elixir: { air: [0.90, 0.05, 0.10], bin: [0.62, 0.02, 0.05], map: [220, 34, 48] }, gravy: { air: [0.36, 0.17, 0.05], bin: [0.20, 0.085, 0.020], map: [120, 66, 26] }, honey: { air: [0.90, 0.46, 0.04], bin: [0.74, 0.32, 0.02], map: [236, 160, 40] }, rum: { air: [0.52, 0.17, 0.028], bin: [0.34, 0.095, 0.014], map: [190, 96, 36] }, varnish: { air: [0.66, 0.29, 0.05], bin: [0.46, 0.18, 0.025], map: [206, 124, 44] }, sauce: { air: [0.74, 0.11, 0.035], bin: [0.56, 0.065, 0.02], map: [224, 70, 40] }, whisky: { air: [0.72, 0.32, 0.05], bin: [0.52, 0.21, 0.03], map: [216, 130, 44] }, paint: { air: [0.08, 0.60, 0.62], bin: [0.05, 0.42, 0.44], map: [40, 180, 184] }, cola: { air: [0.22, 0.08, 0.03], bin: [0.12, 0.045, 0.02], map: [150, 74, 34] }, tea: { air: [0.36, 0.42, 0.10], bin: [0.17, 0.20, 0.05], map: [150, 170, 70] }, milk: { air: [0.92, 0.91, 0.88], bin: [0.86, 0.85, 0.80], map: [255, 255, 255] }, coffee: { air: [0.16, 0.07, 0.03], bin: [0.09, 0.036, 0.014], map: [120, 66, 34] }, juice: { air: [0.95, 0.42, 0.05], bin: [0.85, 0.34, 0.04], map: [255, 160, 50] }, cocoa: { air: [0.30, 0.13, 0.05], bin: [0.20, 0.085, 0.035], map: [130, 74, 40] }, choco: { air: [0.22, 0.09, 0.035], bin: [0.15, 0.058, 0.022], map: [112, 60, 30] }, wine: { air: [0.40, 0.03, 0.09], bin: [0.26, 0.02, 0.06], map: [150, 30, 60] }, oil: { air: [0.05, 0.05, 0.07], bin: [0.03, 0.03, 0.04], map: [70, 70, 96] }, potion: { air: [0.45, 0.16, 0.95], bin: [0.32, 0.10, 0.72], map: [160, 90, 255] }, syrup: { air: [0.95, 0.25, 0.50], bin: [0.80, 0.16, 0.38], map: [250, 100, 150] }, mud: { air: [0.26, 0.17, 0.09], bin: [0.17, 0.11, 0.055], map: [120, 84, 50] }, lube: { air: [0.10, 0.62, 0.75], bin: [0.06, 0.46, 0.58], map: [50, 190, 215] } };      // what is spilled in a place (place.wet): its colour in the air, in the bin and on the map
  const TROUBLE = ["popcorn", "spill", "sock", "dark", "pillows", "party"];
  const wrap = function (angle) { return Math.atan2(Math.sin(angle), Math.cos(angle)); };
  const hue = function (text) { let sum = 0; for (let i = 0; i < text.length; i++) sum = (sum * 31 + text.charCodeAt(i)) % 360; return sum; };

  function* start(THREE, o) {
    const P3 = window.P3, SFX = window.SFX, TN = window.TN, T = o.T, C = o.cannon;
    let state = o.state;
    yield [0.22, "house"]; HOME.thrift(THREE);
    const kit = P3.boot(THREE, o.canvas, state.quality), scene = kit.scene, camera = kit.camera;
    kit.renderer.shadowMap.autoUpdate = false; camera.near = 0.12; kit.dots = kit.fine ? 2.07e6 : 1.1e6;      // a blade of grass costs more than a wall: it is drawn as sharp as a stream shows it, no sharper
    if (kit.fine) { kit.glow(0.17, 1.4); kit.picture.target.samples = 2; }
    kit.reflecting = function (on) { if (thrifty) thrifty.step(camera, on ? 2.2 : 1); };
    kit.fit();
    const library = yield HOME.library(THREE);
    yield [0.28, "house"];
    const sky = HOME.sky(THREE, kit, { photo: library.hdr, turn: 2.92 }), sun = sky.light, feel = HOME.feel(o.pad), sound = HOME.sound(feel), robot = HOME.robot(THREE, { mode: "vacuum" });
    let sock = HOME.sock(THREE), gifts = HOME.GIFTS, garage = false, corner = 0, music = null;      // sock: what gets into the brushes here; gifts: what a gift brings in this place
    const dressed = function () { robot.wear(state.skin, state.paint, state.light); };
    sun.shadow.autoUpdate = false; robot.group.add(sock.group); scene.add(robot.group); dressed();
    const exposure = kit.renderer.toneMappingExposure;            // how bright a picture is before a place has its say
    let site = null, thrifty = null, still = null, place = null, rider = null, lanes = null, floor = null, litter = null, nav = null;
    const sparks = P3.Sparks(THREE, scene, 700), bubbles = HOME.bubbles(THREE, kit.fine ? 420 : 160), whirl = HOME.whirl(THREE), disco = HOME.disco(THREE, 11), murk = HOME.murk(THREE, kit, sky), intake = { x: 0, y: 0.25, z: 0 }, gorge = { x: 0, y: 0.05, z: 0 };
    const grains = P3.Grains(THREE, scene, 900, function (grain) { if (grain.load) floor.drop(grain.x, grain.z, grain.load, grain.kind, 0.26); }, 0.10);      // drops and specks in the air: what carries something leaves it where it lands
    const signs = new THREE.Group();                              // names in the air: whose helper, whose doing. They do not mirror in the floor, and close to the camera they are smaller
    scene.add(murk.group, bubbles.group, whirl.group, disco.light, disco.light.target, signs);
    const hang = function (who, colour) { const tag = P3.tag(THREE, who, colour, 0.8); tag.userData.full = tag.scale.clone(); signs.add(tag); return tag; }, down = function (tag) { signs.remove(tag); tag.away(); };
    const read = function () { signs.children.forEach(function (tag) { tag.scale.copy(tag.userData.full).multiplyScalar(Math.min(1, 0.1 + camera.position.distanceTo(tag.position) / 11)); }); };

    // ── What counts ───────────────────────────────────────────────────────
    let full = 1, unit = 1;
    const credits = {}, dirt = function () { return floor.sum + litter.much + grains.load; }, share = function () { return Math.max(0, Math.min(1, 1 - dirt() / full)); };
    const credit = function (who, cleaned, dirtied) { if (!who) return; const row = credits[who.username] || (credits[who.username] = [0, 0]); row[0] += cleaned * unit; row[1] += dirtied * unit; };
    /** Something cleans a round patch: the floor, what lies on it, and what the place itself does with it (a lawn is cut, a rug is brushed). */
    function clean(x, z, heading, r, budget, who, mover, thrown) {
      const took = floor.clean(x, z, r, budget), dust = floor.took[0], wet = floor.took[1];
      credit(who, took, 0);
      if (took > 0 || r > 1) place.swept(x, z, heading, r, took, mover, thrown);
      return { took: took, dust: dust, wet: wet };
    }
    /** Asked once a second: has it been lying for a while where the robot never gets? What a party threw behind a shelf would keep the round open for ever. Near the robot
        it lies much longer: there somebody sees it, and by hand one gets a little further into a corner than the game reckons. */
    function strayed(one) {
      const at = place.reach, x = one.x, z = one.z, k = 0.4; if (one.awake || at(x, z) || at(x + k, z) || at(x - k, z) || at(x, z + k) || at(x, z - k)) { one.astray = 0; return false; }
      one.astray = (one.astray || 0) + 1; if (one.astray <= (Math.hypot(x - rider.x, z - rider.z) < 6 ? 20 : 3)) return false; one.astray = 0; return true;      // (what is kicked while it shrinks away has all of its time again)
    }
    function throwIn(kind, x, z, options) { const one = litter.add(kind, x, z, options); if (one) credit(options.who, 0, litter.KINDS[kind].much); return one; }

    // ── The bin: it fills in layers, and when it is full, what is in it comes out as a neat block ──
    const blocks = [], extras = [];                               // extras: what gifts have thrown in: cans, cushions
    let gulp = 0;
    function press() {
      feel.press(); const ground = place.layer ? place.layer.ground : place.ground;
      const layers = robot.empty(), back = rider.heading + Math.PI, made = place.block ? place.block() : { item: HOME.puck(THREE, layers), shape: new C.Cylinder(0.54, 0.54, 0.52, 20), soft: { r: 0.52, share: 0.06 }, sound: "home-brick" };
      made.item.position.set(rider.x + Math.sin(back) * 1.55, 0.75, rider.z + Math.cos(back) * 1.55); made.item.rotation.y = rider.heading;
      if (P3.gap(place.world, made.item.position.x, made.item.position.z) < 0.55) made.item.position.set(rider.x, 1.5, rider.z); made.item.position.y += ground(made.item.position.x, made.item.position.z);      // no room behind it: over the top
      site.add(made.item); made.body = place.clack(place.bodies.loosen(made.item, made.shape, 0.8, 0.5, made.turn, made.soft), made.sound, 0.4);
      made.body.velocity.set(Math.sin(back) * 1.4, 1.8, Math.cos(back) * 1.4); made.item.scale.setScalar(0.2); blocks.push(made);
      if (blocks.length > 26) { const old = blocks.shift(); place.bodies.remove(old.body); site.root.remove(old.item); if (old.item.userData.away) old.item.userData.away(); }
      sound.hit(place.block ? "home-bale" : "pop-1", { x: made.item.position.x, z: made.item.position.z, gain: 0.6 });
      for (let n = 0; n < 12; n++) { const a = Math.random() * TAU; sparks.one(made.item.position.x, 0.5, made.item.position.z, Math.cos(a) * 1.6, 1.4 + Math.random(), Math.sin(a) * 1.6, [1, 0.8, 0.5], 0.7, 3); }
    }
    function bin(colour, much) { robot.fill(colour, much); if (robot.held >= 0.995) press(); }
    function taken(one, by) {                                     // a piece of litter is gone for good
      if (!place) return;
      const own = !by || one.flight; credit(by, litter.KINDS[one.kind].much, 0);
      if (own) { gulp = 1; bin((HOME.BITS[one.kind] || {}).pictured ? dirtOf(one.kind) : one.tone || dirtOf(one.kind), one.kind === "crumb" ? 0.0006 : 0.004); }
      const noise = noiseOf(one.kind), felt = feel.bit(one.kind, one, own); if (noise) sound.hit(noise[0], { x: one.x, z: one.z, gain: noise[1] * (own ? 1 : 0.6), force: 0.6 + Math.random() * 0.4, felt: felt });
    }

    // ── Helpers ───────────────────────────────────────────────────────────
    const helpers = [], waves = [], coins = [], queue = [], growing = [], tagged = [];
    const colourOf = function (who) { return new THREE.Color().setHSL(hue(who ? who.username : "tiknova") / 360, 0.85, 0.58); };
    const spare = function (x, z, reach, least) { for (let n = 0; n < 40; n++) { const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * reach, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (Math.abs(px) < place.width / 2 - least && Math.abs(pz) < place.depth / 2 - least && P3.gap(place.world, px, pz) > least && Math.hypot(px - rider.x, pz - rider.z) > 1.7 && place.nav.path && place.reach(px, pz)) return { x: px, z: pz }; } return null; };      // a free spot near a place
    function helper(who, seconds, leader, side) {
      const at = leader ? { x: leader.x, z: leader.z } : spare(place.door[0], place.door[1], 4, 0.75) || { x: rider.x, z: rider.z }, colour = colourOf(who), mini = HOME.mini(THREE, colour), hat = gifts.crew && HOME.CREW[gifts.crew] ? HOME.CREW[gifts.crew](THREE, mini, colour) : null; if (hat) mini.body.add(hat);
      const item = { mini: mini, hat: hat, group: mini.group, who: who, until: performance.now() + seconds * 1000, x: at.x, z: at.z, heading: Math.atan2(-at.x, -at.z), vx: 0, vz: 0, speed: 0, path: null, next: 0, leader: leader || null, side: side || 0, crew: side !== undefined, reach: 0, born: performance.now(), push: place.bodies.pusher(0.6), soft: { x: at.x, z: at.z, r: 0.58, vx: 0, vz: 0, share: 0.08 }, tag: null };
      if (who && who.nickname && !leader) item.tag = hang(who, "#" + colour.getHexString());
      place.world.soft.push(item.soft); scene.add(mini.group); helpers.push(item);
      for (let n = 0; n < 14; n++) { const a = Math.random() * TAU; sparks.one(at.x, 0.3, at.z, Math.cos(a) * 2, 1.5, Math.sin(a) * 2, [colour.r, colour.g, colour.b], 0.6, 2); }
      return item;
    }
    function leave(item) {
      helpers.splice(helpers.indexOf(item), 1); scene.remove(item.group); if (item.tag) down(item.tag); item.mini.light.dispose(); if (item.hat) item.hat.traverse(function (m) { if (m.geometry) m.geometry.dispose(); }); item.push.away();
      const at = place.world.soft.indexOf(item.soft); if (at >= 0) place.world.soft.splice(at, 1);
      const c = item.mini.light.emissive; sparks.burst(item.x, 0.4, item.z, 14, [c.r, c.g, c.b], 2.6, 0.6, 2);
    }
    function errand(item, dt, now) {                              // where a helper goes: from one dirty square to the next, round the furniture
      let tx, tz, top = item.crew ? 4.4 : 2.5;
      if (item.leader) {                                          // beside its leader; where it is narrow, behind it
        const lead = item.leader; if (helpers.indexOf(lead) < 0) { item.leader = null; item.until = Math.min(item.until, now); return; }
        const s = Math.sin(lead.heading), c = Math.cos(lead.heading); let off = 1.18;
        while (off > 0.05 && P3.gap(place.world, lead.x + c * item.side * off - s * (0.55 + (1.18 - off) * 1.3), lead.z - s * item.side * off - c * (0.55 + (1.18 - off) * 1.3)) < 0.62) off -= 0.12;
        const behind = 0.55 + (1.18 - Math.max(0, off)) * 1.3; tx = lead.x + c * item.side * off - s * behind + s * 0.5; tz = lead.z - s * item.side * off - c * behind + c * 0.5; top = 6;
      } else {
        if (!item.path || !item.path.length || now > item.next) {
          const kept = []; helpers.forEach(function (other) { if (other !== item && other.goal !== undefined && !other.leader) { kept.push([other.goal, nav.worth[other.goal]]); nav.worth[other.goal] = 0; } });      // not where another one is on its way to
          item.path = nav.path(item.x, item.z, [item.crew ? 20 : 8, 1, 0.02]); kept.forEach(function (pair) { nav.worth[pair[0]] = pair[1]; }); item.next = now + 5000;
          if (item.path) { const goal = item.path[item.path.length - 1]; item.goal = nav.index(goal.x, goal.z); } else { item.goal = undefined; item.next = now + 700; }
        }
        if (!item.path || !item.path.length) { item.speed *= Math.exp(-dt * 5); return; }
        while (item.path.length > 1 && Math.hypot(item.path[0].x - item.x, item.path[0].z - item.z) < 0.55) item.path.shift();
        tx = item.path[0].x; tz = item.path[0].z;
        if (item.path.length === 1 && Math.hypot(tx - item.x, tz - item.z) < 0.4) { nav.worth[item.goal] = 0; item.path = null; return; }
      }
      const off = wrap(Math.atan2(tx - item.x, tz - item.z) - item.heading), far = Math.hypot(tx - item.x, tz - item.z);
      item.heading += Math.max(-7 * dt, Math.min(7 * dt, off)); item.speed += (top * Math.max(0, Math.cos(off)) * Math.min(1, 0.25 + far) - item.speed) * Math.min(1, dt * 6);
    }
    function helped(dt, now) {
      const world = place.world;
      helpers.slice().forEach(function (item) {
        if (now >= item.until) { leave(item); return; }
        const x0 = item.x, z0 = item.z; errand(item, dt, now); if (helpers.indexOf(item) < 0) return;
        item.x += Math.sin(item.heading) * item.speed * dt; item.z += Math.cos(item.heading) * item.speed * dt;
        const aside = function (x, z, room, soft) { const dx = item.x - x, dz = item.z - z, gap = Math.hypot(dx, dz) || 0.01; if (gap < room) { const by = (room - gap) * (soft || 1); item.x += dx / gap * by; item.z += dz / gap * by; } };
        aside(rider.x, rider.z, 1.58); helpers.forEach(function (other) { if (other !== item) aside(other.x, other.z, 1.14, 0.5); });
        for (let n = 0; n < 2; n++) { const gap = P3.gap(world, item.x, item.z); if (gap < 0.6) { const h = 0.05, gx = P3.gap(world, item.x + h, item.z) - gap, gz = P3.gap(world, item.x, item.z + h) - gap, long = Math.hypot(gx, gz) || 1; item.x += gx / long * (0.6 - gap); item.z += gz / long * (0.6 - gap); } }
        item.vx = (item.x - x0) / dt; item.vz = (item.z - z0) / dt; Object.assign(item.soft, { x: item.x, z: item.z, vx: item.vx, vz: item.vz }); item.push.to(item.x, item.z, dt);
        const steps = Math.max(1, Math.ceil(Math.hypot(item.x - x0, item.z - z0) / 0.3)); for (let n = 1; n <= steps; n++) clean(x0 + (item.x - x0) * n / steps, z0 + (item.z - z0) * n / steps, item.heading, 0.66, 9000 * dt / steps, item.who, item, 0.5);
        litter.draw(item.x + Math.sin(item.heading) * 0.2, item.z + Math.cos(item.heading) * 0.2, 0.72, item, item.who || {});
        const grow = Math.min(1, (now - item.born) / 260, (item.until - now) / 260) * 1.12; item.group.scale.setScalar(Math.max(0.01, grow)); const over = place.ground(item.x, item.z) * (place.firm ? 1 : 0.8) + (place.hover || 0) * 0.8; item.group.position.set(item.x, over, item.z); item.group.rotation.y = item.heading; item.mini.step(dt, item.speed); if (item.hat && item.hat.userData.step) item.hat.userData.step(dt, item.speed); if (item.tag) item.tag.position.set(item.x, over + (item.hat ? 1.7 : 1.35), item.z);
      });
    }

    // ── What a gift sets off ──────────────────────────────────────────────
    const plain = [0xd98a5c, 0x9aa57e, 0xf0e4cf, 0x6f8fb0].map(function (colour) { return new THREE.MeshStandardMaterial({ color: colour, roughness: 0.95 }); });
    function sign(who, x, z, high) {                              // whose doing it is, over the spot where it happens
      if (!who || !who.nickname) return;
      let item = tagged.find(function (one) { return one.who.username === who.username; });
      if (!item) { if (tagged.length >= 5) down(tagged.shift().tag); item = { who: who, tag: hang(who, "#fb923c") }; tagged.push(item); }
      Object.assign(item, { x: x, z: z, y: high || 1.7, born: performance.now() });
    }
    const under = function (x, z) { return site.low.some(function (b) { return b.y0 >= 1 && Math.abs((x - b.x) * b.cos - (z - b.z) * b.sin) < b.hx + 0.5 && Math.abs((x - b.x) * b.sin + (z - b.z) * b.cos) < b.hz + 0.5; }); };      // a table: what falls from above would lie on it
    const near = function () {                                    // a spot the camera sees: some way ahead of the robot, with nothing above it
      for (let n = 0; n < 24; n++) { const a = rider.heading + (Math.random() - 0.5) * (1.4 + n * 0.12), d = 4 + Math.random() * 5, x = rider.x + Math.sin(a) * d, z = rider.z + Math.cos(a) * d; if (Math.abs(x) < place.width / 2 - 1.6 && Math.abs(z) < place.depth / 2 - 1.6 && P3.gap(place.world, x, z) > 0.9 && !under(x, z)) return { x: x, z: z }; }
      return spare(0, 0, Math.min(place.width, place.depth) / 2, 1) || { x: rider.x, z: rider.z };
    };
    function throwThing(item, shape, mass, damp, noise, gain, seconds, soft, turn_) { site.add(item); const body = place.bodies.loosen(item, shape, mass, damp, turn_, soft); if (noise) place.clack(body, noise, gain); const one = { item: item, body: body, until: performance.now() + seconds * 1000 }; extras.push(one); while (extras.length > 24) lose(extras[0]); return one; }
    /** Something that will be thrown: what is painted for it goes with it. */
    const fresh = function (make) { const list = HOME.paint.kept = []; try { const made = make(THREE); made.item.userData.painted = list; return made; } finally { HOME.paint.kept = null; } };
    function lose(one) { extras.splice(extras.indexOf(one), 1); place.bodies.remove(one.body); site.root.remove(one.item); one.item.traverse(function (part) { if (part.geometry) part.geometry.dispose(); }); (one.item.userData.painted || []).forEach(function (picture) { picture.dispose(); }); }      // what is still used somewhere else comes back by itself with the next picture
    const DO = {
      corn: function (job) { for (let n = 0; n < 7; n++) { const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * 2.2; throwIn(gifts.rain[n % gifts.rain.length], job.x + Math.cos(a) * d, job.z + Math.sin(a) * d, { y: Math.min(place.high, 10) + Math.random() * 2, vx: Math.cos(a) * 0.8, vz: Math.sin(a) * 0.8, vy: -3 - Math.random() * 3, who: job.who }); } if (job.first) sign(job.who, job.x, job.z); sound.hit(gifts.rainNoise, { x: job.x, z: job.z, gain: 0.5 }); },
      can: function (job) { const drink = fresh(HOME.DRINKS[gifts.drink]), can = drink.item; can.position.set(job.x, Math.min(place.high, 9), job.z); can.rotation.set(1.2, 0, 0.7); const one = throwThing(can, new C.Cylinder(drink.r, drink.r, drink.h, 14), 0.12, 0.25, drink.noise, 0.6, 60); one.body.velocity.set(0, -9, 0); one.body.angularVelocity.set(6, 1, 9); },
      splash: function (job) {
        const pour = POUR[place.wet], colour = pour ? pour.air : [0.55, 0.75, 0.95]; sign(job.who, job.x, job.z); sound.hit("home-splash", { x: job.x, z: job.z, gain: 0.8 });
        for (let n = 0; n < 60; n++) { const a = Math.random() * TAU, out = 0.8 + Math.random() * 3.6; grains.one({ x: job.x, y: 0.25, z: job.z, vx: Math.cos(a) * out, vy: 2 + Math.random() * 4, vz: Math.sin(a) * out, colour: colour, fall: 1.7, drag: 0.3, bounces: 0, load: pour ? 3 : 0, kind: 1 }); }
        if (pour) { credit(job.who, 0, 180); for (let n = 0; n < 5; n++) { const a = Math.random() * TAU, d = n ? 0.7 + Math.random() * 0.9 : 0; credit(job.who, 0, floor.add(job.x + Math.cos(a) * d, job.z + Math.sin(a) * d, n ? 0.6 + Math.random() * 0.5 : 1.35, n ? 1.1 : 1.6, 1, true)); } }
        else growing.push({ x: job.x, z: job.z, r: 3.4, age: 0, seconds: 1.6, who: job.who, done: 0 });
      },
      cushion: function (job) {
        const looks = place.cushions || plain, size = 1.7 + Math.random() * 0.7, made = gifts.toss === "cushion" ? { item: HOME.cushion(THREE, size, looks[Math.floor(Math.random() * looks.length)]), half: [size * 0.42, 0.3, size * 0.42], mass: 0.35, noise: "home-sofa", soft: size * 0.4 } : fresh(HOME.TOSS[gifts.toss]), item = made.item, a = made.floats ? rider.heading + (Math.random() - 0.5) * 2.2 : Math.random() * TAU, far = made.floats ? 2.4 + Math.random() * 5 : 7 + Math.random() * 3; let x = 0, z = 0; for (let n = 0; n < 12; n++) { const b = a + n * 2.4; x = Math.max(-place.width / 2 + 1.5, Math.min(place.width / 2 - 1.5, rider.x + Math.cos(b) * far)); z = Math.max(-place.depth / 2 + 1.5, Math.min(place.depth / 2 - 1.5, rider.z + Math.sin(b) * far)); if (P3.gap(place.world, x, z) > 1.1) break; }      // not out of the middle of a cupboard
        item.position.set(x, (made.floats ? 4 : 6) + Math.random() * 2.5, z); if (!made.floats) item.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        const one = throwThing(item, made.wheel ? new C.Cylinder(made.r, made.r, made.wheel, 18) : made.r ? new C.Sphere(made.r) : new C.Box(new C.Vec3(made.half[0], made.half[1], made.half[2])), made.mass, made.air || (made.r ? 0.22 : 0.35), made.noise, 0.5, made.breaks ? 1.6 + Math.random() : 9 + Math.random() * 4, { r: made.soft || made.r || Math.max(made.half[0], made.half[2]), share: 0.05 }, made.wheel ? new C.Quaternion().setFromAxisAngle(new C.Vec3(0, 0, 1), Math.PI / 2) : undefined), fly = 0.75 + Math.random() * 0.25; let left = 2;
        if (made.floats) { one.body.velocity.set((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6); one.body.angularVelocity.set(0, Math.random() - 0.5, 0); one.body.addEventListener("collide", function (e) { if (!left || !place || e.body.type !== C.Body.KINEMATIC) return; left = 0; const p = one.body.position; one.until = 0; SFX.sample("pop-2", { gain: 0.6, rate: 0.8 + Math.random() * 0.5 }); queue.push({ kind: "feathers", who: job.who, at: 0, x: p.x, y: Math.max(0.6, p.y), z: p.z }); }); return; }      // it bursts when the robot touches it
        one.body.velocity.set((rider.x + (Math.random() - 0.5) * 4 - x) / fly, 2.5 + Math.random() * 2, (rider.z + (Math.random() - 0.5) * 4 - z) / fly); one.body.angularVelocity.set(Math.random() * 9, Math.random() * 6, Math.random() * 9);
        one.body.addEventListener("collide", function (e) { if (!left || !place || Math.abs(e.contact.getImpactVelocityAlongNormal()) < 2) return; left -= 1; const p = one.body.position; queue.push({ kind: "feathers", who: job.who, at: 0, x: p.x, y: Math.max(0.6, p.y), z: p.z }); });      // it bursts a little: feathers
      },
      feathers: function (job) { for (let n = 0; n < gifts.burst[1]; n++) { const a = Math.random() * TAU, out = 1 + Math.random() * 3.4; throwIn(gifts.burst[0], job.x + Math.cos(a) * 0.3, job.z + Math.sin(a) * 0.3, { y: job.y, vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: 1.5 + Math.random() * 4, who: job.who }); } },
      confetti: function (job) { for (let n = 0; n < 22; n++) { const at = { x: (Math.random() - 0.5) * (place.width - 3), z: (Math.random() - 0.5) * (place.depth - 3) }; throwIn(gifts.confetti, at.x, at.z, { y: Math.min(place.high, 9) - Math.random() * 3, vx: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3, vy: 0, who: job.who }); } for (let n = 0; n < 3; n++) { const at = near(); throwIn(gifts.drops[Math.floor(Math.random() * gifts.drops.length)], at.x, at.z, { y: 6, vy: -2, who: job.who }); } },
    };
    /** A signal of the band in the key of the place, or a plain sound while the music is off. */
    const chime = function (signal, plain) { if (!music || !music.sting(signal)) SFX.sample(plain, { gain: 0.6 }); };
    function event(data) {
      const who = data.who, times = data.times || 1, now = performance.now(), what = data.effect;
      if (what === "charge") { if (data.ready && !ready && playing && !garage) feel.ready(); meter = data.meter; ready = data.ready; return; }
      if (what === "tap") { tapGoal = data.power || 0; tappedAt = now; if (playing) (data.taps || []).forEach(function (tap) { cheer(tap.who, tap.count, now); }); return; }
      if (what === "heat") { heat = data.heat; return; }
      if (!playing) return;
      if (garage) { carried.push(data); return; }                 // the streamer is still choosing: it happens at the start
      if (finishing) { carried.push(data); return; }              // the last second of a round: what comes now happens in the next place
      if (what === "name") { if (who && coins.length < 12) { lost(who); chime("badge", "pop-1"); } return; }
      const trouble = TROUBLE.indexOf(what) >= 0; feel.event(what, times);
      o.line(T.told(state.deck, what).replace("{0}", who ? who.nickname : T.streamer), trouble ? "#fda4af" : what === "pulse" ? "#a5f3fc" : "#fde68a");
      if (!TUNED[what] || !music || !music.sting(TUNED[what]) || what === "tornado") SFX.sample(SOUND[what], data.support === "tap" ? { gain: 0.5 } : undefined);
      if (what === "helper") { for (let n = 0; n < times; n++) if (!["tap", "gift"].includes(data.support) || helpers.length < 10) helper(who, data.support === "tap" ? 10 : data.support ? 15 : 30); }
      else if (what === "turbo") turbo = Math.max(now, turbo) + 20000 * times;
      else if (what === "crew") for (let n = 0; n < times; n++) { const lead = helper(who, 18, null, 0); helper(who, 18, lead, -1); helper(who, 18, lead, 1); }
      else if (what === "bubbles" || what === "pulse") waves.push({ x: rider.x, z: rider.z, reach: what === "bubbles" ? 0.28 * Math.sqrt(place.width * place.depth * times) : 4.2, age: 0, seconds: what === "bubbles" ? 1.9 : 0.7, who: who, done: 0, foam: what === "bubbles" });
      else if (what === "popcorn") for (let run = 0; run < times; run++) { const at = near(); for (let n = 0; n < 7; n++) queue.push({ kind: "corn", who: who, at: now + run * 400 + n * 170, x: at.x, z: at.z, first: !n }); }
      else if (what === "spill") for (let n = 0; n < times; n++) { const at = near(); queue.push({ kind: "can", who: who, at: now + n * 500, x: at.x, z: at.z }, { kind: "splash", who: who, at: now + n * 500 + 620, x: at.x, z: at.z }); }
      else if (what === "sock") { jam = Math.min(20, jam + 10 * times); cranked = now + 1000; o.hud({ jam: jam }); }
      else if (what === "dark") { dark = Math.max(now, dark) + 14000 * times; gloomy = who; }
      else if (what === "pillows") for (let n = 0; n < 7 * times; n++) queue.push({ kind: "cushion", who: who, at: now + n * 230 });
      else if (what === "party") { if (gifts.feast) { blow = Math.max(now, blow) + 7000; if (gifts.feast.quake) { quake = now + 4600; sound.hit("home-thunder", { gain: 1 }); } } else { party = Math.max(now, party) + 12000; if (gifts.quake) { quake = now + 4600; sound.hit("home-thunder", { gain: 1 }); } } flood = { who: who, x: rider.x, z: rider.z, from: now + 600, reach: 0 }; sign(who, rider.x, rider.z, 2.6); for (let n = 0; n < 11; n++) queue.push({ kind: "confetti", who: who, at: now + 200 + n * 380 }); }
      else if (what === "tornado") { twist = Math.max(now, twist) + 12000; twister = who; shake = now + 500; }
    }

    // ── Lost coins: the first message of a viewer hides one with their picture under the dirt ──
    function lost(who) {
      for (let tries = 0; tries < 60; tries++) {
        const x = (Math.random() - 0.5) * (place.width - 3), z = (Math.random() - 0.5) * (place.depth - 3);
        if (floor.at(x, z) < 0.3 || Math.hypot(x - rider.x, z - rider.z) < 4 || P3.gap(place.world, x, z) < 0.9) continue;
        const made = HOME.coin(THREE, who), name = P3.label(THREE, who.nickname, "#fde68a"), y = place.ground(x, z) + 0.07; made.group.position.set(x, y, z); made.coin.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * TAU, (Math.random() - 0.5) * 0.25); name.position.set(x, y + 1.05, z); scene.add(made.group, name);
        coins.push({ made: made, name: name, who: who, x: x, z: z, y: y, found: 0 }); return;
      }
    }
    const forget = function (coin) { scene.remove(coin.made.group, coin.name); coin.made.away(); coin.name.material.map.dispose(); coin.name.material.dispose(); };
    function treasure(now, dt) {
      coins.slice().forEach(function (coin) {
        if (!coin.found && Math.hypot(coin.x - rider.x, coin.z - rider.z) < 1.15) { coin.found = now; o.line(T.found.replace("{0}", coin.who.nickname), "#fde68a"); SFX.sample("home-coin-1", { gain: 0.85 }); feel.found(); sparks.burst(coin.x, 0.4, coin.z, 34, [1, 0.8, 0.3], 4, 0.9, 3); }
        if (!coin.found) { coin.name.position.y = coin.y + 1.0 + 0.07 * Math.sin(now / 400 + coin.x); return; }
        const t = (now - coin.found) / 2600; if (t > 0.86 && !coin.fell) { coin.fell = true; SFX.sample("home-coin-3", { gain: 0.45, rate: 0.9 }); }
        if (t >= 1) { forget(coin); coins.splice(coins.indexOf(coin), 1); return; }      // it jumps up, turns in the light and drops into the bin
        const high = 0.6 + 2.1 * Math.sin(Math.min(1, t * 1.15) * Math.PI); coin.made.group.position.set(rider.x, high, rider.z); coin.made.coin.rotation.set(Math.PI / 2, 0, now / 170); coin.made.group.scale.setScalar(1.35 * Math.min(1, (1 - t) * 6)); coin.name.position.set(rider.x, high + 0.95, rider.z); coin.name.material.opacity = Math.min(1, (1 - t) * 3);
        if (Math.random() < dt * 30) sparks.one(rider.x + (Math.random() - 0.5), high + (Math.random() - 0.5), rider.z + (Math.random() - 0.5), 0, 0.4, 0, [1, 0.85, 0.4], 0.5, 1);
      });
    }

    // ── The round ─────────────────────────────────────────────────────────
    const input = P3.input(o.pad), view = P3.view(o.canvas, o.pad), cheers = [], named = new Map(), carried = [], told = { cut: 0, party: 0, wild: 0, storm: 0, share: 0, rider: null, up: 0, moves: 0, work: 0, fast: 0 };
    let waiting = true, playing = false, elapsed = 0, meter = state.meter, ready = state.ready, turbo = 0, jam = 0, dark = 0, party = 0, twist = 0, twister = null, flood = null, mode = 0, before = 0, last = performance.now(), paced = last, pacedAt = null, shown = -1, written = "", hour = 12, onward = 0, cast = 0;
    const swing = P3.Swing();      // how the camera comes round behind the robot
    let guard = null, lane = null, turned = 0, seated = 0, hub = [0, 0, 0];      // guard: it flies through nothing; lane: its way down to the robot when a round begins; turned: which way round it turns meanwhile
    let surveyed = 0, tidied = 0, mapped = 0, reports = 0, cranked = 0, knocked = 0, finishing = false, finale = 0, shake = 0, tapGoal = 0, tapPower = 0, tappedAt = 0, heat = state.heat || 0, wild = 0, wider = 0, handled = -1e9, work = 0, uneven = 0, wet = 0, up = 0, tilt = 0, lean = 0, steps = 0, lit = 0, probed = 0, storm = 0, happy = 0, orbit = 0, arrive = 0, blow = 0, quake = 0, veil = 0, gloomy = null, humming = "", gust = 0, struck = 0, settled = 0, jolted = 0;
    const seat = { at: new THREE.Vector3(), way: new THREE.Vector3() };
    function cheer(who, count, now) {                             // a viewer who taps: their name rises from the robot
      const colour = new THREE.Color().setHSL(hue(who.username) / 360, 0.9, 0.66), a = Math.random() * TAU;
      sparks.burst(rider.x + Math.cos(a) * 1.1, 0.8, rider.z + Math.sin(a) * 1.1, Math.min(8, 2 + Math.ceil(count / 4)), [colour.r, colour.g, colour.b], 2.8, 0.8, 2.5);
      if (cheers.length >= 5 || cheers.some(function (item) { return item.name === who.username; })) return;
      let name = named.get(who.username);
      if (!name) { if (named.size >= 60) { const oldest = named.keys().next().value, gone = named.get(oldest); named.delete(oldest); gone.material.map.dispose(); gone.material.dispose(); } name = P3.label(THREE, who.nickname, "#" + colour.getHexString()); named.set(who.username, name); }
      const slot = [0, 1, 2, 3, 4].find(function (n) { return !cheers.some(function (item) { return item.slot === n; }); }); scene.add(name); cheers.push({ name: who.username, sprite: name, born: now, slot: slot });
    }
    function crank() {                                            // one blow against the sock in the brushes
      if (!jam) return;
      jam -= 1; cranked = performance.now() + 1000; shake = performance.now() + 140;
      SFX.sample("crank-" + (1 + jam % 3)); feel.crank(jam); o.hud({ jam: jam });
      if (!jam) { o.line(T.free, "#a5f3fc"); chime("free", "pop-2"); for (let n = 0; n < 16; n++) { const a = Math.random() * TAU; sparks.one(rider.x, 0.3, rider.z, Math.cos(a) * 3, 2, Math.sin(a) * 3, [1, 0.6, 0.4], 0.6, 4); } }
    }
    input.pressed.Space = input.pressed.Enter = function () { if (!playing || garage) return; if (jam) crank(); else if (ready) o.session.post("pulse"); };
    input.pressed.KeyC = function () { mode = (mode + 1) % 4; view.back(); };
    input.pressed.KeyM = function () { o.music(); };      // the music on and off; what is heard of the cleaning stays
    input.pressed.KeyH = function () { if (o.bare && !garage) o.bare(); };      // the display on and off
    input.pressed.KeyQ = function () { o.auto(!state.autopilot); };      // auto mode on and off; the server keeps it, so the tab shows the same
    o.canvas.addEventListener("pointerdown", function () { window.focus(); if (playing && jam) crank(); });
    function clear() {                                            // nothing of the last round is left
      if (place) { helpers.slice().forEach(leave); extras.length = blocks.length = 0; }
      waves.length = queue.length = growing.length = 0; coins.splice(0).forEach(forget); tagged.splice(0).forEach(function (one) { down(one.tag); }); cheers.splice(0).forEach(function (one) { scene.remove(one.sprite); });
      grains.clear(); bubbles.clear(); Object.keys(credits).forEach(function (name) { delete credits[name]; });
      turbo = jam = dark = party = twist = finale = blow = quake = veil = 0; murk.group.visible = false; if (humming) sound.run(humming, 0); humming = ""; feel.stop(); flood = null; finishing = false; tapGoal = tapPower = storm = happy = lit = 0; whirl.step(0, 0); robot.empty(); sock.group.visible = false; sound.stop();
    }
    /** A new round, step by step (for P3.build): the old place is taken down, the next one is built, gets its dirt, and is made ready to be drawn. */
    function* round(next, snapshot) {
      waiting = true; playing = false; state = next;
      clear();
      if (music) { music.stop(); music = null; }
      if (site) { kit.mirror = null; place = null; thrifty = null; guard = lane = null; if (still) still.end(); still = null; site.away(); site = null; kit.renderer.toneMappingExposure = exposure; if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      yield [0.30, "house"];
      dressed();
      const open = yield HOME.unlock(next.deck), deck = open ? next.deck : HOME.ORDER[0], building = HOME.site(THREE, { from: HOME.PLACES[deck].from, kit: kit, C: C, sky: sky, extras: o.extras, sound: sound, library: library, seed: 4711, much: MUCH[next.size] || 1, taken: taken });      // the place itself is always the same; its dirt is not
      site = building;
      const built = yield* HOME.PLACES[deck](building);
      sun.shadow.camera.updateProjectionMatrix();
      yield [0.78, "dust"];
      place = built; gifts = Object.assign({}, HOME.GIFTS, place.gifts || {}); if (sock) { robot.group.remove(sock.group); sock.group.traverse(function (m) { if (m.geometry) m.geometry.dispose(); }); } sock = HOME.jam(THREE, gifts.jam); robot.group.add(sock.group); robot.dress(place.costume); whirl.tint(gifts.tone); floor = place.floor; litter = place.litter; nav = place.nav;
      building.again(next.seed || 1); place.dirty(); full = Math.max(1, dirt()); unit = TOTAL / full; elapsed = 0;
      if (snapshot && floor.unpack(snapshot)) { litter.keep(function (one) { return floor.at(one.x, one.z) > 0.06; }); elapsed = next.elapsed || 0; }
      storm = wild = 0; Object.assign(told, { cut: 0, party: 0, wild: 0, storm: 0, share: share(), up: 0, moves: 0, work: 0, fast: 0 });      // the new place is stepped before the first picture: it must not hear how the last round ended
      if (place.ready) place.ready();
      yield* HOME.firm(THREE, C, place, building);
      rider = Object.assign(P3.Rider(Object.assign({ radius: 0.98, speed: place.speed * (PACE[next.size] || 1), turn: 2.6, grip: 9, pivot: true, shape: HOME.SHAPE }, place.drive || {})), place.start);
      lanes = P3.Lanes(floor, place.world, nav, { shape: HOME.SHAPE, width: place.width, depth: place.depth, speed: place.speed, turn: 2.6, brush: HOME.BRUSH, round: true });
      robot.mode(place.mode, true); robot.step(0.01, { speed: 0, steer: 0, work: 0, jolt: 0 }); robot.group.position.set(rider.x, 0, rider.z); robot.group.rotation.set(0, rider.heading, 0);
      swing.set(rider.heading + Math.PI); up = tilt = lean = work = wet = 0; feel.place(deck, { mode: place.mode, gifts: gifts, feel: place.feel }); view.back(); if (mode === 3 && before !== 3) mode = before;
      yield [0.86, "light"];
      Object.assign(told, { rider: rider, ride: robot.ride, steer: 0 }); hour = clockAt(); onward = 0; sky.place(!!place.probe, place.sky); sky.at(hour); scene.environmentIntensity = place.around; disco.light.position.y = Math.min(place.high, 12);
      if (kit.bloom) { kit.bloom.strength.value = place.glow[0]; kit.bloom.threshold.value = place.glow[1]; }
      place.step(0.01, 0, told); nav.survey(); floor.flush(); scene.updateMatrixWorld(true); guard = yield* HOME.guard(THREE, place, site, told); cast = 0; [0, 1, 2, 3, 4, 5, 6, 7].forEach(place.shadows); kit.renderer.shadowMap.needsUpdate = true;
      thrifty = HOME.spare(THREE, site.root, [litter.group]); thrifty.step(camera); const lamps = []; scene.traverse(function (l) { if (l.isLight && l.castShadow) lamps.push(l); }); still = HOME.still(THREE, kit, site.root, lamps); still.step(performance.now()); kit.beat = 0;      // from here on nothing is added to the place that stands still
      if (place.probe) place.probe.begin();
      yield kit.warm();
      disco.step(0, 1); if (gifts.dark || gifts.feast && gifts.feast.murk) { murk.set(gifts.dark || gifts.feast.murk); murk.warm(); } yield [0.92, "light"]; yield kit.warm(); disco.step(0, 0); murk.group.visible = false;      // and once with the lights of a party, so that nothing stands still when one starts
      if (place.probe) { place.probe.take(3, hiddenFromProbe()); probed = hour; }
      yield [0.96, "light"];
      kit.mirror = place.mirror || null; if (kit.mirror) kit.mirror.hidden.push(bubbles.group, whirl.group, sparks.points, signs);
      arrive = 0; place.eye.step(1, rider, swing.angle, { zoom: 1, lift: 0 }); seated = 0; lane = guard.lane(place.tour(0), camera.position, core()); glide(0); thrifty.step(camera); kit.draw();
      shown = -1; lit = Math.floor(share() * 8); playing = next.phase === "play"; o.hud({ jam: 0 });
    }
    const hiddenFromProbe = function () { return [robot.group, litter.group, bubbles.group, whirl.group, sparks.points, signs].concat(helpers.map(function (one) { return one.group; })); };
    const clockAt = function () { const s = share(); return place.hours[0] + (place.hours[1] - place.hours[0]) * s; };      // the time of day goes with the work

    const foot = function () { return place.dip && place.dip.on ? place.dip.y : place.layer && place.layer.below ? place.layer.ground(rider.x, rider.z) : undefined; };      // where the robot is not on the ground of the place: in a pocket, below a board
    let taken_ = false;                                          // whether the place had the robot in the last picture
    function drive(now, dt) {
      const hands = state.lent ? false : !state.autopilot || input.idle() < 2, fast = now < turbo, sin = Math.sin(rider.heading), cos = Math.cos(rider.heading), whirls = now < twist;
      let steer = input.steer(), throttle = input.throttle();
      if (!hands) { if (jam && now >= cranked) crank(); const way = place.layer && place.layer.out && place.layer.out(rider) || (taken_ ? { steer: 0, throttle: 0 } : lanes.step(now, dt, rider)); steer = way.steer; throttle = way.throttle; }
      if (hands && (state.autopilot || input.busy())) handled = now;
      taken_ = !!place.takes && !!place.takes(dt, rider, hands && !jam ? throttle : 0); if (taken_) { if (lanes.lifted) lanes.lifted(); work *= Math.exp(-dt * 5); litter.step(dt, rider, 0, foot()); sound.liquid(dt, { took: 0, speed: 0, x: rider.x, z: rider.z }); return 0; }      // a place may take it out of the driver's hands for a moment: it has fallen into a pocket, and comes out of another one
      const force = (fast ? 1.35 : 1) * (1 + 0.15 * tapPower) * (1 + 0.2 * wild), r = HOME.BRUSH.r * (fast ? 1.35 : 1) * (1 + 0.22 * wild), bx = rider.x + sin * HOME.BRUSH.z, bz = rider.z + cos * HOME.BRUSH.z;
      let took = 0, drank = 0;
      uneven += (floor.uneven(bx, bz, rider.heading, r) - uneven) * (1 - Math.exp(-dt * 9));      // the hands feel on which side there is more
      if (!jam && !(place.layer && place.layer.below)) {      // whoever drives under a board does not sweep what lies on it
        const got = clean(bx, bz, rider.heading, r, 15600 * dt * force * Math.max(1, (place.speed || 4.2) / 4.5), null, rider); took = got.dust; drank = got.wet;
        if (took > 0.05) bin(place.colour || DIRT.dust, took / full * (place.lawn ? 20 : 6)); if (drank > 0.02) bin((POUR[place.wet] || POUR.cola).bin, drank * 0.0004);
        if (!place.lawn && took > 0.8) for (let n = Math.min(4.2, took * 0.7) * Math.min(2, dt * 60), tone = gifts.speck || place.colour || DIRT.dust; n > 0; n--) if (Math.random() < n) {      // the finest of it: from both sides along the brushes to the middle, low over the floor and away under the bumper, in the colour of what lies here
          const k = Math.random() < 0.5 ? -1 : 1, a = k * Math.pow(Math.random(), 0.8) * 1.25, d = r + 0.02 + Math.random() * 0.22 * Math.cos(a), h = rider.heading + a, in_ = -k * (1.6 + 2.2 * Math.random()), shade = 0.75 + 0.5 * Math.random();
          grains.one({ x: bx + Math.sin(h) * d, y: up + 0.02, z: bz + Math.cos(h) * d, vx: rider.vx * 0.6 + Math.cos(h) * in_, vy: 0.25 + Math.random() * 0.55, vz: rider.vz * 0.6 - Math.sin(h) * in_, colour: [tone[0] * shade, tone[1] * shade, tone[2] * shade, 0.85], life: 0.22 + Math.random() * 0.22, pull: gorge, near: 0.12, big: 0.34 + 0.55 * Math.pow(Math.random(), 2) });
        }
      }
      wet += ((drank > 0.02 ? 1 : 0) - wet) * (1 - Math.exp(-dt * 6));
      rider.boost = (jam ? 0.35 : force) * (1 - 0.45 * wet);
      for (let k = 0; k < 2; k++) rider.step(dt / 2, throttle, steer, place.layer ? place.layer.world(rider) : place.world);
      intake.x = rider.x + sin * 0.6; intake.z = rider.z + cos * 0.6; gorge.x = rider.x + sin * 0.70; gorge.y = up + 0.05; gorge.z = rider.z + cos * 0.70;
      if (rider.blow) { feel.bump(rider.blow, rider.heading); rider.blow = null; }      // the hands feel much lighter ones than one hears
      if (rider.jolt > 0.45 && now - knocked > 450) { knocked = now; sound.hit("bump-1", { gain: 0.4 * rider.jolt, felt: true }); }
      litter.spin = robot.sweeps || 0; litter.step(dt, rider, jam || place.layer && place.layer.below ? 0 : 1 + (fast ? 0.7 : 0) + 0.9 * wild + 0.3 * tapPower, foot());
      sound.liquid(dt, { took: drank / 13, speed: rider.speed, x: rider.x, z: rider.z });
      const much = Math.min(1, took / (place.lawn ? 14 : 10) + gulp * 0.5); gulp *= Math.exp(-dt * 5); work += (much - work) * (1 - Math.exp(-dt * 5));
      if (whirls) tornado(now, dt);
      return steer;
    }
    function tornado(now, dt) {                                   // everything loose goes round and round the robot, and into it
      const drawn = floor.clean(rider.x, rider.z, 4.6, 5200 * dt); credit(twister, drawn, 0); if (drawn > 0) { place.swept(rider.x, rider.z, rider.heading + now / 300, 4.4, drawn, rider, 2); bin(place.colour || DIRT.dust, drawn / full * 5); }
      litter.fly(rider.x, rider.z, 7.5, rider, { life: 1.7, swirl: 9, high: 4.6, by: twister });
      place.bodies.loose.forEach(function (one) {
        const b = one.body, dx = b.position.x - rider.x, dz = b.position.z - rider.z, far = Math.hypot(dx, dz) || 1; if (far > 9) return;
        const pull = (1 - far / 9) * 60 * dt, high = b.position.y; b.wakeUp(); b.velocity.x += (-dz / far * 1.25 - dx / far * (far > 3 ? 0.9 : -0.7)) * pull; b.velocity.z += (dx / far * 1.25 - dz / far * (far > 3 ? 0.9 : -0.7)) * pull; b.velocity.y += (high < 3.2 ? 26 + 14 * (1 - far / 9) : 10) * dt * Math.min(1, 2 - far / 4.5); const v = Math.hypot(b.velocity.x, b.velocity.z); if (v > 9) { b.velocity.x *= 9 / v; b.velocity.z *= 9 / v; }
      });
      if (place.lawn) for (let n = 0; n < 7; n++) { const a = Math.random() * TAU, d = 0.8 + Math.random() * 3; place.lawn.chaff(rider.x + Math.cos(a) * d, 0.3 + Math.random() * 3, rider.z + Math.sin(a) * d, -Math.sin(a) * 6, 3 + Math.random() * 3, Math.cos(a) * 6); }
      else for (let n = 0; n < 4; n++) { const a = Math.random() * TAU, d = 1 + Math.random() * 3.4; grains.one({ x: rider.x + Math.cos(a) * d, y: 0.1 + Math.random() * 2.5, z: rider.z + Math.sin(a) * d, vx: -Math.sin(a) * 8, vy: 2, vz: Math.cos(a) * 8, colour: gifts.speck || [0.7, 0.64, 0.55, 0.6], fall: 0, life: 0.9, pull: intake }); }
    }
    function washed(dt) {                                         // a ring of soap bubbles that runs out over the floor and leaves it clean; the pulse is a small one that draws everything in
      waves.slice().forEach(function (wave) {
        wave.age += dt; const part = Math.min(1, wave.age / wave.seconds), reach = wave.reach * (1 - Math.pow(1 - part, 1.6));
        if (reach - wave.done > 0.2 || part >= 1) {
          const got = floor.wipe(wave.x, wave.z, reach, 0, wave.done); credit(wave.who, got, 0); if (place.ring) place.ring(wave.x, wave.z, wave.done, reach, finishing); if (place.lawn && got > 0) { const many = Math.ceil(reach * 5); for (let n = 0; n < many; n++) { const a = n / many * TAU, x = wave.x + Math.cos(a) * reach, z = wave.z + Math.sin(a) * reach; place.swept(x, z, Math.PI / 2 - a, 0.9, got / many, { vx: Math.cos(a) * 2, vz: Math.sin(a) * 2 }, 0.8); } }
          litter.fly(wave.x, wave.z, reach, rider, { inner: Math.max(0, wave.done - 0.3), life: wave.foam ? 1.1 : 0.7, swirl: wave.foam ? 2.4 : 1.2, high: wave.foam ? 2.4 : 1, by: wave.who });
          place.bodies.loose.forEach(function (one) { const dx = one.body.position.x - wave.x, dz = one.body.position.z - wave.z, far = Math.hypot(dx, dz) || 1; if (far > reach || far < wave.done) return; one.body.wakeUp(); const go = wave.foam ? 2.4 : -1.6; one.body.velocity.x += dx / far * go; one.body.velocity.z += dz / far * go; one.body.velocity.y += 1.8; });
          const many = Math.ceil((wave.foam ? 9 : 2.5) * Math.max(1, reach) * (reach - wave.done)); for (let n = 0; n < many; n++) { const a = Math.random() * TAU, size = 0.07 + Math.pow(Math.random(), 2) * 0.34; bubbles.one({ x: wave.x + Math.cos(a) * reach, y: 0.1 + size, z: wave.z + Math.sin(a) * reach, vx: Math.cos(a) * (wave.foam ? 1.6 : -2), vy: 0.5 + Math.random() * 1.6, vz: Math.sin(a) * (wave.foam ? 1.6 : -2), size: size, life: 1.6 + Math.random() * 2.6 }, wave.foam && gifts.wave === "sparks"); if (wave.foam && gifts.wave === "sparks") sparks.one(wave.x + Math.cos(a) * reach, 0.2 + Math.random() * 1.2, wave.z + Math.sin(a) * reach, Math.cos(a) * 2, 1 + Math.random() * 2.4, Math.sin(a) * 2, gifts.tone || [1, 0.85, 0.5], 1.1, 1.2); }
          wave.done = reach;
        }
        if (part >= 1) waves.splice(waves.indexOf(wave), 1);
      });
    }
    function happens(now, dt) {                                   // what gifts have sent on its way, and what goes on for a while
      queue.slice().forEach(function (job) { if (now < job.at) return; queue.splice(queue.indexOf(job), 1); DO[job.kind](job); });
      growing.slice().forEach(function (one) { one.age += dt; const t = Math.min(1, one.age / one.seconds), a = Math.random() * TAU; credit(one.who, 0, floor.add(one.x, one.z, one.r * (0.35 + 0.65 * t), dt / one.seconds * 1.5, 0)); if (Math.random() < dt * 40) sparks.one(one.x + Math.cos(a) * one.r * Math.random(), 0.3, one.z + Math.sin(a) * one.r * Math.random(), 0, 1.6, 0, [0.6, 1, 0.5], 0.7, 0); if (t >= 1) { growing.splice(growing.indexOf(one), 1); place.grown(one.x, one.z, one.r); } });
      if (flood && now > flood.from) { const wide = Math.hypot(place.width, place.depth), reach = Math.min(wide, (now - flood.from) / 4200 * wide); credit(flood.who, 0, floor.flood(flood.x, flood.z, flood.reach, reach, place.lawn ? 1 : 0.72)); flood.reach = reach; if (place.grown) place.grown(flood.x, flood.z, reach); if (reach >= wide) flood = null; }
      extras.slice().forEach(function (one) { const left = (one.until - now) / 500; if (left <= 0) lose(one); else if (left < 1) one.item.scale.setScalar(Math.max(0.01, left)); });
      blocks.forEach(function (one) { if (one.item.scale.x < 1) one.item.scale.setScalar(Math.min(1, one.item.scale.x + dt * 3)); });
      tagged.slice().forEach(function (one) { const age = (now - one.born) / 1000; if (age > 4.5) { down(one.tag); tagged.splice(tagged.indexOf(one), 1); return; } one.tag.position.set(one.x, one.y + Math.max(0, age - 3) * 0.8, one.z); one.tag.material.opacity = Math.min(1, age * 5, (4.5 - age) / 1.2); });
    }

    const core = function () { const s = place.eye.state || {}; hub[0] = rider.x; hub[1] = Math.max(up, s.land || 0) + (s.hub || 0.95); hub[2] = rider.z; return hub; };      // what the camera must not lose sight of: a spot a little above the robot
    function glide(more) {                                        // a place opens as it ends: first all of it from above, then the camera comes down behind the robot, round whatever is in between
      arrive = Math.min(1, arrive + more);
      const at = place.tour(0), soft = arrive * arrive * (3 - 2 * arrive), fov = camera.fov, side = function (x, z) { return Math.atan2(x, z); }, down = function (x, y, z) { return Math.atan2(y, Math.hypot(x, z)); };
      seat.at.copy(camera.position); camera.getWorldDirection(seat.way);
      const x = at[3] - at[0], y = at[4] - at[1], z = at[5] - at[2], by = wrap(side(seat.way.x, seat.way.z) - side(x, z)); turned = more ? by + TAU * Math.round((turned - by) / TAU) : by;      // it goes on turning the way it has begun, also when the robot drives on and the other way round has become the shorter one
      const a = side(x, z) + turned * soft, b = down(x, y, z) + (down(seat.way.x, seat.way.y, seat.way.z) - down(x, y, z)) * soft;      // turned and tipped, never tilted: the horizon stays level
      camera.up.set(0, 1, 0); guard.along(lane, seat.at, soft, camera.position); camera.lookAt(camera.position.x + Math.sin(a) * Math.cos(b), camera.position.y + Math.sin(b), camera.position.z + Math.cos(a) * Math.cos(b));
      camera.fov = (kit.tall ? 74 : 56) * (1 - soft) + fov * soft; camera.updateProjectionMatrix();
    }
    function look(now, dt) {
      if (garage) {                                               // the streamer chooses how the robot looks: the camera goes to and fro before it
        const a = corner + Math.sin(now / 2600) * 0.55 + view.yaw, far = (kit.tall ? 5.6 : 4.1) * view.zoom, x = rider.x + Math.sin(a) * far, z = rider.z + Math.cos(a) * far, ease = arrive < 1 ? 1 : 1 - Math.exp(-dt * 4), side = kit.tall ? 0 : 1.0; arrive = 1;
        const y = up + 1.9 + view.pitch * 3; if (seated !== 4) { seat.at.set(x, y, z); guard.begin(); seated = 4; }
        camera.up.set(0, 1, 0); seat.at.x += (x - seat.at.x) * ease; seat.at.z += (z - seat.at.z) * ease; seat.at.y += (y - seat.at.y) * ease; camera.position.copy(seat.at); camera.lookAt(rider.x + Math.cos(a) * side, up + (kit.tall ? -0.35 : 0.40), rider.z - Math.sin(a) * side); guard.step(dt, core(), 1); camera.fov += (40 - camera.fov) * ease; camera.updateProjectionMatrix();
        kit.lead = -side / Math.hypot(far, side) * 540 / Math.tan(camera.fov * Math.PI / 360) * Math.min(1, kit.lead / -40 + 0.05); return;      // the robot stands aside, next to the panel; other pictures of the game have no panel
      }
      if (kit.lead) kit.lead = kit.lead < -1 ? kit.lead * Math.exp(-dt * 4) : 0;
      // the camera: behind the robot, close to it, above it, or on a round through the place
      const free = view.free(), wait = input.busy() ? 700 : 3500, calm = now - handled > 1500;
      view.home(!free && now - view.at > wait && Math.abs(rider.speed) > 0.4 ? dt : 0);
      if (wider) { camera.fov -= wider; wider = 0; }               // what gifts added to the last picture: not every place sets its angle of view anew each time
      const turn = swing.step(dt, rider.heading + Math.PI, calm);      // when it drives by itself, the camera comes round slowly: nobody gets dizzy at the end of a lane
      if (mode > 1) arrive = 1; if (mode !== 2 && camera.near !== 0.1) { camera.near = 0.1; camera.updateProjectionMatrix(); }      // from above, a place may be cut open at a height (clip): no roof and no crown of a tree lies between the camera and the floor
      if (mode < 2) {
        if (seated > 1) guard.begin();
        if (arrive < 1) camera.position.copy(seat.at);
        place.eye.step(dt, rider, turn + view.yaw, { zoom: view.zoom * (mode ? 0.62 : 1), lift: view.pitch * 4 + (place.dip ? place.dip.lift : 0), into: place.dip ? place.dip.into : 0, deep: place.dip ? place.dip.eye : 0, calm: calm });
        if (seated === 4 && !arrive) { lane = guard.lane(place.tour(0), camera.position, core()); turned = 0; }      // the streamer has chosen a robot: the place opens once more
        if (arrive < 1) glide(dt / (now - handled < 400 || free ? 1.2 : 3.4));      // who already drives gets there sooner
        guard.step(dt, core(), arrive * arrive);
      }
      else if (mode === 2) { const s = Math.sin(turn + Math.PI + view.yaw), c = Math.cos(turn + Math.PI + view.yaw), ease = 1 - Math.exp(-dt * 3.2), high = Math.min(place.above || place.high, (kit.tall ? 24 : 15) * view.zoom); camera.near = place.clip ? Math.max(0.1, camera.position.y - place.clip) : 0.1; camera.up.set(s, 0, c); const aside = function (at, half) { return Math.max(-half, Math.min(half, at)); };      // never so close to a wall that one looks along its curtains
        const x = aside(rider.x + s * 1.2, place.width / 2 - 7), z = aside(rider.z + c * 1.2, place.depth / 2 - 6); if (seated !== 2) { seat.at.copy(camera.position); if (!guard.clear(x, high, z)) seat.at.set(x, high, z); guard.begin(); }      // there is a roof or a tree above it: it does not fly up through that, it is there at once
        seat.at.x += (x - seat.at.x) * ease; seat.at.z += (z - seat.at.z) * ease; seat.at.y += (high - seat.at.y) * ease; camera.position.copy(seat.at); camera.fov += ((kit.tall ? 72 : 60) - camera.fov) * ease; camera.updateProjectionMatrix(); camera.lookAt(seat.at.x, 0, seat.at.z);
        if (place.clip && seat.at.y >= place.clip) guard.begin(); else guard.step(dt, null, 0); }
      else { if (!free) orbit += dt; const at = place.tour(orbit + view.yaw * 6); camera.up.set(0, 1, 0); camera.position.set(at[0], Math.max(1, at[1] + view.pitch * 4), at[2]); camera.fov += ((kit.tall ? 74 : 56) - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); camera.lookAt(at[3], at[4], at[5]); if (seated !== 3) guard.begin(); guard.step(dt, null, 0); }
      seated = mode;
      if (mode < 2 && wild > 0.02) { wider = 2 * wild; camera.fov += wider; camera.updateProjectionMatrix(); }
      if (now < shake) camera.position.y += Math.sin(now / 13) * 0.008;      // the robot and the things shake, the picture hardly does: on a phone a shaking picture is a blur, and it makes people sick
      const live = HOME.live && HOME.live.look; if (live) { camera.up.set(0, 1, 0); camera.position.set(live[0], live[1], live[2]); camera.lookAt(live[3], live[4], live[5]); }      // a check looks at something from where it likes
    }
    const orange = new THREE.Color(0xff9a2e), pink = new THREE.Color(0xff4fc8), red = new THREE.Color(0xff3030);
    function show(now, dt, steer) {                               // the robot itself: it follows the ground, and its ring of light says how it is
      const ground = place.layer ? place.layer.ground : place.ground, sin = Math.sin(rider.heading), cos = Math.cos(rider.heading), front = ground(rider.x + sin * 0.8, rider.z + cos * 0.8), rear = ground(rider.x - sin * 0.8, rider.z - cos * 0.8), t = 1 - Math.exp(-dt * 10);
      const half = place.firm ? ground(rider.x + cos * 0.8, rider.z - sin * 0.8) - ground(rider.x - cos * 0.8, rider.z + sin * 0.8) : 0; lean += (Math.atan2(half, 1.6) - lean) * t;
      up += ((front + rear) / 2 * (place.firm ? 1 : 0.75) + (place.hover || 0) - up) * t; tilt += (Math.atan2(rear - front, 1.6) - tilt) * t;
      const shaking = now < shake || jam ? Math.sin(now / 15) * (now < shake ? 0.035 : 0.008) : 0; if (place.dip && place.dip.on) { up = place.dip.y; tilt = place.dip.tilt; }      // it falls: the place knows where it is
      robot.group.position.set(rider.x + shaking, up, rider.z); robot.group.rotation.set(0, rider.heading + happy, 0); robot.group.rotateX(tilt + (place.hover ? 0.035 * rider.speed : 0)); robot.group.rotateZ(lean + (place.hover ? 0.10 * steer : 0));
      const wx = place.width / 2 - Math.abs(rider.x), wz = place.depth / 2 - Math.abs(rider.z), aim = (wx < wz ? (rider.x < 0 ? -Math.PI / 2 : Math.PI / 2) : rider.z < 0 ? Math.PI : 0) - rider.heading;      // where the nearest edge is: over there something can be thrown out
      robot.step(dt, { speed: rider.speed, steer: steer, aim: aim, work: jam ? 0 : Math.max(work, now < twist ? 1 : 0), jolt: rider.jolt }); rider.jolt *= Math.exp(-dt * 6);
      sock.group.visible = jam > 0; if (jam) sock.step(now / 1000, 1);
      const light = robot.light; light.emissive.copy(jam ? red : now < turbo ? orange : robot.glow); if (!jam) light.emissive.lerp(pink, 0.85 * wild); light.emissiveIntensity = (2.2 + 1.4 * tapPower + 2.2 * wild + (jam ? 1.5 * Math.sin(now / 120) : 0)) * (1 + 5 * told.cut);
    }

    const map = o.map.getContext("2d"), chart = document.createElement("canvas"); let chartPaint = null, chartData = null;
    function draw(now) {                                          // the map: the dirt as it really lies, what stands there and all that moves
      if (chart.width !== floor.cols || chart.height !== floor.rows || !chartData) { chart.width = floor.cols; chart.height = floor.rows; chartPaint = chart.getContext("2d"); chartData = chartPaint.createImageData(floor.cols, floor.rows); }
      const pixels = chartData.data, tone = place.chart || [214, 196, 168], pour = (POUR[place.wet] || POUR.cola).map;
      for (let index = 0; index < floor.dust.length; index++) { const at = index * 4, goo = floor.slime[index]; if (goo > 0.04) { pixels[at] = pour[0]; pixels[at + 1] = pour[1]; pixels[at + 2] = pour[2]; pixels[at + 3] = 255; } else { pixels[at] = tone[0]; pixels[at + 1] = tone[1]; pixels[at + 2] = tone[2]; pixels[at + 3] = Math.min(235, floor.dust[index] * 330); } }
      chartPaint.putImageData(chartData, 0, 0);
      const size = o.map.width, W = place.width, D = place.depth, scale = size / (Math.max(W, D) + 1), dot = function (x, z, colour, radius) { map.fillStyle = colour; map.beginPath(); map.arc(x, z, radius, 0, TAU); map.fill(); }, frame = function () { map.beginPath(); if (map.roundRect) map.roundRect(-W / 2, -D / 2, W, D, 1.4); else map.rect(-W / 2, -D / 2, W, D); };
      map.setTransform(1, 0, 0, 1, 0, 0); map.clearRect(0, 0, size, size); map.setTransform(scale, 0, 0, scale, size / 2, size / 2); map.save(); frame(); map.clip(); map.fillStyle = "rgba(9, 11, 38, .88)"; map.fillRect(-W / 2, -D / 2, W, D);
      map.imageSmoothingEnabled = true; map.scale(1, -1); map.drawImage(chart, -W / 2, -D / 2, floor.cols * floor.cell, floor.rows * floor.cell); map.scale(1, -1);
      map.fillStyle = "rgba(129, 140, 248, .75)"; place.world.rounds.forEach(function (thing) { map.beginPath(); map.arc(thing.x, thing.z, thing.r, 0, TAU); map.fill(); }); place.world.boxes.forEach(function (box) { map.save(); map.translate(box.x, box.z); map.rotate(-box.turn); map.fillRect(-box.hx, -box.hz, box.hx * 2, box.hz * 2); map.restore(); });
      map.restore(); map.strokeStyle = "rgba(129, 140, 248, .9)"; map.lineWidth = 0.3; frame(); map.stroke();
      coins.forEach(function (coin) { if (!coin.found) dot(coin.x, coin.z, "#fde047", 0.7); }); helpers.forEach(function (item) { dot(item.x, item.z, "#" + item.mini.light.emissive.getHexString(), 0.8); });
      dot(rider.x, rider.z, "rgba(56, 232, 255, .30)", 2.6); map.save(); map.translate(rider.x, rider.z); map.rotate(-rider.heading); map.fillStyle = "#fff"; map.beginPath(); map.moveTo(0, 2.1); map.lineTo(1.5, -1.4); map.lineTo(0, -0.6); map.lineTo(-1.5, -1.4); map.closePath(); map.fill(); map.restore();
    }

    /** The weather a gift has sent, where no lamp goes out: it takes the sight away, pushes what is loose, and some of it comes down. And the ground that shakes. */
    function weather(now, dt, seconds) {
      const kind = now < dark && gifts.dark ? gifts.dark : now < blow && gifts.feast ? gifts.feast.murk : null, on = playing && !garage; if (kind && (veil < 0.03 || !murk.kind)) murk.set(kind);
      veil += ((kind && HOME.MURK[kind] === murk.kind ? (now < dark ? 1 : 0.8) : 0) - veil) * (1 - Math.exp(-dt * (kind ? 1.5 : 1.1))); if (veil < 0.004) veil = 0; murk.step(dt, seconds, veil, rider);
      const m = murk.kind, hum = m && m.hum; if (hum && (veil || humming)) { if (humming && humming !== hum[0]) sound.run(humming, 0); humming = veil ? hum[0] : ""; sound.run(hum[0], hum[1] * veil, hum[2] * (0.94 + 0.10 * gust)); }
      if (veil > 0.1 && m && on) {
        gust = Math.max(0, 0.55 + 0.45 * Math.sin(seconds * 1.1) + 0.35 * Math.sin(seconds * 2.7 + 1)); const long = Math.hypot(m.wind[0], m.wind[2]) || 1, wx = m.wind[0] / long, wz = m.wind[2] / long;
        if (m.push) { place.bodies.loose.forEach(function (one) { const b = one.body, goes = b.velocity.x * wx + b.velocity.z * wz, wish = m.push * gust * veil * (b.mass > 0.3 ? 0.4 : 1); if (goes >= wish || wish < 0.6) return; b.wakeUp(); const more = Math.min(wish - goes, ((wish - goes) * 3 + 9.5) * dt); b.velocity.x += wx * more; b.velocity.z += wz * more; });
          if (cast % 4 === 0) { const x = rider.x + (Math.random() - 0.5) * 16, z = rider.z + (Math.random() - 0.5) * 16; litter.stir(x, z, 1.3, wx * m.push * gust * 0.7, wz * m.push * gust * 0.7, 0.6); } }
        if (m.settles && now - settled > 180) { settled = now; const a = Math.random() * TAU, d = 1.8 + Math.random() * 12, x = rider.x + Math.cos(a) * d, z = rider.z + Math.sin(a) * d; credit(now < dark ? gloomy : null, 0, floor.add(x, z, 1.2 + Math.random(), 0.10 * m.settles * veil, 0)); }
        if (m.bolts && now - struck > 0) { struck = now + 2200 + Math.random() * 3800; murk.flash(2.2 + Math.random() * 1.6); sound.hit("home-thunder", { gain: 0.9, rate: 0.85 + Math.random() * 0.3 }); shake = now + 260; }
      }
      if (now < quake && on) { shake = now + 60; if (now - jolted > 230) { jolted = now; place.bodies.loose.forEach(function (one) { const b = one.body; if (b.position.y > 2 || Math.random() < 0.35) return; b.wakeUp(); b.velocity.y += 1.6 + Math.random() * 2.6; b.velocity.x += (Math.random() - 0.5) * 2.4; b.velocity.z += (Math.random() - 0.5) * 2.4; b.angularVelocity.x += (Math.random() - 0.5) * 5; b.angularVelocity.z += (Math.random() - 0.5) * 5; }); for (let n = 0; n < 4; n++) litter.stir(rider.x + (Math.random() - 0.5) * 14, rider.z + (Math.random() - 0.5) * 14, 1.6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0.6); } }
    }
    function frame(now) {
      requestAnimationFrame(frame);
      if (!place || waiting) { last = paced = now; return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)), seconds = now / 1000; last = now; kit.pace(now - paced); paced = now;
      const ease = function (from, to, quick) { return from + (to - from) * (1 - Math.exp(-dt * quick)); };
      weather(now, dt, seconds); told.cut = ease(told.cut, Math.max(now < dark ? (gifts.dark ? HOME.MURK[gifts.dark].cut : 1) : 0, now < blow && gifts.feast.murk ? HOME.MURK[gifts.feast.murk].cut * 0.7 : 0), 5); told.party = ease(told.party, now < party ? 1 : 0, 3); storm = ease(storm, now < twist ? 1 : 0, 2.2); told.storm = storm; if (now - tappedAt > 3000) tapGoal = 0; tapPower = ease(tapPower, tapGoal, 2.5); wild = ease(wild, now < twist ? 1 : heat, 1.1); told.wild = wild;
      let steer = 0;
      if (playing && state.enabled && !garage) {
        if (!finishing) elapsed += dt;
        steer = drive(now, dt); helped(dt, now); happens(now, dt); washed(dt); treasure(now, dt);
        if (now - surveyed > 400) { surveyed = now; nav.survey(); }
        if (now - tidied > 1000 && place.reach && !finishing) { tidied = now; if (litter.fade) litter.fade(strayed); }      // (the finale takes everything by itself; a place with a litter of its own looks after it itself)
        if (cast % 3 === 0) floor.ooze(0.25, 0.02);
        const done = Math.floor(share() * 8); if (done > lit && done < 8) { lit = done; feel.part(done); if (!music || !music.part(done)) SFX.sample("pop-1", { gain: 0.5, rate: 0.8 + done * 0.06 }); for (let n = 0; n < 26; n++) { const a = n / 26 * TAU; sparks.one(rider.x + Math.cos(a) * 1.1, 0.3, rider.z + Math.sin(a) * 1.1, Math.cos(a) * 1.4, 2.2 + Math.random(), Math.sin(a) * 1.4, [1, 0.86, 0.5], 1.1, 1.6); } }      // an eighth more is clean: a note, one higher every time
        if (!finishing && dirt() <= full * 0.015 && !queue.length && !growing.length && !flood && now > twist && !grains.load) {      // the last crumbs do not have to be hunted for
          finishing = true; finale = now + 2600; waves.push({ x: rider.x, z: rider.z, reach: Math.hypot(place.width, place.depth), age: 0, seconds: 2.2, who: null, done: 0, foam: true }); chime("bubbles", "pop-2"); feel.finale();
          o.session.post("report", { dirt: Math.round(dirt() * unit), total: TOTAL, elapsed: elapsed, credits: credits });
        } else if (finishing && finale && now >= finale) { finale = 0; floor.wipe(0, 0, 60); litter.clear(); o.session.post("won", { seconds: elapsed, credits: credits }).then(function (answer) { if (!answer.success && finishing && state.phase === "play") finale = performance.now() + 2500; }); }
      } else { if (place.dip && place.dip.on) place.takes(dt, rider, 0);      // the round may end while it falls into a pocket: it still comes out of another one
        rider.speed *= Math.exp(-dt * 4); rider.vx *= Math.exp(-dt * 4); rider.vz *= Math.exp(-dt * 4); work *= Math.exp(-dt * 6); if (state.phase === "won") { happy += dt * 2.4; washed(dt); litter.step(dt, rider, 0, foot()); treasure(now, dt); } }
      place.bodies.step(dt, rider);
      place.bodies.loose.forEach(function (one) { const b = one.body, v = b.velocity; if (v.x * v.x + v.z * v.z < 0.36 || Math.abs(b.position.x - rider.x) + Math.abs(b.position.z - rider.z) > 24) return; const low = b.aabb.lowerBound, high = b.aabb.upperBound; if (low.y < 0.5) litter.stir(b.position.x, b.position.z, Math.min(high.x - low.x, high.z - low.z) / 2, v.x, v.z, high.y); });      // a ball that rolls through leaves kicks them aside
      cheers.slice().forEach(function (item) { const age = (now - item.born) / 1500; if (age >= 1) { scene.remove(item.sprite); cheers.splice(cheers.indexOf(item), 1); return; } P3.names.climb(item.sprite, item.slot, age, { x: rider.x, y: up, z: rider.z }, camera); });
      // The time of day follows the work, without a jolt: it gets going slowly and slows down again. It never runs back, but for a party: then the night begins anew.
      const goal = clockAt(), by = goal - hour; onward += ((by > 0 ? Math.min(state.phase === "won" ? 0.8 : 0.4, by * 0.9) : 0) - onward) * (1 - Math.exp(-dt * 1.3)); if (by > 0) hour += Math.min(by, onward * dt); else if (now < party || now < blow || flood) hour += Math.max(by, -dt * 4);
      if (Math.abs(hour - sky.hour_ || 0) > 0.0006 || sky.hour_ === undefined) { sky.hour_ = hour; sky.at(hour); }
      sky.step(dt, seconds);
      Object.assign(told, { share: share(), rider: rider, ride: robot.ride, steer: steer, up: up, moves: Math.min(1, Math.hypot(rider.vx, rider.vz) / 4.2), work: work, fast: (now < turbo ? 1 : 0) + 0.6 * wild });
      place.step(dt, seconds, told); disco.step(seconds, gifts.disco === false ? 0 : told.party);
      if (place.probe && kit.fine && Math.abs(hour - probed) > 0.25) { probed = hour; place.probe.take(1, hiddenFromProbe()); }
      show(now, dt, steer); whirl.group.position.set(rider.x, 0, rider.z); whirl.step(seconds, storm); bubbles.step(dt, seconds); sparks.step(dt); grains.light = (1 - 0.7 * told.cut) * (0.40 + 0.60 * (1 - Math.max(sky.night || 0, 0.7 * (sky.dusk || 0)))); grains.step(dt);
      const lit_ = robot.light.emissive.getHex(), bright = jam ? 0.55 + 0.45 * Math.sin(now / 120) : 0.8;
      feel.step(now, dt, { playing: playing && state.enabled && !garage, x: rider.x, z: rider.z, heading: rider.heading, up: up, along: rider.along, murk: murk.kind, dark: now < dark, moves: told.moves, throttle: rider.speed, work: work, uneven: uneven, rug: place.rug, wet: wet, held: robot.held, jam: jam > 0, turbo: now < turbo, twist: now < twist, quake: now < quake, veil: veil, gust: gust, party: told.party, wild: wild,
        light: [(lit_ >> 16) / 255 * bright, (lit_ >> 8 & 255) / 255 * bright, (lit_ & 255) / 255 * bright] });      // the lamp of a controller that has one shines like the ring of the robot
      floor.tick(seconds); floor.flush(); look(now, dt); read();
      sound.ear(camera); if (playing && state.enabled && !garage) place.listen(told); else place.listen(Object.assign({}, told, { moves: 0, work: 0, fast: 0 })); if (music) music.step({ share: share(), power: wild > 0.25 || told.party > 0.1 ? Math.max((wild - 0.25) / 0.75, told.party * 0.6) : 0, muffled: jam > 0 || told.cut > 0.4 });
      place.shadows(++cast); kit.beat = cast; kit.renderer.shadowMap.needsUpdate = true; thrifty.step(camera); still.step(now, { x: rider.x, z: rider.z, up: up }); kit.draw();
      const count = dirt() * unit; if (shown < 0) shown = count; shown = ease(shown, count, 7); const number = TN.format(Math.max(0, Math.round(shown))); if (number !== written) { written = number; o.count(number); }
      if (now - mapped > 200) { mapped = now; o.hud({ share: share(), elapsed: elapsed, meter: ready ? 1 : meter, ready: ready && playing, jam: jam, turbo: now < turbo, tap: tapPower, heat: wild }); draw(now); }
    }

    setInterval(function () {                                     // every two seconds the server hears how the round stands; a timer, so it also hears it while the window is covered
      if (!playing || waiting || finishing || !state.enabled) { o.session.post("report", {}); return; }
      reports += 1;
      o.session.post("report", { dirt: Math.round(dirt() * unit), total: TOTAL, elapsed: elapsed, credits: credits, snapshot: reports % 5 === 0 ? floor.pack() : undefined }).then(function (answer) { if (!answer.success) o.session.post("seat"); });      // the server was restarted and has forgotten this window: it sits down again
    }, 2000);
    yield* round(state, state.snapshot);
    requestAnimationFrame(frame);
    HOME.live = { kit: kit, sky: sky, robot: robot, event: event, look: null, get place() { return place; }, get rider() { return rider; }, get floor() { return floor; }, get litter() { return litter; }, get lanes() { return lanes; }, get helpers() { return helpers; }, get hour() { return hour; }, get spare() { return thrifty; }, get still() { return still; }, set mode(value) { mode = value; } };      // for the checks and the console; look: [x, y, z, to x, to y, to z] holds the camera there
    return {
      event: event,
      open: function () { waiting = false; if (music) music.stop(); music = window.MUSIC(HOME.TUNES[state.deck] || HOME.TUNES.living); last = paced = performance.now(); kit.afresh(site !== pacedAt); pacedAt = site; carried.splice(0).forEach(event); },
      round: function (next) { return round(next, ""); },
      /** The streamer chooses how the robot looks: the round waits, the camera goes round the robot. */
      garage: function (on) {
        if (garage === !!on || !rider) return garage; garage = !!on; view.back(); if (!garage) { arrive = 0; carried.splice(0).forEach(event); return garage; }
        let best = -1e9; for (let n = 0; n < 24; n++) { const a = rider.heading + n / 24 * TAU, front = Math.cos(a - rider.heading), room = Math.min(3.4, [1.5, 2.6, 3.6, 4.4].reduce(function (least, d) { return Math.min(least, P3.gap(place.world, rider.x + Math.sin(a) * d, rider.z + Math.cos(a) * d) + 1.5); }, 9)); if (room * 2 + front > best) { best = room * 2 + front; corner = a; } } arrive = 0; return garage;
      },
      wear: function (o_) { robot.wear(o_.skin, o_.paint, o_.light); },
      state: function (next) { const size = state.size, quality = state.quality; state = Object.assign(next, { snapshot: undefined }); playing = next.phase === "play"; dressed(); return size !== next.size || quality !== next.quality; },
      won: function () {
        playing = false; before = mode; mode = 3; orbit = 0; feel.won(); if (!music || !music.won()) SFX.sample("home-bell", { gain: 0.5 });
        for (let n = 0; n < 9; n++) setTimeout(function () { if (!place || state.phase !== "won") return; const x = (Math.random() - 0.5) * place.width * 0.8, z = (Math.random() - 0.5) * place.depth * 0.7, c = new THREE.Color().setHSL(Math.random(), 0.9, 0.62); sparks.burst(x, Math.min(place.high - 2, 9) + Math.random() * 3, z, 54, [c.r, c.g, c.b], 6, 1.5, 3); for (let k = 0; k < 14; k++) bubbles.one({ x: x + (Math.random() - 0.5) * 3, y: 0.4, z: z + (Math.random() - 0.5) * 3, vy: 1 + Math.random(), size: 0.08 + Math.random() * 0.24, life: 3 + Math.random() * 3 }); }, 300 + n * 520);
      },
      playing: function () { return playing; },
    };
  }
  HOME.start = start;
})();
