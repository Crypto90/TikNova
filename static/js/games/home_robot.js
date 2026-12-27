/* The robot of the second 3D game: a classic round vacuum robot, our own design, made in code. It is 35 centimetres wide in the
   real world; here a metre is 5.5 units (HOME.SCALE), so that it drives with the numbers P3.Rider is tuned for.

   HOME.robot(THREE, options) gives { group, step, mode, fill, empty }:
     mode(name, now)     "vacuum" (side brushes, close to the floor), "mower" (big wheels come out, the body lifts, a cutting deck drops) or one
                         of HOME.RIDES (home_rides.js): what the ground of a place asks for; dress(costume) puts something on it (HOME.COSTUMES)
     wear(skin, paint, glow)  how it looks (HOME.SKINS); paint, glow: colours of the streamer's choice, "" for the skin's own
     fill(colour, much)  what it has picked up goes into the clear bin at its back, in layers, as sand art
     step(dt, state)     speed, steer, work (0 to 1: how hard it works), jolt

   heading 0 looks along +z, as everywhere in the tool box; y = 0 is the floor. */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};
  HOME.SCALE = 5.5;
  const TAU = Math.PI * 2, R = 0.96;

  /** A line of points with its corners rounded: [x, y, r]. For shapes that are turned (LatheGeometry), so that every edge catches the light as a moulded one does. */
  const rounded = HOME.rounded = function (THREE, corners, steps) {
    const points = [];
    corners.forEach(function (corner, n) {
      const r = corner[2] || 0, before = corners[n - 1], after = corners[n + 1];
      if (!r || !before || !after) { points.push(new THREE.Vector2(corner[0], corner[1])); return; }
      const to = function (other) { const dx = other[0] - corner[0], dy = other[1] - corner[1], far = Math.hypot(dx, dy) || 1, by = Math.min(r, far * 0.5); return [corner[0] + dx / far * by, corner[1] + dy / far * by]; };
      const a = to(before), b = to(after);
      for (let i = 0; i <= (steps || 5); i++) { const t = i / (steps || 5), u = 1 - t; points.push(new THREE.Vector2(u * u * a[0] + 2 * u * t * corner[0] + t * t * b[0], u * u * a[1] + 2 * u * t * corner[1] + t * t * b[1])); }
    });
    return points;
  };

  HOME.robot = function (THREE, o) {
    o = o || {};
    const group = new THREE.Group(), body = new THREE.Group();     // group: where it stands and looks; body: what lifts, leans and shakes
    group.add(body);
    const shell = new THREE.MeshPhysicalMaterial({ color: 0xf0eeea, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.18, envMapIntensity: 0.9 });
    const dark = new THREE.MeshPhysicalMaterial({ color: 0x16181c, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.3 });
    const window_ = new THREE.MeshPhysicalMaterial({ color: 0x07080a, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.88 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.28, metalness: 1 });
    const warm = new THREE.MeshPhysicalMaterial({ color: 0xff7a1f, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xb9c6cf, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const light = new THREE.MeshStandardMaterial({ color: 0x0c1a20, emissive: 0x7fe9ff, emissiveIntensity: 2.2, roughness: 0.4 });
    const put = function (geometry, material, x, y, z, parent, shade) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x || 0, y || 0, z || 0); mesh.castShadow = shade !== false; mesh.receiveShadow = true; (parent || body).add(mesh);
      return mesh;
    };
    const turned = function (corners, sides, from, length) { return new THREE.LatheGeometry(rounded(THREE, corners, 6), sides || 96, from || 0, length === undefined ? TAU : length); };

    // ── The body. At the back a third of the wall is clear: that is the side the camera sees, and behind it lies what was picked up ──
    const BACK = TAU * 0.33, low = 0.09, high = 0.52, seam = 0.006;
    put(turned([[0, low], [0.80, low, 0.05], [0.90, low + 0.07, 0.05], [0.90, low + 0.075]], 96), dark);                      // the underside
    put(turned([[0.88, low + 0.06], [R - 0.015, low + 0.09, 0.04], [R - 0.015, 0.2]], 96), dark);                             // the skirt
    put(turned([[R - 0.02, 0.2], [R, 0.205, 0.008], [R, high - 0.05, 0.06], [0.88, high, 0.03], [0.86, high]], 96, Math.PI + BACK / 2, TAU - BACK), shell);
    put(turned([[R - 0.02, high - 0.105], [R, high - 0.1, 0.006], [R, high - 0.05, 0.06], [0.88, high, 0.03], [0.86, high]], 48, Math.PI - BACK / 2, BACK), shell);      // the rim runs on over the window
    put(turned([[R - 0.008, 0.2], [R - 0.004, high - 0.1]], 48, Math.PI - BACK / 2, BACK), glass, 0, 0, 0, body, false).renderOrder = 6;
    [-1, 1].forEach(function (side) {                              // what frames the window
      const post = put(new THREE.BoxGeometry(0.03, high - 0.3, 0.035), dark, Math.sin(Math.PI + side * BACK / 2) * (R - 0.018), (0.2 + high - 0.1) / 2, Math.cos(Math.PI + side * BACK / 2) * (R - 0.018));
      post.rotation.y = Math.PI + side * BACK / 2;
    });
    put(turned([[R - 0.012, 0.193], [R + 0.004, 0.2, 0.004], [R - 0.012, 0.207]], 96), dark);                                 // the seam
    // The bumper: it gives when the robot runs into something
    const bumper = new THREE.Group();
    body.add(bumper);
    put(turned([[R + 0.004, 0.13], [R + 0.03, 0.14, 0.01], [R + 0.03, 0.36, 0.02], [R + 0.004, 0.375]], 80, -Math.PI * 0.46, Math.PI * 0.92), dark, 0, 0, 0, bumper);
    put(turned([[R + 0.02, 0.2], [R + 0.036, 0.205, 0.004], [R + 0.036, 0.315, 0.004], [R + 0.02, 0.32]], 80, -Math.PI * 0.36, Math.PI * 0.72), window_, 0, 0, 0, bumper);
    const eyes = [-1, 1].map(function (side) {                     // two short lines of light behind the dark window: it looks where it goes
      const eye = put(new THREE.CylinderGeometry(R + 0.0385, R + 0.0385, 0.042, 20, 1, true, side * 0.2 - 0.075, 0.15), light, 0, 0.262, 0, bumper, false);
      return eye;
    });
    // The lid: a plate of satin glass with a line of light around it, and on it what the skin has painted there
    const print = document.createElement("canvas"), g = print.getContext("2d");
    print.width = print.height = 1024;
    const printLid = function (skin, paint) {
    g.fillStyle = paint; g.fillRect(0, 0, 1024, 1024);
    g.save(); g.translate(512, 512); if (skin.lid) { g.rotate(Math.PI); g.scale(-1, 1); skin.lid(g, paint); g.scale(-1, 1); }
    for (let i = 0; i < 700; i++) { g.strokeStyle = "rgba(" + (Math.random() < 0.5 ? "255,255,255," : "90,86,78,") + (Math.random() * 0.045) + ")"; g.lineWidth = 0.8; g.beginPath(); const r = 60 + Math.random() * 450, a = Math.random() * TAU; g.arc(0, 0, r, a, a + 0.4 + Math.random() * 2); g.stroke(); }      // turned on a lathe: fine rings that catch the light
    g.restore();
    const pale = new THREE.Color(paint).getHSL({}).l > 0.45; g.strokeStyle = g.fillStyle = pale ? "rgba(40,38,34,.62)" : "rgba(255,255,255,.62)"; g.lineWidth = 5; g.lineCap = g.lineJoin = "round";
    [[430, "power"], [594, "home"]].forEach(function (button) {     // two buttons in front of the turret, as such robots have
      g.save(); g.translate(button[0], 812);
      g.globalAlpha = 0.5; g.beginPath(); g.arc(0, 0, 40, 0, TAU); g.stroke(); g.globalAlpha = 1;
      if (button[1] === "power") { g.beginPath(); g.arc(0, 2, 15, -Math.PI * 0.3, Math.PI * 1.3); g.stroke(); g.beginPath(); g.moveTo(0, -18); g.lineTo(0, -2); g.stroke(); }
      else { g.beginPath(); g.moveTo(-16, 0); g.lineTo(0, -15); g.lineTo(16, 0); g.moveTo(-10, -3); g.lineTo(-10, 13); g.lineTo(10, 13); g.lineTo(10, -3); g.stroke(); }
      g.restore();
    });
    };
    const printed = new THREE.CanvasTexture(print), lidLook = new THREE.MeshPhysicalMaterial({ map: printed, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }), coat = document.createElement("canvas"), ink = coat.getContext("2d"), coated = new THREE.CanvasTexture(coat);
    coat.width = 1024; coat.height = 128; coated.colorSpace = printed.colorSpace = THREE.SRGBColorSpace; printed.anisotropy = coated.anisotropy = 8; shell.map = coated; shell.color.set(0xffffff);
    const lid = put(new THREE.CircleGeometry(0.835, 96), lidLook, 0, high + 0.004, 0);
    lid.rotation.set(-Math.PI / 2, 0, Math.PI);
    put(turned([[0.864, high - 0.004], [0.858, high + 0.007, 0.003], [0.836, high + 0.007, 0.003], [0.836, high - 0.01]], 96), light, 0, 0, 0, body, false);      // the line of light
    // The turret, which looks around: a cap on a slit, and in the slit something that turns
    put(turned([[0.29, high], [0.27, high + 0.022, 0.012], [0.25, high + 0.026]], 64), shell);
    put(new THREE.CylinderGeometry(0.2, 0.2, 0.075, 48), window_, 0, high + 0.055, 0);
    const looker = put(new THREE.BoxGeometry(0.1, 0.05, 0.405), light, 0, high + 0.057, 0, body, false);
    looker.scale.set(0.22, 0.45, 1);
    put(turned([[0, high + 0.09], [0.25, high + 0.09, 0.01], [0.25, high + 0.115, 0.02], [0.2, high + 0.145, 0.03], [0, high + 0.145]], 64), shell);
    put(turned([[0.19, high + 0.1455], [0.18, high + 0.148, 0.002], [0.17, high + 0.1455]], 64), metal);
    // At the back: the air goes out through a row of small holes
    for (let i = -9; i <= 9; i++) put(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 8), dark, Math.sin(Math.PI + i * 0.052) * (R - 0.004), high - 0.075, Math.cos(Math.PI + i * 0.052) * (R - 0.004), body, false).rotation.set(Math.PI / 2, 0, -i * 0.052);

    // ── The bin: what was picked up lies in it in layers, the first at the bottom ──
    const inner = 0.66, outer = R - 0.03, floor = 0.205, roof = high - 0.11, sides = 40, art = document.createElement("canvas"), a = art.getContext("2d");
    art.width = 512; art.height = 128;
    const strata = new THREE.CanvasTexture(art);
    strata.colorSpace = THREE.SRGBColorSpace; strata.anisotropy = 4;
    put(turned([[inner - 0.02, floor], [inner - 0.02, roof]], 40, Math.PI - BACK / 2, BACK), dark, 0, 0, 0, body, false).material.side = THREE.DoubleSide;
    put(turned([[inner - 0.02, floor - 0.002], [outer, floor - 0.002]], 40, Math.PI - BACK / 2, BACK), dark, 0, 0, 0, body, false);
    const wall = new THREE.CylinderGeometry(outer, outer, 1, sides, 1, true, Math.PI - BACK / 2 + 0.02, BACK - 0.04), top = new THREE.RingGeometry(inner, outer, sides, 4, 0, BACK - 0.04);
    const heap = new THREE.Group(), front = put(wall, new THREE.MeshStandardMaterial({ map: strata, roughness: 0.95 }), 0, 0, 0, heap, false), crown = put(top, new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 1, side: THREE.DoubleSide }), 0, 0, 0, heap, false);
    crown.rotation.set(-Math.PI / 2, 0, Math.PI / 2 - BACK / 2 + 0.02 + Math.PI);
    heap.visible = false;
    body.add(heap);
    const layers = [], bumps = [];
    for (let i = 0; i < 512; i++) bumps.push(Math.sin(i / 512 * TAU * 3 + 1) * 0.5 + Math.sin(i / 512 * TAU * 7 + 2.2) * 0.3 + Math.sin(i / 512 * TAU * 17) * 0.12);
    let held = 0, painted = -1;
    function paint() {
      painted = held;
      heap.visible = held > 0.004;
      if (!heap.visible) return;
      let from = 0;
      layers.forEach(function (layer, n) {
        const until = from + layer.much / held;
        a.fillStyle = "rgb(" + layer.colour.map(function (c) { return Math.round(255 * Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2)); }).join(",") + ")";
        a.beginPath(); a.moveTo(0, 128);
        for (let x = 0; x <= 512; x += 4) a.lineTo(x, 128 - from * 128 - (n ? bumps[(x * (1 + n % 3) + n * 91) % 512] * 5 : 0));
        a.lineTo(512, 0); a.lineTo(0, 0); a.closePath(); a.fill();
        from = until;
      });
      for (let i = 0; i < 900; i++) { a.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.13)"; a.fillRect(Math.random() * 512, Math.random() * 128, 1 + Math.random() * 3, 1 + Math.random() * 2); }
      strata.needsUpdate = true;
      const tall = Math.min(1, held) * (roof - floor);
      front.scale.y = tall; front.position.y = floor + tall / 2; crown.position.y = floor + tall;
      if (layers.length) crown.material.color.setRGB.apply(crown.material.color, layers[layers.length - 1].colour);
    }

    // ── Underneath: wheels, side brushes, the cutting deck ──
    const wheels = [-1, 1].map(function (side) {
      const arm = new THREE.Group(), wheel = new THREE.Group();
      arm.add(wheel); group.add(arm);
      const tyre = put(turned([[0.2, -0.09], [0.31, -0.09, 0.03], [0.335, -0.06, 0.02], [0.335, 0.06, 0.02], [0.31, 0.09, 0.03], [0.2, 0.09]], 40), rubber, 0, 0, 0, wheel);
      tyre.rotation.z = Math.PI / 2;
      for (let i = 0; i < 18; i++) { const lug = put(new THREE.BoxGeometry(0.165, 0.03, 0.036), rubber, 0, Math.cos(i / 18 * TAU) * 0.338, Math.sin(i / 18 * TAU) * 0.338, wheel, false); lug.rotation.set(i / 18 * TAU, i % 2 ? 0.42 : -0.42, 0); }      // it needs a tread on grass
      const hub = put(turned([[0.21, 0], [0.2, 0.06, 0.02], [0.1, 0.085, 0.02], [0, 0.075]], 40), shell, 0, 0, 0, wheel); hub.rotation.z = -side * Math.PI / 2;
      for (let i = 0; i < 5; i++) put(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12), dark, side * 0.075, Math.cos(i / 5 * TAU) * 0.13, Math.sin(i / 5 * TAU) * 0.13, wheel, false).rotation.z = Math.PI / 2;
      put(turned([[0.04, 0.07], [0.035, 0.09, 0.01], [0, 0.088]], 24), warm, 0, 0, 0, wheel, false).rotation.z = -side * Math.PI / 2;
      return { side: side, arm: arm, wheel: wheel };
    });
    const brushes = [-1, 1].map(function (side) {
      const brush = new THREE.Group();
      brush.position.set(side * 0.62, 0.07, 0.66); group.add(brush);
      put(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 24), warm, 0, 0.02, 0, brush, false);
      const hairs = [];
      for (let arm = 0; arm < 3; arm++) for (let i = 0; i < 26; i++) {      // three tufts of bristles that sweep towards the middle
        const turn = arm / 3 * TAU + (Math.random() - 0.5) * 0.24, far = 0.4 + Math.random() * 0.1, lean = side * (0.16 + Math.random() * 0.05);
        hairs.push(Math.sin(turn) * 0.05, 0.02, Math.cos(turn) * 0.05, Math.sin(turn + lean * 0.5) * far * 0.6, -0.02, Math.cos(turn + lean * 0.5) * far * 0.6, Math.sin(turn + lean * 0.5) * far * 0.6, -0.02, Math.cos(turn + lean * 0.5) * far * 0.6, Math.sin(turn + lean) * far, -0.055, Math.cos(turn + lean) * far);
      }
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(hairs, 3)), new THREE.LineBasicMaterial({ color: 0x3a3d42 }));
      brush.add(lines);
      return { side: side, group: brush };
    });
    const deck = new THREE.Group(), blades = new THREE.Group();
    group.add(deck);
    put(turned([[0.5, 0.075], [0.72, 0.075, 0.02], [0.8, 0.02, 0.03], [0.8, -0.03, 0.01], [0.76, -0.03]], 72), warm, 0, 0, 0, deck).material.side = THREE.DoubleSide;
    deck.add(blades);
    put(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 40), metal, 0, 0, 0, blades, false);
    for (let i = 0; i < 3; i++) { const blade = put(new THREE.BoxGeometry(0.1, 0.008, 0.34), metal, Math.sin(i / 3 * TAU) * 0.5, -0.01, Math.cos(i / 3 * TAU) * 0.5, blades, false); blade.rotation.y = i / 3 * TAU + 0.2; }

    // What it wears, and what the ground of a place asks for
    const looks = { shell: shell, dark: dark, black: new THREE.MeshPhysicalMaterial({ color: 0x15161a, roughness: 0.3, clearcoat: 0.6 }), white: new THREE.MeshPhysicalMaterial({ color: 0xfafaf6, roughness: 0.2, clearcoat: 0.8 }), rubber: rubber, metal: metal, warm: warm, light: light, glass: window_ };
    let extra = null, costume = null, ride = null, worn = "", kind = "vacuum"; const glow = new THREE.Color(0x7fe9ff);
    const drop = function (part) { if (!part) return; part.parent.remove(part); part.traverse(function (m) { if (m.geometry) m.geometry.dispose(); }); };
    let ground = o.mode === "mower" ? 1 : 0, wanted = ground, turn = 0, spin = 0, looked = 0, nod = 0, nodding = 0, roll = 0, rolling = 0, give = 0, blink = 2 + Math.random() * 3, time = 0;
    const ease = function (t) { return t * t * (3 - 2 * t); }, part = function (from, to) { return ease(Math.max(0, Math.min(1, (ground - from) / (to - from)))); };
    const robot = {
      group: group, body: body, light: light, glow: glow,
      get ride() { return ride; },
      wear: function (name, paint, shine) {
        const all = HOME.SKINS || {}, skin = all[name] || all.classic || { paint: "#f0eeea", light: "#7fe9ff", trim: "#ff7a1f" }, tone = paint || skin.paint, key = [name, tone, shine].join(); if (key === worn) return; worn = key;
        printLid(skin, tone); printed.needsUpdate = true; ink.globalAlpha = 1; ink.fillStyle = tone; ink.fillRect(0, 0, 1024, 128); if (skin.shell) skin.shell(ink, 1024, 128, tone); coated.needsUpdate = true;
        [shell, lidLook].forEach(function (look) { look.metalness = skin.metal || 0; look.roughness = skin.rough || 0.32; }); warm.color.set(skin.trim); warm.metalness = skin.metalTrim ? 0.9 : 0; warm.roughness = skin.metalTrim ? 0.28 : 0.4; glow.set(shine || skin.light);
        drop(extra); extra = skin.extra ? skin.extra(THREE, looks) : null; if (extra) body.add(extra);
      },
      dress: function (name) { drop(costume); costume = name && HOME.COSTUMES && HOME.COSTUMES[name] ? HOME.COSTUMES[name](THREE, looks) : null; if (costume) { costume.position.y += high + 0.145; body.add(costume); } },
      get held() { return held; },
      mode: function (name, now) {
        if (name !== kind) { if (ride) { drop(ride.under); drop(ride.on); } const make = HOME.RIDES && HOME.RIDES[name]; ride = make ? make(THREE, looks) : null; if (ride) { group.add(ride.under); body.add(ride.on); [ride.under, ride.on].forEach(function (part) { part.traverse(function (m) { if (m.isMesh && !m.material.transparent) m.castShadow = m.receiveShadow = true; }); }); } kind = name; }
        wanted = name === "mower" ? 1 : ride ? ride.wheels || 0 : 0; if (now) ground = wanted;
      },
      /** colour: [r, g, b] as light (linear); much: how much of the bin it fills. The same colour again makes the top layer higher. False when the bin is full. */
      fill: function (colour, much) {
        if (held >= 1) return false;
        const last = layers[layers.length - 1];
        if (last && Math.abs(last.colour[0] - colour[0]) + Math.abs(last.colour[1] - colour[1]) + Math.abs(last.colour[2] - colour[2]) < 0.06) last.much += much; else layers.push({ colour: colour.slice(), much: much });
        held = Math.min(1, held + much);
        if (Math.abs(held - painted) > 0.006) paint();
        return true;
      },
      empty: function () { const all = layers.splice(0); held = 0; paint(); return all; },
      step: function (dt, state) {
        time += dt;
        ground += Math.max(-dt / 1.4, Math.min(dt / 1.4, wanted - ground));
        const out = part(0, 0.45), up = part(0.3, 0.8), down = part(0.65, 1), work = state.work || 0;      // first the wheels come out, then they lift it, then the deck drops
        turn += state.speed * dt / (0.16 + 0.18 * out); spin += dt * (14 + 10 * work);
        wheels.forEach(function (one) {
          const size = 0.46 + 0.54 * out;
          one.arm.position.set(one.side * (0.58 + 0.42 * out), 0.342 * size, -0.12 * out);
          one.wheel.scale.setScalar(size); one.wheel.rotation.x = turn; one.arm.visible = !ride || !ride.own;
        });
        brushes.forEach(function (one) { const there = 1 - out; one.group.visible = there > 0.02 && (!ride || !!ride.brushes); one.group.scale.setScalar(Math.max(0.01, there)); one.group.rotation.y -= one.side * dt * (5 + 9 * work); }); robot.sweeps = out < 0.5 && (!ride || ride.brushes) ? 5 + 9 * work : 0;      // so the pieces run round with them
        deck.visible = down > 0.01 && kind === "mower"; if (ride) ride.step(dt, { speed: state.speed, steer: state.steer || 0, work: work, time: time, way: turn, aim: state.aim || 0 }); if (extra && extra.userData.step) extra.userData.step(time, state.speed); if (costume && costume.userData.step) costume.userData.step(time, state.speed); deck.position.y = 0.36 - 0.14 * down; blades.rotation.y = spin * 1.6 * down;
        // The body on its wheels: it nods when it brakes, leans in a bend, and shakes a little with its motor
        const speeding = (state.speed - (robot.before || 0)) / Math.max(dt, 0.004);
        robot.before = state.speed;
        for (let left = dt; left > 0; left -= 0.008) {
          const bit = Math.min(0.008, left);
          nodding += ((-speeding * 0.0042 - nod) * 190 - nodding * 13) * bit; nod += nodding * bit;
          rolling += (((state.steer || 0) * state.speed * 0.0075 - roll) * 190 - rolling * 13) * bit; roll += rolling * bit;
        }
        body.position.y = 0.17 * up + (ride && ride.lift || 0) + Math.sin(time * 71) * 0.0014 * work;
        body.rotation.set(Math.max(-0.09, Math.min(0.09, nod)), 0, Math.max(-0.08, Math.min(0.08, roll)));
        give += ((state.jolt || 0) - give) * Math.min(1, dt * 16);
        bumper.position.z = -0.035 * give;
        looked += dt * 5; looker.rotation.y = looked;
        blink -= dt;
        if (blink < -0.13) blink = 2.5 + Math.random() * 4;
        eyes.forEach(function (eye) { eye.scale.y = blink < 0 ? 0.12 : 1; eye.position.y = 0.262; });
      },
    };
    robot.wear("classic", "", ""); robot.step(0.001, { speed: 0 });
    return robot;
  };
})();
