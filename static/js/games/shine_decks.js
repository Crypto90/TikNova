/* The decks of Station Shine: eleven places on the station, a new one for every shift. Each has its own middle, its own
   furniture, its own dirt and light, and something of its own to play with. Five of them and all the makers they share are in this
   file, the other six in static/js/games/shine_decks_more.js, which has to be loaded first. The game itself (static/js/games/shine.js) knows
   nothing about them but this: SHINE_DECKS(d) returns { order, looks, build(key) }, and build() puts a deck into d.place and returns
     step(now, dt, seconds)   once a frame: everything on it that moves
     slice(n, clean)          one of the sixteen parts of the deck has come clean, or has got dirty again
     glad(ms)                 something good has happened: whoever lives here is glad for a while

   What d gives: THREE, R (metres to the rim), HEART (how high the station's heart hangs over the middle of every deck), the makers
   put, block, turned, solid, texture, paint and dice, the materials (look), and
     firmly(x, z, r)          stands firm and is round            wall(x, z, hx, hz, turn)   stands firm and is square
     loose(mesh, body)        a real body: { ball: r } | { drum: [r, h] } | { rod: [r, h] } | { box: [x, y, z] }, with mass, sound, damp
     corner(x, z, colour)     a place the one warm lamp may light
     game()                   what goes on: rider, waves, wind, wild, share, loose
   Nothing that stands may be driven through: whatever is put down is registered as big as it looks. Around the start (60 degrees,
   a third of the way out) and in front of the airlock (270 degrees, at the rim) every deck stays free, and so does a lane all
   along the rim that is wide enough for the pod (beside): the streamer wants to drive around behind everything. */
(function () {
  "use strict";
  const TAU = Math.PI * 2, ORDER = ["observatory", "lagoon", "cargo", "candy", "reactor", "biodome", "ice", "music", "zen", "mine", "arcade"];      // the tour: what comes after each other should look as different as it can
  // How a deck looks: its dirt (on the floor, in the air), its light, the lines of light and the colours of what stands on it, the
  // colours its floor pictures may have, and the key its brushes sing in (1: C, a twelfth root of two more for every half tone).
  const LOOKS = {
    observatory: { dust: 0xb9addb, grain: [0.95, 0.92, 1], hemi: [0x8fa8ff, 0x241640, 0.55], sun: [0xffe6c8, 2.5], line: 0x38e8ff, warm: 0xffa63d, shell: 0xeef2ff, accent: 0xff7a1a, second: 0x1f9fc4, metal: 0x263062, glass: ["#2b3b80", "#1a2660", "#111a45"], dome: 0x5f8fff, motes: 0xcfd8ff, heart: 0x4fd8ff, key: 1,
      inks: [["#ffd27a", "#6fe3ff", "#fff3d6"], ["#7ee8ff", "#b69cff", "#ffd9f3"], ["#ff9fc4", "#ffd98a", "#fff1e0"]] },
    biodome: { dust: 0xffd78a, grain: [1, 0.86, 0.42], hemi: [0xffeef0, 0x3a2f22, 0.62], sun: [0xffe9cf, 2.5], line: 0x6dffb4, warm: 0xffd166, shell: 0xfaf4e6, accent: 0xe37a48, second: 0x37a878, metal: 0x2d4a45, glass: ["#1f5a50", "#14403c", "#0c2a2c"], dome: 0x7fffc0, motes: 0xfff2a8, heart: 0x8dffc0, key: 1.122,
      inks: [["#8dffb0", "#ffe08a", "#f4ffe0"], ["#ffb3c8", "#a5ffcf", "#fff6da"], ["#ffd36b", "#7dffd8", "#ffffff"]] },
    cargo: { dust: 0xd18a55, grain: [1, 0.70, 0.45], hemi: [0xaebcff, 0x2a1a10, 0.5], sun: [0xffd0a0, 2.5], line: 0xffb84a, warm: 0xff7038, shell: 0xe6e9f2, accent: 0xffb516, second: 0x3b7ddd, metal: 0x3a4058, glass: ["#3a4668", "#262f4c", "#191f36"], dome: 0xffc080, motes: 0xffdcb8, heart: 0x4fc0ff, key: 0.891,
      inks: [["#ffc34d", "#8fc7ff", "#fff2d0"], ["#ff9a5a", "#ffe27a", "#ffffff"], ["#7fd0ff", "#ffb84a", "#eef6ff"]] },
    reactor: { dust: 0xa88c9e, grain: [0.90, 0.78, 0.84], hemi: [0x74a4ff, 0x33101c, 0.5], sun: [0xffc4a8, 2.1], line: 0x2ef2c8, warm: 0xff5a36, shell: 0xdfe4ee, accent: 0xe0364e, second: 0x1fb3a2, metal: 0x2b2f45, glass: ["#3b2447", "#271836", "#170f26"], dome: 0xff7a8c, motes: 0xffb09a, heart: 0x59ffe0, key: 0.841,
      inks: [["#5cffe0", "#ff7a8a", "#ffe9e0"], ["#ff9a5c", "#66f0ff", "#ffffff"], ["#ff6f91", "#ffd36b", "#fff0f0"]] },
    arcade: { dust: 0xf2bcdc, grain: [1, 0.78, 0.93], hemi: [0xb8a0ff, 0x2a0f48, 0.6], sun: [0xffdcf4, 2.2], line: 0xff56dc, warm: 0x52e4ff, shell: 0xf6f0ff, accent: 0x8b5cf6, second: 0xffc928, metal: 0x33246a, glass: ["#46288c", "#2e1a68", "#1c1146"], dome: 0xc080ff, motes: 0xffc8f4, heart: 0xff7ae6, key: 1.189,
      inks: [["#ff6be0", "#5ce8ff", "#fff27a"], ["#ffe14d", "#ff7ac8", "#ffffff"], ["#7dffb0", "#ff70e0", "#fff6b0"]] },
  };

  Object.assign(LOOKS, window.SHINE_MORE.looks);

  window.SHINE_DECKS = function (d) {
    const THREE = d.THREE, R = d.R, HEART = d.HEART, put = d.put, block = d.block, turned = d.turned, solid = d.solid, look = d.look, place = d.place, upright = new THREE.Vector3(0, 1, 0);
    let stood = [];                                               // the round things that stand on the deck being built
    const firmly = function (x, z, r) { stood.push([x, z, r]); d.firmly(x, z, r); }, clear = function (x, z, r) { return stood.every(function (one) { return Math.hypot(one[0] - x, one[1] - z) > one[2] + r; }); };
    const SHELL = look.shell, METAL = look.metal, DARK = look.dark, ACCENT = look.accent, SECOND = look.second, LINE = look.line, WARM = look.warm;
    const at = function (turn, far) { return { x: Math.cos(turn) * far, z: Math.sin(turn) * far }; };
    const inner = function (far, half) { return Math.min(far, R - 3.35 - half); };      // how far out something may stand that reaches half metres further towards the rim, so that the pod fits between the two
    const beside = function (turn, far, half) { return at(turn, inner(far, half)); };
    const glows = function (colour, much) { return new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(much || 1) }); };
    const airy = function (colour, opacity) { return new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }); };
    /** A tube, or a piece of a ring, with its ends closed: a beam nobody looks into. only: 1 for its beginning, -1 for its end; without it both. */
    const shut = function (shape, only) {
      const S = shape.parameters.radialSegments, N = shape.parameters.tubularSegments, torus = shape.type === "TorusGeometry", p = shape.attributes.position, parts = [shape]; if (!P3.geometry) return shape;
      [1, -1].forEach(function (way) {
        if (only && way !== only) return; const spots = [0, 0, 0], uv = [0.5, 0.5], index = [];
        for (let i = 0; i <= S; i++) { const from = torus ? i * (N + 1) + (way > 0 ? 0 : N) : (way > 0 ? 0 : N * (S + 1)) + i; ["getX", "getY", "getZ"].forEach(function (get, k) { const v = p[get](from); spots.push(v); if (i) spots[k] += v / S; }); uv.push(0.5 + 0.5 * Math.cos(i / S * TAU), 0.5 + 0.5 * Math.sin(i / S * TAU)); if (i) index.push(way > 0 ? i : i + 1, way > 0 ? i + 1 : i, 0); }
        const end = new THREE.BufferGeometry(); end.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3)); end.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); end.setIndex(index); end.computeVertexNormals(); parts.push(end);
      });
      return P3.geometry.mergeGeometries(parts);
    };
    let fixed = null, moves = [], sliced = [], gladden = [], stalks = [], roll = d.dice(1);      // of the deck that is being built: what never moves, what does, and who wants to know
    /** A piece of a ring with round edges, lying around the middle of its group: a desk, a trough. */
    const bow = function (from, to, half, high) {
      const shape = new THREE.Shape(); shape.absarc(0, 0, to, -half, half, false); shape.absarc(0, 0, from, half, -half, true); shape.closePath();
      return new THREE.ExtrudeGeometry(shape, { depth: high - 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3, curveSegments: 28 }).rotateX(Math.PI / 2).translate(0, high - 0.05, 0);
    };
    /** Something that begins to shine when its part of the deck is clean (turn: where it stands), from low to high, and breathes a little. */
    const wakes = function (turn, live, low, high, n) {
      const part = Math.floor(((turn - 0.196) / TAU * 16 % 16 + 16) % 16);
      let on = 0, much = 0, flash = 0;
      sliced.push(function (which, clean) { if (which !== part) return; if (clean && !on) flash = 1; on = clean ? 1 : 0; });
      moves.push(function (now, dt, seconds, game) { much += (on - much) * Math.min(1, dt * 1.8); flash *= Math.exp(-dt * 1.4); live.emissiveIntensity = low + (high - low) * much * (0.88 + 0.12 * Math.sin(seconds * 1.6 + n * 1.3)) + high * (0.9 * flash + 0.5 * game.wild * (0.5 + 0.5 * Math.sin(seconds * 6 + n))); });
    };
    /** Loose, made of a few parts [shape, material, height, turn about x]. */
    const loosely = function (parts, x, y, z, turn, body) {
      const group = new THREE.Group();
      parts.forEach(function (part) { const mesh = put(group, part[0], part[1], 0, part[2] || 0, 0); if (part[3]) mesh.rotation.x = part[3]; });
      group.position.set(x, y, z); group.rotation.y = turn || 0;
      P3.weld(THREE, group);
      place.add(group);
      d.loose(group, body);
      return group;
    };

    // ── What several decks have ───────────────────────────────────────────
    const bulbLook = new THREE.MeshBasicMaterial({ color: 0xffffff });
    bulbLook.onBeforeCompile = function (shader) {                // a lamp of milky glass: bright in its middle, deeper in colour at its edge
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRound;").replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvRound = normalize(normalMatrix * mat3(instanceMatrix) * normal);");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vRound;").replace("#include <opaque_fragment>", "float middle = clamp(normalize(vRound).z, 0.0, 1.0); outgoingLight = outgoingLight * (0.34 + 0.66 * middle) + vec3(0.9) * pow(middle, 5.0);\n#include <opaque_fragment>");
    };
    /** One stalk with a lamp on it, for swaying(). */
    const stalk = function (x, y, z, tall, lean, much, colour) { stalks.push({ x: x, y: y, z: z, tall: tall, restX: Math.cos(lean) * much, restZ: Math.sin(lean) * much, bendX: P3.Spring(34, 1.5), bendZ: P3.Spring(30, 1.5), colour: new THREE.Color(colour), rung: 0 }); };
    /** All stalks of the deck, drawn in two strokes. Every one is a spring: what moves the air bends it, and a lamp that is brushed rings softly. */
    const swaying = function () {
      const all = stalks, stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.034, 1, 7).translate(0, 0.5, 0), solid(0x1d8a63, 0.5), all.length), blooms = new THREE.InstancedMesh(new THREE.SphereGeometry(0.115, 16, 12), bulbLook, all.length), joint = new THREE.Object3D(), lie = new THREE.Vector3();
      stalks = [];
      stems.frustumCulled = blooms.frustumCulled = false;
      all.forEach(function (one, n) { blooms.setColorAt(n, one.colour.clone().multiplyScalar(1.6)); });      // these glow by themselves, also when the power is cut
      place.add(stems, blooms);
      moves.push(function (now, dt, seconds, game) {
        const rider = game.rider, speed = Math.hypot(rider.vx, rider.vz);
        all.forEach(function (one, n) {
          const px = one.x - rider.x, pz = one.z - rider.z, near = Math.hypot(px, pz) || 1;
          let fx = 0.10 * Math.sin(seconds * 0.9 + n * 1.7 + one.x) + game.wind.x * 0.16, fz = 0.10 * Math.cos(seconds * 0.8 + n * 2.1) + game.wind.z * 0.16;
          if (near < 2.7) { const push = (1 - near / 2.7) * speed * 0.42; fx += px / near * push; fz += pz / near * push; if (push > 0.55 && now > one.rung) { one.rung = now + 1400 + Math.random() * 900; game.felt("chime", 1, one.x, one.z); SFX.sample("tick-" + (1 + n % 5), { gain: 0.16, rate: 2, wet: 0.5, pan: Math.max(-1, Math.min(1, px / 4)) }); } }
          game.waves.forEach(function (wave) { const dx = one.x - wave.x, dz = one.z - wave.z, away = Math.hypot(dx, dz) || 1; if (Math.abs(away - wave.done) < 1.2) { one.bendX.push(dx / away * 70 * dt); one.bendZ.push(dz / away * 70 * dt); } });
          lie.set(one.restX + Math.max(-1.2, Math.min(1.2, one.bendX.step(fx, dt))), 1, one.restZ + Math.max(-1.2, Math.min(1.2, one.bendZ.step(fz, dt)))).normalize();
          joint.position.set(one.x, one.y, one.z); joint.quaternion.setFromUnitVectors(upright, lie); joint.scale.set(1, one.tall, 1); joint.updateMatrix(); stems.setMatrixAt(n, joint.matrix);
          joint.position.addScaledVector(lie, one.tall); joint.scale.setScalar(1 + 0.08 * Math.sin(seconds * 1.4 + n)); joint.updateMatrix(); blooms.setMatrixAt(n, joint.matrix);
        });
        stems.instanceMatrix.needsUpdate = blooms.instanceMatrix.needsUpdate = true;
      });
    };
    const leafShape = new THREE.SphereGeometry(0.5, 14, 10), bulbs = [0xff5fd2, 0x5fe6ff, 0xb6ff5f];
    const planter = function (x, z, n) {
      const leaf = solid(0x147a5c, 0.42, 0.05);
      put(fixed, turned([[0.0, 0], [0.60, 0], [0.74, 0.08], [0.92, 0.42], [0.97, 0.72], [0.90, 0.80], [0.80, 0.74], [0.0, 0.74]], 40), SHELL, x, 0, z);
      put(fixed, new THREE.TorusGeometry(0.945, 0.03, 8, 48), n % 2 ? LINE : WARM, x, 0.56, z, false).rotation.x = Math.PI / 2;
      put(fixed, new THREE.CylinderGeometry(0.8, 0.8, 0.05, 28), solid(0x2b1c2e, 1), x, 0.74, z, false);
      for (let k = 0; k < 11; k++) {
        const way = k * 2.4 + n, out = 0.2 + (k % 3) * 0.17, blade = put(fixed, leafShape, leaf, x + Math.cos(way) * out, 0.88 + (2 - k % 3) * 0.12, z + Math.sin(way) * out);
        blade.scale.set(1.0, 0.14, 0.34); blade.rotation.set(0, -way, 0.5 - (k % 3) * 0.3, "YXZ");
      }
      for (let k = 0; k < 5; k++) stalk(x + Math.cos(k * 1.26 + n) * 0.24, 0.74, z + Math.sin(k * 1.26 + n) * 0.24, 0.95 + (k * 3 % 5) * 0.2, k * 1.26 + n, 0.2, bulbs[(k + n) % 3]);
      firmly(x, z, 1.0);
    };
    /** A little robot of the station: an egg with a dark face and two eyes of light. It works, looks up when the pod comes by, and is glad when the deck gets clean.
        Some decks dress it: a "chef" has a tall hat, a "miner" a helmet with a lamp, and a "penguin" is a penguin. */
    const night = solid(0x232c4a, 0.45), carrot = solid(0xff9330, 0.5), linen = solid(0xffffff, 0.75);
    const helperBot = function (x, z, home, n, dress) {
      const group = new THREE.Group(), figure = new THREE.Group(), head = new THREE.Group(), trim = n % 2 ? SECOND : ACCENT, bird = dress === "penguin", coat = bird ? night : SHELL;
      put(figure, turned([[0, 0.12], [0.2, 0.14], [0.36, 0.3], [0.4, 0.55], [0.34, 0.78], [0.16, 0.9], [0, 0.92]], 28), coat, 0, 0, 0);
      if (bird) { put(figure, new THREE.SphereGeometry(0.36, 24, 18), linen, 0, 0.5, 0.075, false).scale.set(0.9, 1.05, 1); [-0.15, 0.15].forEach(function (side) { put(figure, new THREE.SphereGeometry(0.12, 14, 10), carrot, side, 0.08, 0.14, false).scale.set(0.9, 0.35, 1.5); }); }
      else put(figure, new THREE.TorusGeometry(0.395, 0.03, 8, 36), trim, 0, 0.52, 0, false).rotation.x = Math.PI / 2;
      if (dress === "chef") { put(figure, new THREE.SphereGeometry(0.36, 24, 18), linen, 0, 0.5, 0.07, false).scale.set(0.8, 0.9, 1); [0.42, 0.56, 0.7].forEach(function (high) { put(figure, new THREE.SphereGeometry(0.026, 8, 6), trim, 0, high, 0.415 - Math.abs(high - 0.52) * 0.25, false); }); }
      put(head, new THREE.SphereGeometry(0.34, 28, 20), coat, 0, 0, 0).scale.set(1.08, 0.86, 1);
      if (bird) { [-0.12, 0.12].forEach(function (side) { put(head, new THREE.SphereGeometry(0.19, 20, 14), linen, side, 0.0, 0.17, false).scale.set(0.95, 1.05, 0.95); }); put(head, new THREE.ConeGeometry(0.085, 0.2, 14).rotateX(Math.PI / 2), carrot, 0, -0.07, 0.42, false).scale.set(1.2, 0.65, 1); }
      else put(head, new THREE.SphereGeometry(0.3, 24, 16), solid(0x070b1c, 0.08, 0.3), 0, 0.0, 0.085, false).scale.set(1.02, 0.74, 0.96);
      if (dress === "chef") { put(head, new THREE.CylinderGeometry(0.21, 0.2, 0.2, 24), linen, 0, 0.33, 0); [[0, 0.12], [2.1, 0.12], [4.2, 0.12], [0, 0]].forEach(function (p) { put(head, new THREE.SphereGeometry(0.17, 18, 12), linen, Math.cos(p[0]) * p[1], 0.48, Math.sin(p[0]) * p[1]); }); }
      else if (dress === "miner") { put(head, new THREE.SphereGeometry(0.37, 28, 14, 0, TAU, 0, Math.PI / 2), ACCENT, 0, 0.09, -0.01).scale.y = 0.78; put(head, new THREE.CylinderGeometry(0.42, 0.42, 0.03, 32), ACCENT, 0, 0.1, 0.03); put(head, new THREE.CylinderGeometry(0.075, 0.09, 0.09, 16).rotateX(Math.PI / 2), METAL, 0, 0.24, 0.32, false); put(head, new THREE.SphereGeometry(0.06, 14, 10), glows(0xffe9b0, 2), 0, 0.24, 0.37, false); }
      else if (!bird) { put(head, new THREE.CylinderGeometry(0.012, 0.016, 0.2, 6), METAL, 0, 0.36, 0, false); put(head, new THREE.SphereGeometry(0.045, 12, 8), trim, 0, 0.47, 0, false); }
      P3.weld(THREE, figure); P3.weld(THREE, head);
      const eyes = [-0.11, 0.11].map(function (side) { return put(head, new THREE.CapsuleGeometry(bird ? 0.036 : 0.032, 0.055, 4, 10), bird ? solid(0x0b0f1c, 0.1) : glows(0x7ff0ff, 1.4), side, bird ? 0.05 : 0.015, bird ? 0.345 : 0.365, false); });
      const arms = [-1, 1].map(function (way) { const arm = new THREE.Group(); arm.position.set(way * 0.4, 0.66, 0.02); const upper = put(arm, new THREE.CapsuleGeometry(0.06, 0.3, 4, 10), coat, way * 0.02, -0.17, 0.06); upper.rotation.x = -0.4; if (bird) { upper.scale.set(0.45, 1.05, 2.1); arm.position.x = way * 0.37; arm.rotation.z = way * 0.22; } else put(arm, new THREE.SphereGeometry(0.075, 12, 10), trim, way * 0.02, -0.34, 0.14, false); figure.add(arm); return arm; });
      head.position.y = 1.14; figure.add(head); group.add(figure);
      put(group, new THREE.RingGeometry(0.2, 0.34, 32), new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }), 0, 0.03, 0, false).rotation.x = -Math.PI / 2;
      group.traverse(function (part) { part.receiveShadow = false; });
      group.position.set(x, 0, z); group.rotation.y = home;
      place.add(group); firmly(x, z, 0.5);
      let glad = 0, blink = 2000 + n * 1700;
      const hop = P3.Spring(90, 7);
      gladden.push(function (ms) { glad = performance.now() + ms; });
      moves.push(function (now, dt, seconds, game) {              // it works, looks up when the pod comes by, blinks, and jumps for joy when a part of the deck shines
        const dx = game.rider.x - x, dz = game.rider.z - z, near = Math.hypot(dx, dz), happy = now < glad, sees = near < 7 || happy, goal = sees ? Math.atan2(dx, dz) : home + 0.5 * Math.sin(seconds * 0.35 + n * 2), off = goal - group.rotation.y;
        group.rotation.y += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 3);
        head.rotation.y = 0.25 * Math.sin(seconds * 0.7 + n); head.rotation.x = sees ? -0.05 : 0.22 + 0.06 * Math.sin(seconds * 2.1 + n);
        if (happy && hop.at < 0.02 && hop.speed < 0.5) hop.push(3.4);
        figure.position.y = 0.05 + 0.03 * Math.sin(seconds * 1.7 + n) + Math.max(0, hop.step(0, dt));
        const up = happy ? 2.5 : sees && near < 4.5 && n % 2 === 0 ? 2.1 + 0.4 * Math.sin(seconds * 9) : 0.75 + 0.18 * Math.sin(seconds * 7 + n);
        arms.forEach(function (arm, k) { const lift = happy || !sees || k === 0 ? up : 0.1; arm.rotation.x += (-lift - arm.rotation.x) * Math.min(1, dt * 7); });
        if (now > blink) blink = now + 1800 + Math.random() * 4200;
        const shut = blink - now < 120 ? 0.12 : happy ? 0.55 : 1; eyes.forEach(function (eye) { eye.scale.y += (shut - eye.scale.y) * Math.min(1, dt * 24); });
      });
    };
    /** Three seats in a row, open to the middle of the deck. */
    const seats = function (turn, far, colour) {
      const spot = beside(turn, far, 0.75), facing = Math.atan2(-Math.cos(turn), -Math.sin(turn)), egg = turned([[0.3, 0.34], [0.5, 0.42], [0.62, 0.62], [0.645, 0.86], [0.6, 1.1], [0.47, 1.3], [0.28, 1.42], [0.0, 1.46]], 30);
      const hollow = new THREE.LatheGeometry(egg.parameters.points, 26, Math.PI * 0.33, Math.PI * 1.34), foot = turned([[0, 0], [0.42, 0], [0.42, 0.05], [0.12, 0.1], [0.09, 0.36], [0.3, 0.42], [0, 0.42]], 24), cushion = block(0.78, 0.2, 0.72, 0.1), backrest = block(0.66, 0.5, 0.16, 0.08);
      [-1.36, 0, 1.36].forEach(function (off) {
        const seat = new THREE.Group();
        seat.position.set(spot.x - Math.sin(turn) * off, 0, spot.z + Math.cos(turn) * off); seat.rotation.y = facing;
        put(seat, hollow, look.shellBoth, 0, 0, 0); put(seat, foot, METAL, 0, 0, 0);
        put(seat, cushion, colour, 0, 0.55, 0.04); put(seat, backrest, colour, 0, 0.92, -0.36).rotation.x = -0.18;
        fixed.add(seat);
        firmly(seat.position.x, seat.position.z, 0.66);
      });
      d.corner(spot.x * 0.9, spot.z * 0.9, 0xffc08a);
    };
    const screenPicture = function (n) {
      return d.texture(d.paint(512, 128, function (g, w, h) {
        const roll = d.dice(n * 91 + 3), tints = ["#6fe3ff", "#ffd27a", "#9dffcf"];
        g.fillStyle = "#04122a"; g.fillRect(0, 0, w, h); g.strokeStyle = "rgba(111,227,255,.18)"; g.lineWidth = 1;
        for (let x = 0; x <= w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
        for (let part = 0; part < 4; part++) {
          const left = part * 128 + 10, tint = tints[(part + n) % 3]; g.strokeStyle = g.fillStyle = tint; g.lineWidth = 3;
          if ((part + n) % 3 === 0) { g.beginPath(); for (let x = 0; x <= 108; x += 4) { const y = h / 2 + Math.sin(x * 0.12 + n) * 22 * (0.5 + roll() * 0.6); if (x) g.lineTo(left + x, y); else g.moveTo(left, y); } g.stroke(); }
          else if ((part + n) % 3 === 1) for (let bar = 0; bar < 9; bar++) { const tall = 12 + roll() * 74; g.globalAlpha = 0.85; g.fillRect(left + bar * 12, h - 16 - tall, 7, tall); g.globalAlpha = 1; }
          else { [44, 30, 16].forEach(function (r) { g.beginPath(); g.arc(left + 54, h / 2, r, roll() * 6, roll() * 6 + 4); g.stroke(); }); g.beginPath(); g.arc(left + 54, h / 2, 5, 0, TAU); g.fill(); }
        }
      }));
    };
    /** A control desk near the rim: a curved console with a lit screen that floats over it, and a little robot at work. */
    const desk = function (turn, n) {
      const spot = beside(turn, R * 0.86 - 1.6, 1.98), group = new THREE.Group();      // the middle of the ring the console is a piece of: its robot stands there
      group.position.set(spot.x, 0, spot.z); group.rotation.y = -turn;      // the console is on the side of the rim
      put(group, bow(1.36, 1.86, 1.12, 0.78), SHELL, 0, 0, 0); put(group, bow(1.26, 1.94, 1.16, 0.1), METAL, 0, 0.78, 0);
      put(group, new THREE.TorusGeometry(1.9, 0.025, 6, 40, 2.2), n % 2 ? WARM : LINE, 0, 0.44, 0, false).rotation.set(-Math.PI / 2, 0, -1.1);
      fixed.add(group);
      const screen = put(place, new THREE.CylinderGeometry(1.72, 1.62, 0.72, 40, 1, true, Math.PI / 2 - 0.95, 1.9), new THREE.MeshBasicMaterial({ map: screenPicture(n), transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), spot.x, 1.45, spot.z, false);
      screen.rotation.y = -turn;
      for (let k = -2; k <= 2; k++) firmly(spot.x + Math.cos(turn + k * 0.5) * 1.6, spot.z + Math.sin(turn + k * 0.5) * 1.6, 0.36);
      helperBot(spot.x, spot.z, -turn + Math.PI / 2, n);
      d.corner(spot.x * 1.02, spot.z * 1.02, 0x7fdcff);
    };
    const drumShape = turned([[0, -0.6], [0.4, -0.6], [0.5, -0.5], [0.5, -0.32], [0.46, -0.28], [0.46, 0.28], [0.5, 0.32], [0.5, 0.5], [0.4, 0.6], [0, 0.6]], 30), bandShape = new THREE.CylinderGeometry(0.468, 0.468, 0.5, 30, 1, true), ringShape = new THREE.TorusGeometry(0.47, 0.025, 6, 32);
    const drum = function (x, z, colour, n) { loosely([[drumShape, SHELL], [bandShape, colour], [ringShape, n % 2 ? WARM : LINE, 0.3, Math.PI / 2]], x, 0.6, z, n, { drum: [0.5, 1.2], mass: 5, sound: "bump-", damp: 0.22 }); };
    const canShape = turned([[0, -0.3], [0.2, -0.3], [0.25, -0.24], [0.25, 0.2], [0.17, 0.3], [0, 0.3]], 20), canBand = new THREE.CylinderGeometry(0.256, 0.256, 0.2, 20, 1, true);
    const pyramid = function (turn, far) {                        // ten canisters, piled up to be knocked over
      const spot = at(turn, far);
      [4, 3, 2, 1].forEach(function (row, level) { for (let n = 0; n < row; n++) { const off = (n - (row - 1) / 2) * 0.53; loosely([[canShape, SHELL], [canBand, [ACCENT, SECOND, ACCENT, WARM][level], -0.03]], spot.x - Math.sin(turn) * off, 0.3 + level * 0.602, spot.z + Math.cos(turn) * off, n, { drum: [0.25, 0.6], mass: 0.9, sound: "pin-", damp: 0.2 }); } });
    };
    const crate = function (x, y, z, turn, size, colour) { loosely([[block(size, size * 0.82, size, size * 0.12), SHELL], [block(size * 1.04, size * 0.09, size * 1.04, 0.04), colour, size * 0.22], [block(size * 1.04, size * 0.09, size * 1.04, 0.04), METAL, -size * 0.22]], x, y, z, turn, { box: [size / 2, size * 0.41, size / 2], mass: 9 * size * size * size, sound: "bump-", damp: 0.28 }); };
    const ballColours = [0x38e8ff, 0xffa63d, 0xff5fd2, 0xb6ff5f, 0xffffff];
    const glassBall = function (x, z, colour, r) {
      const mesh = put(place, new THREE.SphereGeometry(r, 28, 18), solid(0xf4f7ff, 0.08, 0.25), x, r, z);
      put(mesh, new THREE.TorusGeometry(r * 1.012, r * 0.083, 8, 32), solid(0x111111, 0.4, 0, colour, 1.3), 0, 0, 0, false).rotation.x = Math.PI / 2;
      put(mesh, new THREE.TorusGeometry(r * 1.012, r * 0.048, 8, 32), solid(0x111111, 0.4, 0, colour, 0.9), 0, 0, 0, false);
      d.loose(mesh, { ball: r, mass: 40 * r * r * r, sound: "glass-", damp: 0.12 });
    };
    const pins = function (turn, far, rows, colour) {             // pins in a triangle, waiting to be bowled over
      const white = solid(0xf4f7ff, 0.3, 0.1), stripe = solid(0x111111, 0.4, 0, colour, 1.8), profile = turned([[0, -0.4], [0.12, -0.4], [0.19, -0.2], [0.18, -0.05], [0.09, 0.2], [0.08, 0.28], [0.125, 0.4], [0.1, 0.5], [0, 0.54]], 20);
      for (let row = 0; row < rows; row++) for (let n = 0; n <= row; n++) {
        const out = far + row * 0.55, side = (n - row / 2) * 0.6, spot = at(turn, out);
        loosely([[profile, white], [new THREE.TorusGeometry(0.098, 0.022, 8, 20), stripe, 0.19, Math.PI / 2]], spot.x - Math.sin(turn) * side, 0.4, spot.z + Math.cos(turn) * side, 0, { drum: [0.17, 0.8, 0.11], mass: 1.1, sound: "pin-", damp: 0.25 });
      }
    };
    /** A pedestal under the station's heart, with a line of light around it. */
    const pedestal = function (wide) {
      const k = wide / 2;
      put(fixed, turned([[0, 0], [2.0 * k, 0], [2.0 * k, 0.14], [1.82 * k, 0.26], [1.74 * k, 0.5], [1.52 * k, 0.56], [1.1 * k, 0.5], [0, 0.5]], 56), METAL, 0, 0, 0);
      put(fixed, new THREE.TorusGeometry(1.78 * k, 0.05, 8, 72), LINE, 0, 0.36, 0, false).rotation.x = Math.PI / 2;
      for (let n = 0; n < 8; n++) { const turn = n / 8 * TAU + 0.2; put(fixed, new THREE.CapsuleGeometry(0.05, 0.22, 4, 8), WARM, Math.cos(turn) * 1.3 * k, 0.56, Math.sin(turn) * 1.3 * k, false).rotation.set(0, -turn, Math.PI / 2); }
      firmly(0, 0, wide + 0.05);
    };

    /** Bumpers: whatever touches one is thrown off again. draw(group, ring, n) makes the look of number n; sound: what they ring with. */
    const bumpers = function (places, draw, sound) {
      const all = places.map(function (spec, n) {
        const spot = beside(spec[0], spec[1] * R, 0.86), colour = new THREE.Color().setHSL(n / places.length, 0.85, 0.6), ring = solid(0x111118, 0.4, 0, colour.getHex(), 1.2), head = new THREE.Group();
        put(fixed, turned([[0, 0], [0.82, 0], [0.84, 0.1], [0.6, 0.18], [0.56, 0.5], [0, 0.5]], 40), METAL, spot.x, 0, spot.z);
        draw(head, ring, n);
        head.position.set(spot.x, 0, spot.z); place.add(head); firmly(spot.x, spot.z, 0.86);
        return { x: spot.x, z: spot.z, head: head, ring: ring, spring: P3.Spring(420, 13), hot: 0, last: 0, tone: n };
      });
      moves.push(function (now, dt, seconds, game) {
        all.forEach(function (one) {
          const kicked = function (hard) { one.hot = 1; one.spring.push(2.6); if (now - one.last > 120) { one.last = now; game.felt(sound === "chord-" ? "drum" : "spring", Math.min(1.2, 0.4 + hard * 0.2), one.x, one.z); SFX.sample(sound + (1 + one.tone % 3), { gain: Math.min(0.9, 0.4 + hard * 0.1), rate: 0.8 + one.tone % 8 * 0.09, wet: 0.35 }); } };
          game.loose.forEach(function (item) {
            const dx = item.body.position.x - one.x, dz = item.body.position.z - one.z, far = Math.hypot(dx, dz);
            if (far > 0.86 + item.reach + 0.07 || far < 0.01 || item.body.position.y > 1.3) return;
            const speed = Math.hypot(item.body.velocity.x, item.body.velocity.z), into = -(item.body.velocity.x * dx + item.body.velocity.z * dz) / far;
            if (speed < 0.6 || into < -1.5) return;
            item.body.wakeUp(); item.body.velocity.x = dx / far * (3.5 + speed * 0.7); item.body.velocity.z = dz / far * (3.5 + speed * 0.7); item.body.velocity.y += 0.8; kicked(speed);
          });
          if (now - one.last > 450 && game.podOver(one.x, one.z, 0.95)) { const dx = game.rider.x - one.x, dz = game.rider.z - one.z, far = Math.hypot(dx, dz) || 1; game.rider.vx += dx / far * 3.2; game.rider.vz += dz / far * 3.2; game.rider.jolt = Math.max(game.rider.jolt, 0.6); kicked(4); }
          one.hot *= Math.exp(-dt * 3.4);
          const out = one.spring.step(0, dt); one.head.scale.set(1 + out * 0.9, 1 - out * 0.7, 1 + out * 0.9);
          one.ring.emissiveIntensity = 0.9 + 0.25 * Math.sin(seconds * 2 + one.tone) + 3.2 * one.hot + 1.2 * game.wild;
        });
      });
    };
    const spun = new THREE.Quaternion(), turnY = function (angle) { return spun.setFromAxisAngle(upright, angle); };
    const more = window.SHINE_MORE.build({ THREE: THREE, R: R, HEART: HEART, put: put, block: block, turned: turned, shut: shut, solid: solid, texture: d.texture, paint: d.paint, look: look, place: place, at: at, beside: beside, firmly: firmly, clear: clear, glows: glows, airy: airy, leafShape: leafShape, turnY: turnY,
      wall: d.wall, corner: d.corner, loosely: loosely, drum: drum, crate: crate, glassBall: glassBall, pedestal: pedestal, helperBot: helperBot, bumpers: bumpers, wakes: wakes, roll: function () { return roll(); }, still: function () { return fixed; },
      move: function (step) { moves.push(step); }, slice: function (tell) { sliced.push(tell); } });      // what the other six decks are built with

    // ── The decks ─────────────────────────────────────────────────────────
    const DECKS = {
      /** The observation deck: seats, planters, desks and a telescope under the stars. The heart hangs in an armillary of rings. */
      observatory: function () {
        pedestal(2.0);
        put(fixed, turned([[0.0, 0.5], [0.62, 0.5], [0.5, 0.66], [0.2, 0.8], [0.16, 1.0], [0.34, 1.14], [0, 1.14]], 32), METAL, 0, 0, 0);
        const cage = put(place, new THREE.IcosahedronGeometry(1.34, 1), new THREE.MeshBasicMaterial({ color: 0x9fe6ff, wireframe: true, transparent: true, opacity: 0.22, depthWrite: false }), 0, HEART, 0, false);
        const orbits = [[1.72, 0.5, 0xffa63d], [2.02, -0.9, 0xff5fd2]].map(function (spec) {
          const ring = new THREE.Group();
          ring.position.set(0, HEART, 0); ring.rotation.set(spec[1], 0, spec[1] * 0.6);
          put(ring, new THREE.TorusGeometry(spec[0], 0.022, 8, 96), new THREE.MeshBasicMaterial({ color: 0xaab6dc }), 0, 0, 0, false);      // not lit: the heart's lamp is so close that it would only flare
          put(ring, new THREE.SphereGeometry(0.1, 16, 12), solid(0x111111, 0.4, 0, spec[2], 2.4), spec[0], 0, 0, false);
          place.add(ring);
          return ring;
        });
        for (let n = 0; n < 6; n++) { const spot = at(n / 6 * TAU + 0.52, R * 0.52); planter(spot.x, spot.z, n); }
        [0, Math.PI, Math.PI / 2].forEach(function (turn, n) { seats(turn, R * 0.76, n % 2 ? ACCENT : SECOND); });
        [0.9, 2.4, 3.95].forEach(desk);
        const ghosts = [2.09, 5.24].map(function (turn, n) {      // two tables with a planet of light over them
          const spot = at(turn, R * 0.33), ghost = new THREE.Group(), tint = n ? 0xffc27a : 0x7fe3ff;
          put(fixed, turned([[0, 0], [0.62, 0], [0.62, 0.06], [0.3, 0.16], [0.24, 0.6], [0.5, 0.76], [0.98, 0.84], [1.0, 0.92], [0.94, 0.97], [0.8, 0.94], [0, 0.94]], 44), SHELL, spot.x, 0, spot.z); put(fixed, new THREE.CylinderGeometry(0.79, 0.79, 0.02, 40), DARK, spot.x, 0.95, spot.z, false);
          put(fixed, new THREE.TorusGeometry(0.8, 0.025, 6, 48), n ? WARM : LINE, spot.x, 0.965, spot.z, false).rotation.x = Math.PI / 2;
          ghost.position.set(spot.x, 1.62, spot.z);
          put(ghost, new THREE.SphereGeometry(0.4, 20, 14), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.5, wireframe: true, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0, 0, false); put(ghost, new THREE.SphereGeometry(0.385, 24, 16), airy(tint, 0.1), 0, 0, 0, false);
          put(ghost, new THREE.RingGeometry(0.5, 0.68, 48), airy(tint, 0.32), 0, 0, 0, false).rotation.set(1.25, 0.2, 0);
          put(place, new THREE.CylinderGeometry(0.62, 0.2, 0.62, 28, 1, true), airy(tint, 0.09), spot.x, 1.28, spot.z, false).renderOrder = 7;
          place.add(ghost); firmly(spot.x, spot.z, 1.0); d.corner(spot.x * 1.25, spot.z * 1.25, tint);
          return ghost;
        });
        const scope = beside(5.5, R * 0.8, 1.05), tube = new THREE.Group();      // a telescope that looks at the real planet
        put(fixed, turned([[0, 0], [1.05, 0], [1.05, 0.1], [0.8, 0.2], [0.34, 0.4], [0.28, 1.2], [0.42, 1.36], [0, 1.36]], 36), SHELL, scope.x, 0, scope.z);
        put(fixed, new THREE.TorusGeometry(0.92, 0.03, 6, 44), WARM, scope.x, 0.17, scope.z, false).rotation.x = Math.PI / 2;
        put(tube, turned([[0.0, -1.1], [0.2, -1.1], [0.24, -0.7], [0.4, -0.5], [0.42, 1.2], [0.5, 1.26], [0.5, 1.5], [0.44, 1.5], [0.4, 1.3], [0, 1.28]], 32), SHELL, 0, 0, 0);
        put(tube, new THREE.TorusGeometry(0.43, 0.05, 8, 36), ACCENT, 0, 0.55, 0, false).rotation.x = Math.PI / 2; put(tube, new THREE.TorusGeometry(0.415, 0.035, 8, 36), METAL, 0, -0.1, 0, false).rotation.x = Math.PI / 2;
        put(tube, new THREE.CircleGeometry(0.4, 28), solid(0x061026, 0.05, 0.6, 0x3a78ff, 0.5), 0, 1.31, 0, false).rotation.x = -Math.PI / 2;
        tube.position.set(scope.x, 1.85, scope.z); tube.quaternion.setFromUnitVectors(upright, new THREE.Vector3(d.planet.x - scope.x, 330, d.planet.z - scope.z).normalize());
        fixed.add(tube); firmly(scope.x, scope.z, 1.05); d.corner(scope.x * 0.92, scope.z * 0.92, 0xffc08a);
        const cargo = at(0.45, R * 0.74);                         // drums, crates and a pyramid of canisters that stand about loose
        [[0, 0, ACCENT], [1.35, 0.25, SECOND], [-1.3, 0.35, ACCENT], [0.35, 1.5, SHELL], [-0.95, -1.3, SECOND]].forEach(function (spec, n) { drum(cargo.x + spec[0], cargo.z + spec[1], spec[2], n); });
        crate(cargo.x + 2.0, 0.45, cargo.z - 1.35, 0.5, 1.1, ACCENT); crate(cargo.x - 2.35, 0.45, cargo.z + 1.6, 0.4, 1.1, SECOND);
        d.corner(cargo.x * 0.92, cargo.z * 0.92, 0xffb070);
        pyramid(2.85, R * 0.6);
        ballColours.forEach(function (colour, n) { const spot = at(0.42 + n * 1.257, R * 0.22); glassBall(spot.x, spot.z, colour, 0.42); });
        pins(3.45, R * 0.5, 3, 0xff5fd2);
        moves.push(function (now, dt, seconds, game) {
          cage.rotation.y += dt * (0.25 + 1.6 * game.wild); cage.rotation.x += dt * 0.07; cage.material.opacity = 0.16 + 0.16 * game.share + 0.3 * game.beat;
          orbits.forEach(function (ring, n) { ring.rotation.y += dt * (n ? -0.7 : 0.9) * (1 + 2 * game.wild); });
          ghosts.forEach(function (ghost, n) { ghost.rotation.y += dt * 0.5; ghost.position.y = 1.62 + 0.05 * Math.sin(seconds * 1.1 + n * 2); });
        });
      },

      /** The biodome: a tree that holds the heart in its trunk, troughs of flowers, lamps that are mushrooms, fruit that rolls. Golden pollen
          lies on everything. Where the deck is clean, flowers open along the rim. */
      biodome: function () {
        const wood = solid(0x8b5b3e, 0.72), leaves = solid(0x2fa866, 0.55), deep = solid(0x1c7f55, 0.6), light = solid(0x86d35a, 0.55), earth = solid(0x4a3226, 1);
        put(fixed, turned([[0, 0], [2.15, 0], [2.2, 0.1], [2.12, 0.42], [1.98, 0.5], [1.86, 0.42], [0, 0.42]], 56), SHELL, 0, 0, 0);
        put(fixed, new THREE.TorusGeometry(2.17, 0.035, 8, 72), LINE, 0, 0.28, 0, false).rotation.x = Math.PI / 2;
        put(fixed, new THREE.CylinderGeometry(1.88, 1.88, 0.06, 48), earth, 0, 0.43, 0, false);
        firmly(0, 0, 2.2);
        for (let n = 0; n < 6; n++) {                             // six trunks that wind around the heart and carry the crown together
          const turn = n / 6 * TAU, points = [[1.05, 0.4, 0], [0.92, 0.9, 0.2], [1.28, 1.8, 0.55], [1.34, 2.7, 0.9], [0.9, 3.6, 1.2], [0.46, 4.4, 1.45], [0.7, 5.2, 1.6]].map(function (p) { return new THREE.Vector3(Math.cos(turn + p[2]) * p[0], p[1], Math.sin(turn + p[2]) * p[0]); });
          put(fixed, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.15, 10), wood, 0, 0, 0);
          put(fixed, new THREE.SphereGeometry(0.3, 14, 10), wood, points[0].x * 1.05, 0.42, points[0].z * 1.05).scale.set(1, 0.6, 1);
        }
        const crown = new THREE.Group();
        for (let n = 0; n < 34; n++) { const turn = n * 2.4, out = 2.5 * Math.sqrt((n + 0.5) / 34), blob = put(crown, new THREE.IcosahedronGeometry(1, 3), [leaves, deep, light][n % 3], Math.cos(turn) * out, 6.1 + 0.9 * (1 - out / 2.5) + roll() * 0.6, Math.sin(turn) * out); blob.scale.set(0.8 + roll() * 0.4, 0.55 + roll() * 0.25, 0.8 + roll() * 0.4); }
        P3.weld(THREE, crown); place.add(crown);
        const fruit = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(function (n) {      // lamps that hang from the crown on threads and swing
          const hang = new THREE.Group(), long = 0.7 + (n * 3 % 4) * 0.28, spot = at(n * 0.698 + 0.3, 1.5 + (n % 3) * 0.5);
          put(hang, new THREE.CylinderGeometry(0.01, 0.01, long, 5), wood, 0, -long / 2, 0, false); put(hang, new THREE.SphereGeometry(0.15, 18, 14), glows([0xffd166, 0xff8fb8, 0x8dffd0][n % 3], 1.5), 0, -long - 0.12, 0, false);
          hang.position.set(spot.x, 5.8, spot.z); place.add(hang);
          return hang;
        });
        const bush = new THREE.IcosahedronGeometry(0.5, 2), petals = [0xff8fb8, 0xffd166, 0x9fd8ff, 0xffffff];
        for (let n = 0; n < 5; n++) {                             // troughs on a ring around the tree, with gaps the pod fits through
          const turn = n / 5 * TAU + 0.42, half = 0.30, far = R * 0.56, trough = new THREE.Group();
          trough.rotation.y = -turn;
          put(trough, bow(far - 0.62, far + 0.62, half, 0.6), SHELL, 0, 0, 0); put(trough, bow(far - 0.48, far + 0.48, half - 0.012, 0.1), earth, 0, 0.54, 0, false);
          fixed.add(trough);
          const many = Math.max(6, Math.round(far * half * 2 / 0.6));
          for (let k = 0; k <= many; k++) {
            const spot = at(turn - half * 0.94 + half * 1.88 * k / many, far + (roll() - 0.5) * 0.3), size = 0.85 + roll() * 0.45, one = put(fixed, bush, [leaves, light, deep][k % 3], spot.x, 0.78, spot.z); one.scale.set(size, size * 0.8, size); one.rotation.y = roll() * 6;
            if (k % 2 === 0) stalk(spot.x, 0.9, spot.z, 0.6 + roll() * 0.6, roll() * 6, 0.25, petals[Math.floor(roll() * 4)]);
          }
          for (let k = 0; k <= Math.ceil(far * half * 2 / 0.5); k++) { const spot = at(turn - half + half * 2 * k / Math.ceil(far * half * 2 / 0.5), far); firmly(spot.x, spot.z, 0.7); }
          const near = at(turn, far - 2.4); d.corner(near.x, near.z, 0xffe0a0);
        }
        const cap = turned([[0, 0.12], [0.18, 0.12], [0.7, 0.06], [0.88, 0.0], [0.9, 0.08], [0.68, 0.36], [0.34, 0.56], [0, 0.62]], 40);
        [[0.05, 0.36, 1.1, ACCENT], [2.55, 0.34, 1.3, SECOND], [3.75, 0.38, 1.0, ACCENT], [2.05, 0.82, 1.25, ACCENT], [5.55, 0.8, 1.35, SECOND], [3.6, 0.83, 1.1, ACCENT], [0.42, 0.84, 1.2, SECOND]].forEach(function (spec) {
          const spot = beside(spec[0], spec[1] * R, 0.38), high = 1.75 * spec[2];
          put(fixed, turned([[0, 0], [0.34, 0], [0.26, 0.1], [0.15, high * 0.4], [0.17, high], [0, high]], 24), SHELL, spot.x, 0, spot.z);
          put(fixed, cap, spec[3], spot.x, high - 0.1, spot.z).scale.setScalar(spec[2]);
          put(fixed, new THREE.CylinderGeometry(0.66 * spec[2], 0.2, 0.06, 32), WARM, spot.x, high - 0.02, spot.z, false);
          for (let k = 0; k < 7; k++) { const off = at(k * 2.4, (0.2 + 0.085 * k) * spec[2]); put(fixed, new THREE.SphereGeometry(0.07 * spec[2], 10, 8), SHELL, spot.x + off.x, high - 0.1 + spec[2] * (0.6 - 0.45 * Math.pow(0.2 + 0.085 * k, 1.6)), spot.z + off.z, false).scale.y = 0.4; }
          firmly(spot.x, spot.z, 0.38);
        });
        helperBot(at(1.95, R * 0.42).x, at(1.95, R * 0.42).z, 1.2, 0); helperBot(at(4.35, R * 0.40).x, at(4.35, R * 0.40).z, 3.2, 1);
        const skin = [solid(0xf25c54, 0.35), solid(0xf7b538, 0.35), solid(0x8ecb3c, 0.4), solid(0x9b5de5, 0.35)], cut = solid(0x3f7d3a, 0.6);
        for (let n = 0; n < 14; n++) {                            // fruit that has fallen from the tree: it lies about and rolls
          const spot = at(n * 0.449 + 0.1, R * (0.27 + (n * 5 % 4) * 0.035 + (n % 4 === 3 ? 0.44 : 0))), size = 0.27 + (n * 7 % 5) * 0.06, ball = new THREE.Group();
          if (Math.hypot(spot.x - R * 0.15, spot.z - R * 0.26) < 2.6) continue;
          put(ball, new THREE.SphereGeometry(size, 24, 18), skin[n % 4], 0, 0, 0); put(ball, new THREE.CylinderGeometry(0.02, 0.03, 0.14, 6), wood, 0, size + 0.04, 0, false); put(ball, leafShape, cut, 0.1, size + 0.05, 0, false).scale.set(0.3, 0.05, 0.14);
          ball.position.set(spot.x, size, spot.z); P3.weld(THREE, ball); place.add(ball);
          d.loose(ball, { ball: size, mass: 30 * size * size * size, sound: "pin-", damp: 0.2 });
        }
        pyramid(4.9, R * 0.36);
        // Flowers along the rim: closed while their part of the deck is dirty; when it is clean they open one after the other.
        const count = 16 * 9, stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.026, 1, 6).translate(0, 0.5, 0), deep, count), bloom = (function () {
          const group = new THREE.Group(), leaf = new THREE.SphereGeometry(0.1, 10, 8), white = SHELL;
          for (let n = 0; n < 6; n++) { const one = put(group, leaf, white, Math.cos(n * 1.047) * 0.11, 0.02, Math.sin(n * 1.047) * 0.11, false); one.scale.set(1.15, 0.28, 0.62); one.rotation.set(0, -n * 1.047, 0.42, "YXZ"); }
          P3.weld(THREE, group);
          return group.children[0].geometry;
        })(), heads = new THREE.InstancedMesh(bloom, solid(0xffffff, 0.5), count), eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 10, 8), glows(0xffe27a, 1.3), count), joint = new THREE.Object3D(), flowers = [];
        for (let n = 0; n < count; n++) { const part = Math.floor(n / 9), turn = (part + (n % 9 + 0.5) / 9) / 16 * TAU + 0.196, spot = at(turn, R - 0.24 + (roll() - 0.5) * 0.1); flowers.push({ x: spot.x, z: spot.z, part: part, wait: (n % 9) * 90, tall: 0.55 + roll() * 0.55, open: P3.Spring(60, 9), goal: 0, turn: turn }); heads.setColorAt(n, new THREE.Color(petals[Math.floor(roll() * 4)])); }
        stem.frustumCulled = heads.frustumCulled = eyes.frustumCulled = false; stem.castShadow = heads.castShadow = false; place.add(stem, heads, eyes);
        let stirs = true, settled = 0;
        const grow = function (dt, seconds) {
          let moving = false;
          flowers.forEach(function (one, n) {
            const open = Math.max(0, one.open.step(performance.now() > one.at ? one.goal : one.was || 0, dt)), high = 0.12 + one.tall * (0.35 + 0.65 * open);
            if (Math.abs(one.open.speed) > 0.01 || performance.now() <= one.at + 1500) moving = true;
            const lean = 0.05 * Math.sin(seconds * 1.1 + n);
            joint.position.set(one.x, 0, one.z); joint.rotation.set(lean, 0, lean); joint.scale.set(1, high, 1); joint.updateMatrix(); stem.setMatrixAt(n, joint.matrix);
            joint.position.set(one.x, high, one.z); joint.rotation.set(-Math.sin(one.turn) * 0.7, n, Math.cos(one.turn) * 0.7); joint.scale.set(0.25 + 1.05 * open, 0.9 + 0.3 * open, 0.25 + 1.05 * open); joint.updateMatrix(); heads.setMatrixAt(n, joint.matrix); eyes.setMatrixAt(n, joint.matrix);
          });
          stem.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = eyes.instanceMatrix.needsUpdate = true;
          return moving;
        };
        sliced.push(function (part, clean) { flowers.forEach(function (one) { if (one.part !== part) return; one.was = one.goal; one.goal = clean ? 1 : 0; one.at = performance.now() + one.wait; }); stirs = true; });
        moves.push(function (now, dt, seconds, game) {
          fruit.forEach(function (hang, n) { hang.rotation.x = 0.10 * Math.sin(seconds * 1.1 + n) - game.wind.z * 0.05; hang.rotation.z = 0.10 * Math.cos(seconds * 0.9 + n * 2) + game.wind.x * 0.05; });
          crown.visible = Math.hypot(game.camera.position.x, game.camera.position.y - 6.5, game.camera.position.z) > 3.6;      // the camera may come up into the crown: then it looks through it
          crown.rotation.y = 0.02 * Math.sin(seconds * 0.4);
          if (stirs || now > settled) { stirs = grow(dt, seconds); settled = now + 90; }      // once they stand still they only sway, and that needs no more than ten steps a second
        });
      },

      /** The cargo bay: streets between containers, walls of crates to drive into, a crane under the dome and a belt that never stops. Rust everywhere. */
      cargo: function () {
        const k = R / 19, stripe = solid(0x1a1c26, 0.6), tints = [ACCENT, SECOND, solid(0xd9553f, 0.4, 0.1), solid(0x4c9f70, 0.4, 0.1)];
        pedestal(2.0);
        for (let n = 0; n < 4; n++) { const spot = at(n * TAU / 4 + TAU / 8, 1.45); put(fixed, block(0.34, 3.7, 0.34, 0.1), ACCENT, spot.x, 2.3, spot.z).rotation.y = -n * TAU / 4 - TAU / 8; for (let h = 0; h < 3; h++) put(fixed, block(0.36, 0.18, 0.36, 0.05), stripe, spot.x, 1.2 + h * 1.1, spot.z, false).rotation.y = -n * TAU / 4 - TAU / 8; }      // the heart hangs in a press of four posts
        put(fixed, turned([[1.0, 4.0], [1.75, 4.0], [1.8, 4.12], [1.75, 4.34], [1.0, 4.34], [0.95, 4.2], [1.0, 4.0]], 48), METAL, 0, 0, 0);
        put(fixed, new THREE.TorusGeometry(1.79, 0.03, 6, 64), LINE, 0, 4.2, 0, false).rotation.x = Math.PI / 2;
        const ribShape = block(0.12, 2.0, 0.08, 0.03);
        const container = function (turn, far, along, long, colour, storey) {
          const spot = at(turn, far), box = new THREE.Group(), angle = -turn + (along ? Math.PI / 2 : 0);
          box.position.set(spot.x, 1.16 + (storey || 0) * 2.32, spot.z); box.rotation.y = angle;
          put(box, block(long, 2.3, 2.2, 0.12), colour, 0, 0, 0);
          for (let n = 0; n < Math.round(long / 0.42); n++) [-1, 1].forEach(function (way) { put(box, ribShape, colour, (n + 0.5) * long / Math.round(long / 0.42) - long / 2, 0, way * 1.12, false); });
          [-1, 1].forEach(function (way) { put(box, block(0.1, 2.0, 1.9, 0.04), METAL, way * long / 2, 0, 0, false); [-0.32, 0.32].forEach(function (z) { put(box, new THREE.CylinderGeometry(0.03, 0.03, 1.8, 8), SHELL, way * (long / 2 + 0.07), 0, z, false); }); });
          put(box, block(long * 0.4, 0.34, 0.03, 0.01), SHELL, -long * 0.18, 0.55, 1.17, false); put(box, block(long * 0.4, 0.34, 0.03, 0.01), SHELL, long * 0.18, 0.55, -1.17, false);
          fixed.add(box);
          if (!storey) { d.wall(spot.x, spot.z, long / 2 + 0.1, 1.2, angle); const lamp = at(turn, far - (along ? 2 : long / 2 + 1)); d.corner(lamp.x, lamp.z, 0xffb070); }
        };
        container(0.35, R * 0.55, true, 5.2 * k, tints[0]); container(1.72, R * 0.58, true, 5.2 * k, tints[1]); container(2.75, R * 0.52, false, 4.6 * k, tints[2]); container(3.85, R * 0.56, true, 5.2 * k, tints[3]); container(5.45, R * 0.56, true, 5.2 * k, tints[1]);
        container(0.35, R * 0.55, true, 4.4 * k, tints[3], 1); container(3.85, R * 0.56, true, 4.0 * k, tints[0], 1); container(5.45, R * 0.56, true, 4.4 * k, tints[2], 1);
        const wall = function (turn, far, wide, high, size) {     // a wall of crates across the way, one less in every row: each stands on two, or the ones at the ends would topple by themselves
          const spot = at(turn, far);
          for (let row = 0; row < high; row++) for (let n = 0; n < wide - row; n++) { const off = (n - (wide - row - 1) / 2) * size * 1.06; crate(spot.x - Math.sin(turn) * off, size * 0.41 + row * (size * 0.82 + 0.003), spot.z + Math.cos(turn) * off, -turn + (n * 7 % 3 - 1) * 0.02, size, tints[(n + row) % 4]); }
        };
        wall(2.25, R * 0.36, R < 17 ? 4 : 5, 4, 0.8); wall(4.55, R * 0.42, 5, 4, 0.8); wall(0.95, R * 0.78, 4, 3, 0.8);
        [[3.3, 0.3], [3.42, 0.35], [3.2, 0.36], [6.05, 0.36], [6.2, 0.31], [0.05, 0.36]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); drum(spot.x, spot.z, tints[n % 4], n); });
        pyramid(5.0, R * 0.72);
        // The belt: parcels come out of one hood, pass under a scanner and go into the other.
        const beltTurn = 2.2, beltAt = beside(beltTurn, R * 0.84, 1.1), belt = new THREE.Group(), angle = -beltTurn + Math.PI / 2, ways = [];
        belt.position.set(beltAt.x, 0, beltAt.z); belt.rotation.y = angle;
        put(belt, block(6.0, 0.5, 1.0, 0.08), METAL, 0, 0.36, 0); put(belt, block(6.0, 0.08, 1.1, 0.03), SHELL, 0, 0.66, 0); put(belt, new THREE.BoxGeometry(5.8, 0.03, 0.78), solid(0x14161f, 0.8), 0, 0.705, 0, false);
        [-1, 1].forEach(function (way) { put(belt, block(1.1, 1.5, 1.3, 0.16), ACCENT, way * 2.6, 0.75, 0); put(belt, block(0.04, 0.6, 0.8, 0.02), stripe, way * 2.04, 1.02, 0, false); });
        put(belt, new THREE.TorusGeometry(0.62, 0.07, 10, 40, Math.PI), SHELL, 0, 0.7, 0).rotation.y = Math.PI / 2; put(belt, new THREE.TorusGeometry(0.55, 0.02, 8, 40, Math.PI), LINE, 0, 0.7, 0, false).rotation.y = Math.PI / 2;
        fixed.add(belt); d.wall(beltAt.x, beltAt.z, 3.2, 0.7, angle);
        const carrier = new THREE.Group(); carrier.position.copy(belt.position); carrier.rotation.copy(belt.rotation); place.add(carrier);
        for (let n = 0; n < 5; n++) ways.push(put(carrier, block(0.42 + n % 3 * 0.06, 0.34 + n % 2 * 0.1, 0.44, 0.05), tints[n % 4], 0, 0.92, 0));
        const scan = put(carrier, new THREE.PlaneGeometry(1.0, 0.6), airy(look.colours.line, 0.25), 0, 1.0, 0, false); scan.rotation.y = Math.PI / 2;
        // The crane: a bridge under the dome, a trolley that goes to and fro on it, and a load that swings on its rope, as a load does.
        const rail = 7.2, half = Math.sqrt(R * R - rail * rail) - 0.3, trolley = new THREE.Group(), hang = new THREE.Group(), swing = P3.Spring(9.81 / 2.2, 0.35), sway = P3.Spring(9.81 / 2.2, 0.35);
        put(fixed, block(half * 2, 0.42, 0.34, 0.08), ACCENT, 0, rail, -2.6); put(fixed, block(half * 2, 0.42, 0.34, 0.08), ACCENT, 0, rail, -4.0); for (let n = -3; n <= 3; n++) put(fixed, block(0.2, 0.2, 1.4, 0.05), METAL, n * half / 3.4, rail, -3.3, false);
        put(trolley, block(1.5, 0.5, 1.9, 0.14), SHELL, 0, 0.42, 0); put(trolley, new THREE.CylinderGeometry(0.26, 0.26, 1.2, 20), METAL, 0, 0.36, 0).rotation.x = Math.PI / 2; put(trolley, new THREE.SphereGeometry(0.12, 14, 10), WARM, 0.5, 0.74, 0, false);
        put(hang, new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), METAL, 0, -0.75, 0, false); put(hang, turned([[0, -0.24], [0.6, -0.24], [0.62, -0.1], [0.5, 0.06], [0, 0.1]], 30), ACCENT, 0, -1.6, 0); put(hang, block(1.3, 0.9, 1.3, 0.12), tints[1], 0, -2.3, 0); put(hang, block(1.34, 0.1, 1.34, 0.04), SHELL, 0, -2.05, 0, false);
        trolley.add(hang); trolley.position.set(0, rail, -3.3); place.add(trolley);
        let speed = 0, before = 0, gone = 0;
        moves.push(function (now, dt, seconds, game) {
          gone += dt * (1 + game.wild);      // how far everything has come: the pace changes, so it is added up
          ways.forEach(function (one, n) { const along = ((gone * 0.55 + n * 1.05) % 5.25) - 2.6; one.position.x = along; });
          scan.material.opacity = 0.14 + 0.14 * Math.abs(Math.sin(seconds * 3));
          const x = Math.sin(gone * 0.11) * (half - 2.2), fast = dt > 0 ? (x - before) / dt : 0, push = dt > 0 ? Math.max(-3, Math.min(3, (fast - speed) / dt)) : 0;      // the trolley pulls, the load lags behind and swings on
          before = x; speed = fast; trolley.position.x = x;
          hang.rotation.z = Math.max(-0.5, Math.min(0.5, swing.step(-push / 9.81 + game.wind.x * 0.05 + 0.05 * Math.sin(seconds * 0.7), dt)));
          hang.rotation.x = Math.max(-0.5, Math.min(0.5, sway.step(-game.wind.z * 0.06 + 0.04 * Math.sin(seconds * 0.53), dt)));
        });
      },

      /** The reactor: the heart burns in a column of plasma. Eight pylons stand around it; when the parts of the deck in front of one are clean, it
          wakes up and an arc jumps over. Ash lies on everything, rods and cells lie about. */
      reactor: function () {
        pedestal(2.2);
        put(fixed, turned([[0, 0.5], [1.5, 0.5], [1.56, 0.7], [1.42, 0.92], [1.2, 1.0], [0, 1.0]], 48), SHELL, 0, 0, 0); put(fixed, turned([[0, 4.1], [1.2, 4.1], [1.44, 4.2], [1.56, 4.5], [1.3, 5.0], [0.7, 5.5], [0.5, 7.5], [0, 7.5]], 48), SHELL, 0, 0, 0);
        [1.0, 4.1].forEach(function (y) { put(fixed, new THREE.TorusGeometry(1.27, 0.07, 10, 60), LINE, 0, y, 0, false).rotation.x = Math.PI / 2; }); put(fixed, new THREE.TorusGeometry(1.5, 0.09, 10, 60), ACCENT, 0, 4.5, 0, false).rotation.x = Math.PI / 2;
        const plasma = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, risen: { value: 0 }, much: { value: 0.2 }, cold: { value: new THREE.Color(0x2ef2c8) }, hot: { value: new THREE.Color(0xff8a4a) }, wild: { value: 0 }, unrest: { value: P3.unrest(THREE) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          vertexShader: "varying vec2 vAt; varying vec3 vN; varying vec3 vP; void main() { vAt = uv; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * p; }",
          fragmentShader: "uniform float time; uniform float risen; uniform float much; uniform float wild; uniform vec3 cold; uniform vec3 hot; uniform sampler2D unrest; varying vec2 vAt; varying vec3 vN; varying vec3 vP; void main() { vec2 p = vec2(vAt.x * 0.75, vAt.y * 0.34 - risen); float bend = texture2D(unrest, p + time * 0.011).r; float gas = texture2D(unrest, p * 1.7 + vec2(bend * 0.11, -time * 0.09)).r; float thread = pow(1.0 - abs(gas * 2.0 - 1.0), 7.0); float edge = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vP))), 0.0, 1.0), 1.6); gl_FragColor = vec4(mix(cold, hot, clamp(wild + 0.3 * thread, 0.0, 1.0)) * (0.10 + 0.9 * thread + 0.55 * edge) * (0.25 + much) * smoothstep(0.0, 0.06, vAt.y) * smoothstep(1.0, 0.94, vAt.y), 1.0); }" });
        put(place, new THREE.CylinderGeometry(1.2, 1.2, 3.1, 48, 1, true), plasma, 0, 2.55, 0, false).renderOrder = 7;
        const rings = [1.7, 2.55, 3.4].map(function (y, n) { const ring = put(place, new THREE.TorusGeometry(1.62 + (n === 1 ? 0.2 : 0), 0.06, 10, 72), n === 1 ? ACCENT : SHELL, 0, y, 0); ring.rotation.x = Math.PI / 2; return ring; });
        const pylons = [];
        for (let n = 0; n < 8; n++) {
          const turn = (n + 0.5) / 8 * TAU, spot = at(turn, R * 0.60), look_ = solid(0x101018, 0.3, 0, look.colours.line, 0.15);
          put(fixed, turned([[0, 0], [0.62, 0], [0.62, 0.14], [0.42, 0.3], [0.3, 0.7], [0.22, 2.4], [0.34, 2.56], [0, 2.56]], 32), SHELL, spot.x, 0, spot.z); [0.9, 1.3, 1.7, 2.1].forEach(function (y) { put(fixed, new THREE.TorusGeometry(0.31 - y * 0.02, 0.06, 8, 30), n % 2 ? ACCENT : METAL, spot.x, y, spot.z, false).rotation.x = Math.PI / 2; });
          const orb = put(place, new THREE.SphereGeometry(0.3, 24, 18), look_, spot.x, 2.84, spot.z, false);
          firmly(spot.x, spot.z, 0.62);
          // The arc: two ribbons that cross, thrown anew all the time.
          const steps = 16, places = new Float32Array(steps * 4 * 3), index = [], shape = new THREE.BufferGeometry();
          for (let s = 0; s < steps - 1; s++) [0, 2].forEach(function (off) { const a = s * 4 + off; index.push(a, a + 1, a + 4, a + 1, a + 5, a + 4); });
          shape.setAttribute("position", new THREE.BufferAttribute(places, 3)); shape.setIndex(index);
          const bolt = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: new THREE.Color(look.colours.line).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(1.7), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
          bolt.frustumCulled = false; bolt.visible = false; place.add(bolt);
          pylons.push({ x: spot.x, z: spot.z, orb: orb, look: look_, bolt: bolt, places: places, awake: 0, on: [false, false], next: 0 });
        }
        sliced.push(function (part, clean) {                      // two of the sixteen parts of the deck lie in front of every pylon
          const one = pylons[Math.floor((((part + 0.5) / 16 * TAU + 0.196) % TAU) / TAU * 8) % 8], was = one.on[0] && one.on[1];
          one.on[part % 2] = clean;
          if (!was && one.on[0] && one.on[1]) { one.woke = true; SFX.sample("found", { gain: 0.5, rate: 0.7, wet: 0.5 }); }
        });
        for (let n = 0; n < 4; n++) {                             // pipes along the rim, on feet, with a gap between them
          const turn = n / 4 * TAU + [0.62, 0.35, 0.5, 0.66][n], half = 0.26, far = inner(R * 0.83, 0.36), pipe = new THREE.Group();
          pipe.rotation.y = -turn;
          [[0.34, 0, METAL], [0.84, 0.0, ACCENT]].forEach(function (spec) { const tube = put(pipe, new THREE.TorusGeometry(far + spec[1], 0.2, 12, 40, half * 2), spec[2], 0, spec[0], 0); tube.rotation.set(Math.PI / 2, 0, -half); });
          for (let s = 0; s <= 3; s++) { const spot = at(-half + half * 2 * s / 3, far); put(pipe, new THREE.CylinderGeometry(0.3, 0.34, 1.15, 20), SHELL, spot.x, 0.575, spot.z); put(pipe, new THREE.TorusGeometry(0.31, 0.025, 6, 28), LINE, spot.x, 1.0, spot.z, false).rotation.x = Math.PI / 2; }
          fixed.add(pipe);
          const many = Math.ceil(far * half * 2 / 0.4);
          for (let s = 0; s <= many; s++) { const spot = at(turn - half + half * 2 * s / many, far); firmly(spot.x, spot.z, 0.36); }
          const lamp = at(turn, far - 1.6); d.corner(lamp.x, lamp.z, 0xff9a7a);
        }
        const tanks = [2.0, 3.55, 5.1, 6.15].map(function (turn, n) {      // glass tanks: the cleaner the deck, the fuller they get
          const spot = at(turn, R * 0.36), fluid = new THREE.ShaderMaterial({ uniforms: { time: { value: n * 3 }, level: { value: 0.1 }, tint: { value: new THREE.Color(n % 2 ? 0xff8a5a : 0x35f0d0) } }, transparent: true, depthWrite: false,
            vertexShader: "varying vec3 vO; varying vec3 vN; varying vec3 vP; void main() { vO = position; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * p; }",
            fragmentShader: "uniform float time; uniform float level; uniform vec3 tint; varying vec3 vO; varying vec3 vN; varying vec3 vP; float roll(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } void main() { float top = -0.9 + 1.8 * level + 0.03 * sin(atan(vO.x, vO.z) * 3.0 + time * 2.0); if (vO.y > top) discard; vec2 cell = vec2(atan(vO.x, vO.z) * 3.0, vO.y * 5.0 - time * 1.1); vec2 part = fract(cell) - 0.5; float bubble = step(0.72, roll(floor(cell))) * smoothstep(0.24, 0.16, length(part)) ; float face = clamp(abs(dot(normalize(vN), normalize(vP))), 0.0, 1.0); gl_FragColor = vec4(tint * (0.34 + 0.5 * pow(1.0 - face, 2.0) + 0.7 * bubble + 1.2 * smoothstep(0.07, 0.0, top - vO.y)), 0.86); }" });
          put(fixed, turned([[0, 0], [0.9, 0], [0.92, 0.2], [0.78, 0.4], [0, 0.4]], 36), SHELL, spot.x, 0, spot.z); put(fixed, turned([[0, 2.35], [0.78, 2.35], [0.86, 2.5], [0.7, 2.75], [0, 2.8]], 36), SHELL, spot.x, 0, spot.z); put(fixed, new THREE.TorusGeometry(0.88, 0.03, 6, 44), n % 2 ? WARM : LINE, spot.x, 0.24, spot.z, false).rotation.x = Math.PI / 2;
          put(place, new THREE.CylinderGeometry(0.68, 0.68, 1.9, 36, 1, true), fluid, spot.x, 1.38, spot.z, false).renderOrder = 4; put(place, new THREE.CylinderGeometry(0.74, 0.74, 1.95, 36, 1, true), new THREE.MeshStandardMaterial({ color: 0xcfeaff, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false }), spot.x, 1.38, spot.z, false).renderOrder = 5;
          firmly(spot.x, spot.z, 0.92);
          return fluid;
        });
        helperBot(beside(2.75, R * 0.78, 0.5).x, beside(2.75, R * 0.78, 0.5).z, 0.4, 0); helperBot(beside(5.95, R * 0.79, 0.5).x, beside(5.95, R * 0.79, 0.5).z, 2.2, 1);
        const rodShape = new THREE.CapsuleGeometry(0.16, 0.9, 8, 18), rodBand = new THREE.CylinderGeometry(0.168, 0.168, 0.42, 18, 1, true), heat = [solid(0x111111, 0.4, 0, 0xff7a3a, 1.5), solid(0x111111, 0.4, 0, 0x3affd8, 1.3)];
        for (let n = 0; n < 9; n++) {                             // rods that lie about: they roll, and spin when one hits an end of them
          const spot = at(n * 0.698 + 0.35, R * (n % 2 ? 0.46 : 0.74)), rod = new THREE.Group();
          if (Math.hypot(spot.x - R * 0.15, spot.z - R * 0.26) < 2.6 || (Math.abs(spot.x) < 3 && spot.z < -R * 0.6) || !clear(spot.x, spot.z, 0.75)) continue;
          put(rod, rodShape, SHELL, 0, 0, 0).rotation.x = Math.PI / 2; put(rod, rodBand, heat[n % 2], 0, 0, 0, false).rotation.x = Math.PI / 2;
          rod.position.set(spot.x, 0.17, spot.z); rod.rotation.y = n * 1.3; P3.weld(THREE, rod); place.add(rod);
          d.loose(rod, { rod: [0.16, 1.2], mass: 2.2, sound: "pin-", damp: 0.16 });
        }
        [[3.1, 0.30], [4.35, 0.33], [0.2, 0.5]].forEach(function (spec, group) {      // and cells, in small towers
          const spot = at(spec[0], spec[1] * R), cell = block(0.5, 0.5, 0.5, 0.09), band = block(0.52, 0.12, 0.52, 0.04);
          [[-0.55, 0], [0, 0], [0.55, 0], [-0.27, 1], [0.27, 1], [0, 2]].forEach(function (off, n) { loosely([[cell, METAL], [band, heat[(n + group) % 2]]], spot.x - Math.sin(spec[0]) * off[0], 0.25 + off[1] * 0.503, spot.z + Math.cos(spec[0]) * off[0], -spec[0], { box: [0.25, 0.25, 0.25], mass: 1.4, sound: "glass-", damp: 0.24 }); });
        });
        const from = new THREE.Vector3(), to = new THREE.Vector3(), along = new THREE.Vector3(), side = new THREE.Vector3(), spotNow = new THREE.Vector3();
        moves.push(function (now, dt, seconds, game) {
          plasma.uniforms.risen.value = (plasma.uniforms.risen.value + dt * 0.05 * (1 + 2 * game.wild)) % 10;      // (at the pace it has: added up)
          Object.assign(plasma.uniforms.time, { value: seconds }); plasma.uniforms.much.value = 0.25 + 0.6 * game.share + 0.8 * game.beat; plasma.uniforms.wild.value = game.wild;
          rings.forEach(function (ring, n) { ring.position.y = 2.55 + (n - 1) * (0.85 + 0.12 * Math.sin(seconds * 0.9)) ; ring.rotation.z += dt * (n - 0.5) * (0.4 + 2 * game.wild); });
          tanks.forEach(function (tank, n) { tank.uniforms.time.value += dt; tank.uniforms.level.value += (0.12 + 0.82 * game.share - tank.uniforms.level.value) * Math.min(1, dt); });
          pylons.forEach(function (one, n) {
            const awake = (one.on[0] && one.on[1]) || game.wild > 0.75;
            if (one.woke) { one.woke = false; game.felt("pylon", 1, one.x, one.z); }
            one.awake += ((awake ? 1 : 0) - one.awake) * Math.min(1, dt * 3);
            one.look.emissiveIntensity = 0.15 + 2.2 * one.awake * (0.8 + 0.2 * Math.sin(seconds * 5 + n));
            one.bolt.visible = one.awake > 0.05;
            if (!one.bolt.visible) return;
            one.bolt.material.opacity = one.awake * (0.35 + 0.5 * Math.abs(Math.sin(now / 90 + n * 3)) * Math.abs(Math.sin(now / 37 + n)));
            if (now < one.next) return;
            one.next = now + 45 + Math.random() * 50;
            from.set(one.x, 2.84, one.z); const flat = Math.hypot(one.x, one.z); to.set(one.x / flat * 1.6, 4.5, one.z / flat * 1.6); along.subVectors(to, from);
            side.set(-along.z, 0, along.x).normalize();
            let offY = 0, offS = 0;
            for (let s = 0; s < 16; s++) {
              const t = s / 15, free = Math.sin(t * Math.PI); offY += (Math.random() - 0.5) * 0.5; offS += (Math.random() - 0.5) * 0.5; offY *= 0.86; offS *= 0.86;
              spotNow.copy(from).addScaledVector(along, t).addScaledVector(side, offS * free); spotNow.y += offY * free + free * 0.7;
              const wide = 0.022 + 0.018 * free;
              one.places.set([spotNow.x, spotNow.y - wide, spotNow.z, spotNow.x, spotNow.y + wide, spotNow.z, spotNow.x - side.x * wide, spotNow.y, spotNow.z - side.z * wide, spotNow.x + side.x * wide, spotNow.y, spotNow.z + side.z * wide], s * 12);
            }
            one.bolt.geometry.attributes.position.needsUpdate = true;
          });
        });
      },

      /** The game deck: a ball of mirrors, bumpers that kick whatever touches them, a long row of dominoes, pins and balls. Pink sugar on the floor. */
      arcade: function () {
        const rainbow = function (part) { return new THREE.Color().setHSL(part % 1, 0.85, 0.6); };
        pedestal(1.9);
        put(fixed, turned([[0.0, 0.5], [0.5, 0.5], [0.4, 0.7], [0.16, 0.9], [0.14, 1.1], [0.3, 1.2], [0, 1.2]], 32), METAL, 0, 0, 0);
        const mirrors = [], ball = new THREE.Group(), tile = new THREE.PlaneGeometry(0.19, 0.19), joint = new THREE.Object3D();
        for (let row = 1; row < 14; row++) { const tilt = row / 14 * Math.PI, many = Math.max(5, Math.round(Math.sin(tilt) * 34)); for (let n = 0; n < many; n++) if ((n * 7 + row * 3) % 5) mirrors.push([tilt, n / many * TAU + row * 0.1]); }
        const tiles = new THREE.InstancedMesh(tile, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0.95, side: THREE.DoubleSide, envMapIntensity: 2.4 }), mirrors.length);      // one in five is missing: the heart shines out between them
        mirrors.forEach(function (one, n) { joint.position.setFromSphericalCoords(1.24, one[0], one[1]); joint.lookAt(joint.position.clone().multiplyScalar(2)); joint.updateMatrix(); tiles.setMatrixAt(n, joint.matrix); tiles.setColorAt(n, rainbow(n * 0.618).lerp(new THREE.Color(0xffffff), 0.75)); });
        ball.add(tiles); ball.position.y = HEART; place.add(ball);
        const beams = []; for (let n = 0; n < 16; n++) { const spot = put(place, new THREE.CircleGeometry(0.34, 20), airy(rainbow(n / 16), 0.4), 0, 0.045, 0, false); spot.rotation.x = -Math.PI / 2; spot.renderOrder = 5; beams.push({ mesh: spot, turn: n * 2.4, far: 0.2 + 0.72 * ((n * 7 % 16) / 16) }); }      // the lights the ball throws on the deck
        bumpers([[0.12, 0.44], [2.0, 0.40], [2.9, 0.52], [3.95, 0.42], [5.3, 0.44], [0.62, 0.72], [1.95, 0.72], [5.75, 0.70]], function (head, ring) {
          put(head, new THREE.TorusGeometry(0.7, 0.13, 12, 48), ring, 0, 0.36, 0, false).rotation.x = Math.PI / 2; put(head, turned([[0, 0.5], [0.8, 0.5], [0.84, 0.62], [0.64, 0.82], [0.3, 0.95], [0, 0.98]], 44), SHELL, 0, 0, 0); put(head, new THREE.TorusGeometry(0.5, 0.035, 8, 40), ring, 0, 0.9, 0, false).rotation.x = Math.PI / 2; put(head, new THREE.SphereGeometry(0.17, 18, 12), ring, 0, 0.96, 0, false).scale.y = 0.6;
        }, "glass-");
        const domino = block(0.62, 1.1, 0.14, 0.035), row = 0.80 * R, gap = 0.5 / row, many = Math.min(44, Math.floor(1.9 / gap));      // tip one and watch
        const stones = [];
        for (let n = 0; n < many; n++) { const turn = 2.35 + n * gap, spot = at(turn, row), one = put(place, domino, solid(rainbow(n / many * 0.9).getHex(), 0.3, 0.05), spot.x, 0.552, spot.z); one.rotation.y = -turn; stones.push({ item: d.loose(one, { box: [0.31, 0.55, 0.07], mass: 0.9, sound: "pin-", damp: 0.01, quiet: true, stone: true }), down: 0, tries: 0, lean: 0 }); }
        const leans = function (body) { return 1 - 2 * (body.quaternion.x * body.quaternion.x + body.quaternion.z * body.quaternion.z); };      // 1: it stands upright, 0: it lies
        moves.push(function (now, dt, seconds, game) {           // the row runs by itself, stone after stone, and never dies half way
          if (game.floating) return;                             // without gravity nothing falls over
          stones.forEach(function (one, n) {
            if (!one.item || !one.item.body) return;
            const body = one.item.body, turn = body.quaternion, spin = body.angularVelocity, up = leans(body), moved = Math.hypot(body.position.x - one.item.home.x, body.position.z - one.item.home.z);
            if (up < 0.965 && up > 0.45) {                       // one that leans on the next without the weight to tip it gets a little more, for a moment
              if (!one.lean) one.lean = now;
              const x = 2 * (turn.x * turn.y - turn.w * turn.z), z = 2 * (turn.y * turn.z + turn.w * turn.x), far = Math.hypot(x, z) || 1;
              if (now - one.lean < 2500 && (spin.x * z - spin.z * x) / far < 1.4) { body.wakeUp(); spin.x += z / far * 7 * dt; spin.z -= x / far * 7 * dt; }
            } else one.lean = 0;
            if (up > 0.95 && moved < 0.12) { one.down = 0; one.tries = 0; return; }
            if (up > 0.8 && moved < 0.3) return;
            if (!one.down) one.down = now;
            if (one.tries > 3 || now - one.down < 260 + one.tries * 500) return;
            one.tries += 1;                                      // one that was knocked out sideways flies past its neighbours: it takes them with it, so the whole row falls wherever it is hit
            [-1, 1].forEach(function (way) {
              const next = stones[n + way];
              if (!next || !next.item || !next.item.body || next.down || leans(next.item.body) < 0.965) return;
              const dx = next.item.home.x - one.item.home.x, dz = next.item.home.z - one.item.home.z, far = Math.hypot(dx, dz);
              next.item.body.wakeUp(); next.item.body.angularVelocity.set(dz / far * 2.1, 0, -dx / far * 2.1); next.item.body.velocity.set(dx / far * 1.15, 0, dz / far * 1.15);
            });
          });
        });
        pins(0.35, R * 0.26, 4, 0xff56dc);
        for (let n = 0; n < 5; n++) { const spot = at(3.0 + n * 0.19, R * 0.27 + (n % 2) * 0.5); glassBall(spot.x, spot.z, ballColours[n], 0.42); }
        for (let n = 0; n < 18; n++) { const spot = at(5.0 + (n % 6) * 0.075, R * 0.66 + Math.floor(n / 6) * 0.62), one = put(place, new THREE.SphereGeometry(0.27, 22, 16), solid(rainbow(n * 0.618).getHex(), 0.18, 0.05), spot.x, 0.27, spot.z); d.loose(one, { ball: 0.27, mass: 0.7, sound: "glass-", damp: 0.14, quiet: true }); }      // a heap of coloured balls
        seats(1.2, R * 0.82, SECOND); seats(0.0, R * 0.80, ACCENT);
        helperBot(at(2.4, R * 0.62).x, at(2.4, R * 0.62).z, 0.6, 0); helperBot(at(5.9, R * 0.5).x, at(5.9, R * 0.5).z, 2.4, 1);
        [[0.62, 0.55], [2.9, 0.4], [5.3, 0.6], [3.9, 0.6]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); d.corner(spot.x, spot.z, [0xff8ae8, 0x8adfff][n % 2]); });
        moves.push(function (now, dt, seconds, game) {
          ball.rotation.y += dt * (0.35 + 1.5 * game.wild + 0.6 * game.beat);
          beams.forEach(function (one, n) { const turn = one.turn + ball.rotation.y * (n % 2 ? 1 : -0.7), far = (one.far + 0.05 * Math.sin(seconds * 0.5 + n)) * (R - 1.2); one.mesh.position.x = Math.cos(turn) * far; one.mesh.position.z = Math.sin(turn) * far; one.mesh.scale.setScalar(0.8 + one.far * 1.3); one.mesh.material.opacity = 0.10 + 0.14 * game.share + 0.45 * game.wild; });
        });
      },
    };

    return {
      order: ORDER, looks: LOOKS,
      build: function (key) {
        fixed = new THREE.Group(); moves = []; sliced = []; gladden = []; stalks = []; stood = [];
        place.add(fixed);
        roll = d.dice(ORDER.indexOf(key) * 77 + 5);                // every deck looks the same each time it is visited
        (DECKS[key] || more[key])();
        if (stalks.length) swaying();
        P3.weld(THREE, fixed);
        const mine = { moves: moves, sliced: sliced, gladden: gladden };
        return {
          key: key,
          step: function (now, dt, seconds, game) { for (let n = 0; n < mine.moves.length; n++) mine.moves[n](now, dt, seconds, game); },
          slice: function (n, clean) { mine.sliced.forEach(function (tell) { tell(n, clean); }); },
          glad: function (ms) { mine.gladden.forEach(function (tell) { tell(ms); }); },
        };
      },
    };
  };
})();
