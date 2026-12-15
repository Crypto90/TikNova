/* Station Shine: the streamer rides a polisher pod across the glass deck of a space station (tiknova/shine.py).
   What stands on the deck comes from Kenney's kits (scripts/game_models.py); the pod, the globe, the planters and all
   that moves are built here from simple shapes. The page
   (templates/overlays/shine.html) gives the words and the panels; SHINE.start(THREE, options) builds the deck
   and returns what the page calls when the server speaks: event(data), state(next), round(next), won(next). */
(function () {
  "use strict";
  const TAU = Math.PI * 2, RADII = { small: 15, medium: 19, large: 24 }, POWER = { small: 7.6, medium: 7.0, large: 6.4 };      // metres, and square metres the brushes clean in a second
  const TOTAL = 100000;                                          // what a dusty deck counts as, whatever its size
  const SOUND = { drone: "helper", turbo: "turbo", crew: "crew", wave: "wave", pulse: "pulse", dust: "dust", slime: "slime", jam: "jam", blackout: "dark", storm: "storm", airlock: "blast" };      // the recorded sound of every effect (scripts/game_sounds.py)
  // The pod seen from above, for what it bumps into: its hull behind, its middle, the two brushes that stand out ahead and to the sides,
  // and one more between the brushes, so that no corner and no pin gets caught in the gap between them.
  const SHAPE = [{ x: 0, z: -0.42, r: 0.74 }, { x: 0, z: 0.34, r: 0.78 }, { x: -0.62, z: 1.02, r: 0.58 }, { x: 0.62, z: 1.02, r: 0.58 }, { x: 0, z: 1.08, r: 0.5 }];
  const DUST = [0.95, 0.92, 1], SLIME = [0.55, 0.9, 0.16], TRACK = 2.44;      // the colour of a grain of each in the air (dust in the light is brighter than dust that lies), and how wide the brushes clean
  const HEAT = [[206, 197, 236], [253, 224, 71], [251, 146, 60], [239, 68, 68]];      // the map's colours for dust: a plain layer, then heaps of about three, six and ten layers
  const wrap = function (angle) { return Math.atan2(Math.sin(angle), Math.cos(angle)); };
  const hue = function (text) { let sum = 0; for (let i = 0; i < text.length; i++) sum = (sum * 31 + text.charCodeAt(i)) % 360; return sum; };

  // ── Pictures painted for the scene ──────────────────────────────────────
  function paint(width, height, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    draw(canvas.getContext("2d"), width, height);
    return canvas;
  }
  function sky(g, w, h) {                                        // space all around: a few clouds of colour and many stars
    g.fillStyle = "#03040d"; g.fillRect(0, 0, w, h);
    [["#4c25b5", 0.22, 0.42, 0.34], ["#126a9e", 0.62, 0.36, 0.3], ["#9a2587", 0.82, 0.62, 0.24], ["#18509e", 0.4, 0.72, 0.28], ["#b5462a", 0.06, 0.3, 0.16], ["#1f8a7a", 0.5, 0.2, 0.18]].forEach(function (cloud) {
      const fade = g.createRadialGradient(cloud[1] * w, cloud[2] * h, 0, cloud[1] * w, cloud[2] * h, cloud[3] * w);
      fade.addColorStop(0, cloud[0]); fade.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = 0.85; g.fillStyle = fade; g.fillRect(0, 0, w, h);
    });
    g.globalAlpha = 1;
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * w, y = Math.random() * h, size = Math.random() < 0.04 ? 2.2 : Math.random() * 1.1 + 0.3;
      g.fillStyle = ["#ffffff", "#fde68a", "#bfdbfe", "#fbcfe8"][Math.floor(Math.random() * Math.random() * 4)];
      g.globalAlpha = 0.35 + Math.random() * 0.65;
      g.beginPath(); g.arc(x, y, size, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
  }
  function bands(g, w, h) {                                      // a gas planet: bands of colour with a little unrest
    const colours = ["#f6c27a", "#e8935a", "#f3d9a4", "#c9694a", "#f0b878", "#a8553f", "#f7e0b5", "#d98a5c"];
    for (let y = 0; y < h; y++) {
      const band = (y / h * 9 + Math.sin(y * 0.09) * 0.35), index = Math.floor(band) % colours.length;
      g.fillStyle = colours[(index + colours.length) % colours.length]; g.fillRect(0, y, w, 1);
    }
    for (let i = 0; i < 260; i++) { g.globalAlpha = 0.12; g.fillStyle = i % 2 ? "#fff3d6" : "#7a3b2a"; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 70, 2 + Math.random() * 5, 0, 0, TAU); g.fill(); }
    g.globalAlpha = 1;
  }
  function rings(g, w) {                                         // the planet's rings, seen from above
    const mid = w / 2;
    for (let r = mid; r > mid * 0.58; r -= 1) {
      const part = (r - mid * 0.58) / (mid * 0.42);
      g.strokeStyle = "rgba(246, 224, 181," + (0.12 + 0.5 * Math.abs(Math.sin(part * 23)) * (part < 0.08 || part > 0.94 ? 0.3 : 1)).toFixed(3) + ")";
      g.beginPath(); g.arc(mid, mid, r, 0, TAU); g.stroke();
    }
  }
  function tiles(g, w) {                                         // the deck: dark glass tiles with fine seams
    g.fillStyle = "#101633"; g.fillRect(0, 0, w, w);
    const step = w / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? "rgba(255,255,255,.025)" : "rgba(0,0,0,.08)"; g.fillRect(x * step, y * step, step, step); }
    g.strokeStyle = "rgba(120, 150, 255, .22)"; g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, w); g.moveTo(0, i * step); g.lineTo(w, i * step); g.stroke(); }
  }
  function grain(g, w) {                                         // stardust: grey-violet grains with a few that glitter
    g.fillStyle = "#b3a6cf"; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 5200; i++) { const shade = 120 + Math.floor(Math.random() * 110); g.fillStyle = "rgb(" + shade + "," + (shade - 14) + "," + (shade + 24) + ")"; g.fillRect(Math.random() * w, Math.random() * w, 1 + Math.random() * 2.4, 1 + Math.random() * 2.4); }
    for (let i = 0; i < 60; i++) { g.fillStyle = "#ffffff"; g.fillRect(Math.random() * w, Math.random() * w, 2, 2); }
  }

  function start(THREE, o) {
    const kit = P3.boot(THREE, o.canvas, o.state.quality), scene = kit.scene, camera = kit.camera, T = o.T, extras = kit.fine ? o.extras : null;
    const R = RADII[o.state.size] || RADII.medium, power = POWER[o.state.size] || POWER.medium, world = { radius: R - 0.45, rounds: [], boxes: [], soft: [] };      // the deck ends at the posts of the rim, for everything that drives or rolls
    const texture = function (canvas, repeat) { const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; if (repeat) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(repeat, repeat); } map.anisotropy = 4; return map; };
    const solid = function (colour, rough, metal, glow, strength) { return new THREE.MeshStandardMaterial({ color: colour, roughness: rough, metalness: metal || 0, emissive: glow || 0x000000, emissiveIntensity: strength === undefined ? 1 : strength }); };
    const put = function (parent, geometry, material, x, y, z, shadow) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow !== false; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const kinds = o.models || {};                                 // the models of the kit (scripts/game_models.py); what is missing is left out
    const made = function (name, x, y, z, turn, scale) {          // one more of a model: its middle at a place (y null: standing on the deck), turned about the upright
      if (!kinds[name]) return null;
      const item = P3.copy(THREE, kinds[name], scale);
      item.group.position.set(x, y === null ? item.size.y / 2 : y, z); item.group.rotation.y = turn || 0;
      scene.add(item.group);
      return item;
    };
    const stand = function (name, x, z, turn, scale, round) {     // a model that stands firm: for what drives or rolls it is as big as it looks, a box or (round: a share of its width) a round thing
      const item = made(name, x, null, z, turn, scale);
      if (!item) return null;
      if (round) world.rounds.push({ x: x, z: z, r: Math.max(item.size.x, item.size.z) / 2 * round });
      else world.boxes.push(P3.box(x, z, item.size.x / 2, item.size.z / 2, turn));
      return item;
    };
    const METAL = solid(0x232b52, 0.45, 0.7), WHITE = solid(0xe9eefb, 0.3, 0.1), DARK = solid(0x151a36, 0.6, 0.4), CYAN = solid(0x0b3a4a, 0.4, 0.2, 0x38e8ff, 1.6), AMBER = solid(0x4a2a0b, 0.4, 0.2, 0xffa63d, 1.8);

    // ── Space outside ─────────────────────────────────────────────────────
    const heavens = new THREE.Group();
    scene.add(heavens);
    heavens.add(new THREE.Mesh(new THREE.SphereGeometry(1400, 48, 24), new THREE.MeshBasicMaterial({ map: texture(paint(2048, 1024, sky)), side: THREE.BackSide, fog: false })));
    const planet = put(heavens, new THREE.SphereGeometry(190, 64, 32), new THREE.MeshStandardMaterial({ map: texture(paint(1024, 512, bands)), roughness: 1 }), -330, 150, 640, false);
    planet.rotation.z = 0.32;
    const belt = put(heavens, new THREE.RingGeometry(250, 420, 128), new THREE.MeshBasicMaterial({ map: texture(paint(1024, 1024, rings)), transparent: true, side: THREE.DoubleSide, depthWrite: false }), -330, 150, 640, false);
    belt.rotation.set(Math.PI / 2 - 0.32, 0.18, 0);
    put(heavens, new THREE.SphereGeometry(26, 32, 16), solid(0xcfd6e6, 1), 420, 260, 380, false);
    scene.fog = new THREE.FogExp2(0x070a1e, 0.0035);
    const flare = paint(256, 256, function (g, w) { const fade = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); fade.addColorStop(0, "#ffffff"); fade.addColorStop(0.12, "rgba(255,244,214,.95)"); fade.addColorStop(0.4, "rgba(255,200,120,.22)"); fade.addColorStop(1, "rgba(255,200,120,0)"); g.fillStyle = fade; g.fillRect(0, 0, w, w); });
    const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(flare), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    star.position.set(-26, 40, 30).normalize().multiplyScalar(1200); star.scale.setScalar(420);      // the sun, where the light comes from
    scene.add(star);

    // ── Light ─────────────────────────────────────────────────────────────
    const hemi = new THREE.HemisphereLight(0x9fb4ff, 0x1a1030, 0.85), sun = new THREE.DirectionalLight(0xfff0dd, 2.4);
    sun.position.set(-26, 40, 30);
    sun.castShadow = kit.fine;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -R - 2, right: R + 2, top: R + 2, bottom: -R - 2, near: 1, far: 120 });
    sun.shadow.bias = -0.0005; sun.shadow.radius = 3;
    sun.shadow.camera.updateProjectionMatrix();
    const globeLight = new THREE.PointLight(0x4fd8ff, 60, R * 1.4, 1.6), alarm = new THREE.PointLight(0xff2a2a, 0, R * 2.4, 1.2);
    globeLight.position.set(0, 3.4, 0); alarm.position.set(0, 7, 0);
    scene.add(hemi, sun, globeLight, alarm);
    const lit = [[hemi, 0.85], [sun, 2.4], [globeLight, 60]];     // the lights a power cut takes, with their strength

    // ── The deck ──────────────────────────────────────────────────────────
    const deckLook = new THREE.MeshStandardMaterial({ map: texture(paint(512, 512, tiles), R / 2.4), roughness: 0.09, metalness: 0.55, envMapIntensity: 1.25 });
    const deck = put(scene, new THREE.CircleGeometry(R, 96), deckLook, 0, 0, 0, false);
    deck.rotation.x = -Math.PI / 2;
    [0.34, 0.67].forEach(function (share) { const strip = put(scene, new THREE.RingGeometry(R * share - 0.06, R * share + 0.06, 128), CYAN, 0, 0.006, 0, false); strip.rotation.x = -Math.PI / 2; });
    const lamps = [];                                             // one on every post of the rim: it shines when the part of the deck in front of it is clean
    for (let spoke = 0; spoke < 16; spoke++) {                    // fine lines of light under the dust: they show where the deck is clean
      const turn = spoke / 16 * TAU, line = put(scene, new THREE.PlaneGeometry(0.07, R * 0.27), CYAN, Math.cos(turn) * R * 0.505, 0.006, Math.sin(turn) * R * 0.505, false);
      line.rotation.set(-Math.PI / 2, 0, turn - Math.PI / 2);
      const post = put(scene, new THREE.CylinderGeometry(0.16, 0.2, 1.5, 10), METAL, Math.cos(turn + 0.196) * (R - 0.25), 0.75, Math.sin(turn + 0.196) * (R - 0.25));
      lamps.push(put(post, new THREE.SphereGeometry(0.17, 12, 10), solid(0x101522, 0.4, 0, 0x3b4a7a, 1.2), 0, 0.82, 0, false));
    }
    const outer = put(scene, new THREE.RingGeometry(R * 0.93 - 0.05, R * 0.93 + 0.05, 160), AMBER, 0, 0.006, 0, false);
    outer.rotation.x = -Math.PI / 2;
    put(scene, new THREE.CylinderGeometry(R, R, 1.1, 96, 1, true), new THREE.MeshStandardMaterial({ color: 0x1b2147, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }), 0, 0.55, 0);
    for (let panel = 0; panel < 32; panel++) { const turn = panel / 32 * TAU, plate = put(scene, new THREE.BoxGeometry(R * 0.15, 0.62, 0.05), panel % 2 ? DARK : METAL, Math.cos(turn) * (R - 0.06), 0.52, Math.sin(turn) * (R - 0.06), false); plate.rotation.y = -turn + Math.PI / 2; }
    const rim = put(scene, new THREE.TorusGeometry(R - 0.03, 0.07, 8, 160), CYAN, 0, 1.12, 0, false);
    rim.rotation.x = Math.PI / 2;
    for (let rib = 0; rib < 8; rib++) put(scene, new THREE.TorusGeometry(R, 0.15, 6, 72, Math.PI), METAL, 0, 0, 0, kit.fine).rotation.y = rib * Math.PI / 8;
    [0.5, 0.86].forEach(function (lift) { const hoop = put(scene, new THREE.TorusGeometry(R * Math.sqrt(1 - lift * lift), 0.11, 6, 96), METAL, 0, R * lift, 0, false); hoop.rotation.x = Math.PI / 2; });
    put(scene, new THREE.SphereGeometry(R + 0.1, 48, 20, 0, TAU, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7fb2ff, transparent: true, opacity: 0.05, side: THREE.BackSide, depthWrite: false }), 0, 0, 0, false);

    // In the middle: a globe of light on its stand.
    put(scene, new THREE.CylinderGeometry(1.7, 2.0, 0.5, 40), METAL, 0, 0.25, 0);
    const base = put(scene, new THREE.TorusGeometry(1.72, 0.06, 8, 64), CYAN, 0, 0.52, 0, false);
    base.rotation.x = Math.PI / 2;
    const globe = put(scene, new THREE.IcosahedronGeometry(1.3, 2), new THREE.MeshBasicMaterial({ color: 0x5fe6ff, wireframe: true, transparent: true, opacity: 0.85 }), 0, 2.5, 0, false);
    const core = put(scene, new THREE.SphereGeometry(0.85, 24, 16), new THREE.MeshBasicMaterial({ color: 0x1b6dff, transparent: true, opacity: 0.35 }), 0, 2.5, 0, false);
    const orbits = [[1.75, 0.5, 0xffa63d], [2.05, -0.9, 0xff5fd2]].map(function (spec) {
      const ring = new THREE.Group();
      ring.position.set(0, 2.5, 0); ring.rotation.set(spec[1], 0, spec[1] * 0.6);
      put(ring, new THREE.TorusGeometry(spec[0], 0.018, 6, 96), new THREE.MeshBasicMaterial({ color: spec[2], transparent: true, opacity: 0.7 }), 0, 0, 0, false);
      put(ring, new THREE.SphereGeometry(0.09, 12, 10), solid(0x111111, 0.4, 0, spec[2], 3), spec[0], 0, 0, false);
      scene.add(ring);
      return ring;
    });
    world.rounds.push({ x: 0, z: 0, r: 2.05 });
    // Dust that hangs in the air under the dome and drifts in the light.
    const motes = new THREE.BufferGeometry(), specks = new Float32Array(260 * 3);
    for (let n = 0; n < 260; n++) { const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * (R - 1); specks[n * 3] = Math.cos(turn) * far; specks[n * 3 + 1] = 0.4 + Math.random() * 7; specks[n * 3 + 2] = Math.sin(turn) * far; }
    motes.setAttribute("position", new THREE.BufferAttribute(specks, 3));
    const haze = new THREE.Points(motes, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 0.07, map: P3.speck(THREE), transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(haze);

    // Six planters with plants that glow.
    const pot = new THREE.LatheGeometry([[0.0, 0], [0.62, 0], [0.86, 0.3], [0.95, 0.72], [0.8, 0.8], [0.0, 0.8]].map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 28);
    const bulbs = [0xff5fd2, 0x5fe6ff, 0xb6ff5f];
    for (let n = 0; n < 6; n++) {
      const turn = n / 6 * TAU + 0.52, x = Math.cos(turn) * R * 0.52, z = Math.sin(turn) * R * 0.52, plant = new THREE.Group();
      plant.position.set(x, 0, z);
      put(plant, pot, WHITE, 0, 0, 0);
      put(plant, new THREE.CylinderGeometry(0.78, 0.78, 0.06, 24), solid(0x2b1c12, 1), 0, 0.78, 0, false);
      for (let leaf = 0; leaf < 6; leaf++) { const blade = put(plant, new THREE.SphereGeometry(0.42, 10, 8), solid(0x0f5a4a, 0.7), Math.cos(leaf * 1.05) * 0.4, 1.0, Math.sin(leaf * 1.05) * 0.4); blade.scale.set(1, 0.28, 0.5); blade.rotation.set(0.5, leaf * 1.05, 0.4); }
      for (let stalk = 0; stalk < 5; stalk++) {
        const lean = stalk * 1.26 + n, tall = 0.9 + (stalk % 3) * 0.35, sx = Math.cos(lean) * 0.26, sz = Math.sin(lean) * 0.26;
        const stem = put(plant, new THREE.CylinderGeometry(0.025, 0.035, tall, 6), solid(0x1d7a55, 0.8), sx, 0.8 + tall / 2, sz, false);
        stem.rotation.set(Math.sin(lean) * 0.18, 0, -Math.cos(lean) * 0.18);
        const colour = bulbs[(stalk + n) % 3];
        put(plant, new THREE.SphereGeometry(0.13, 12, 10), solid(0x111111, 0.4, 0, colour, 2.4), sx * 1.5, 0.84 + tall, sz * 1.5, false);      // these glow by themselves, also when the power is cut
      }
      scene.add(plant);
      world.rounds.push({ x: x, z: z, r: 1.0 });
    }
    // Everything that stands on the deck comes from two kits of Kenney's (the owner chose their look, 15 Dec 2026); the station kit is
    // built small, so its pieces are made about twice as big to fit a person. What stands firm is as big for the pod as it looks
    // (stand): nothing on the deck can be driven through.
    // Seats: three chairs in a row at four places.
    [[0.76, 0], [-0.76, 0], [0, 0.76], [0, -0.76]].forEach(function (place) {
      const along = place[0] !== 0, x = place[0] * R, z = place[1] * R, facing = Math.atan2(-place[0], -place[1]);
      [-0.9, 0, 0.9].forEach(function (off) { stand("station/chair-cushion", x + (along ? 0 : off), z + (along ? off : 0), facing, 2.1); });
    });
    // Three control desks near the rim: a wide console, a terminal and a screen, and at two of them somebody at work.
    [0.9, 2.4, 3.95].forEach(function (turn, n) {
      const x = Math.cos(turn) * R * 0.86, z = Math.sin(turn) * R * 0.86, facing = Math.atan2(-Math.cos(turn), -Math.sin(turn)), side = [Math.cos(facing), -Math.sin(facing)], inward = [-Math.cos(turn), -Math.sin(turn)];
      stand("station/computer-wide", x, z, facing, 2);
      stand("station/computer", x + side[0] * 1.4, z + side[1] * 1.4, facing - 0.45, 2);
      stand("station/display-wall", x - side[0] * 1.35, z - side[1] * 1.35, facing + 0.45, 2);
      if (n < 2) stand("space/astronaut" + (n ? "B" : "A"), x + inward[0] * 1.45, z + inward[1] * 1.45, facing, 2.2, 0.8);
      const glow = new THREE.PointLight(0x6fdcff, 14, 7, 1.6);    // the light of the screens on what stands around
      glow.position.set(x * 0.93, 1.5, z * 0.93); scene.add(glow); lit.push([glow, 14]);
    });
    // A dish with its generator, and two tables that show a planet.
    const dish = { x: Math.cos(5.5) * R * 0.8, z: Math.sin(5.5) * R * 0.8 };
    stand("space/satelliteDish_detailed", dish.x, dish.z, 0.8, 2.6, 1);
    stand("space/machine_generator", dish.x + 1.7, dish.z + 0.6, 0.3, 2);
    [2.09, 5.24].forEach(function (turn) {
      const x = Math.cos(turn) * R * 0.33, z = Math.sin(turn) * R * 0.33;
      stand("station/table-display", x, z, -turn, 1.6);
      made("station/table-display-planet", x, 0.95, z, -turn, 1.5);
    });
    // The cargo: containers that stand about loose, between a row of seats and a desk. They are real bodies: the pod can push them
    // over, and the one that lies on its side rolls.
    const cargo = { x: Math.cos(0.45) * R * 0.74, z: Math.sin(0.45) * R * 0.74 };
    const drums = [["station/container", 0, 0], ["station/container", 1.3, 0.2], ["station/container-wide", -1.35, 0.3], ["station/container-tall", 0.3, 1.6], ["station/container", -0.9, -1.3]]
      .map(function (spec) { return made(spec[0], cargo.x + spec[1], null, cargo.z + spec[2], spec[1], 2); }).filter(Boolean);
    const tanks = [[1.9, -1.4, 0.7]].map(function (spec) { return made("station/container-flat", cargo.x + spec[0], null, cargo.z + spec[1], spec[2], 2); }).filter(Boolean);
    const skips = [[-2.3, 1.7, 0.4]].map(function (spec) { return made("station/skip", cargo.x + spec[0], null, cargo.z + spec[1], spec[2], 2); }).filter(Boolean);
    const warm = new THREE.PointLight(0xffb070, 30, 11, 1.5);     // a warm lamp over the cargo
    warm.position.set(cargo.x * 0.9, 3.2, cargo.z * 0.9); scene.add(warm); lit.push([warm, 30]);
    if (!o.cannon) world.boxes.push(P3.box(cargo.x - 0.2, cargo.z + 0.1, 3.4, 3.0, 0));      // without physics the cargo just stands in the way
    // The airlock: a door in its frame at the rim, and a lamp over it that turns red when it opens.
    const lock = { x: 0, z: -(R - 0.5) };
    stand("station/wall-door-wide", lock.x, lock.z - 0.35, 0, 3.6);
    made("station/door-double", lock.x, null, lock.z - 0.3, 0, 3.6);
    const lamp = put(scene, new THREE.BoxGeometry(2.6, 0.14, 0.3), solid(0x220505, 0.4, 0, 0x37ff8b, 1.6), lock.x, 3.75, lock.z - 0.2, false);

    // ── The dust ──────────────────────────────────────────────────────────
    const side = Math.ceil(R * 2), floor = P3.Floor(THREE, { width: side, depth: side, cell: 0.125, most: 12, relief: [0.012, 0.09], bump: 1.8, thick: 6, sticky: 2.5, looks: [      // dust heaps up to twelve layers, a metre high; slime gathers six layers thick and is two and a half times the work
      { map: texture(paint(256, 256, grain), side / 3.2), roughness: 1, metalness: 0 },
      { color: 0x9be22d, roughness: 0.12, metalness: 0, emissive: 0x1d3a00, emissiveIntensity: 0.6 }] });
    floor.meshes.forEach(function (mesh) { scene.add(mesh); });
    const nav = P3.Nav(floor, world, 1.3, side, side), START = { x: R * 0.15, z: R * 0.26, heading: Math.atan2(-0.15, -0.26) };      // between two planters, looking at the globe in the middle
    const reach = P3.Reach(world, SHAPE, { z: 1.02, r: 1.22 }, side, side, START), firm = { radius: 1e9, rounds: world.rounds, boxes: world.boxes };      // firm: what stands, without the rim
    floor.shape(function (x, z) { const gap = P3.gap(world, x, z); return gap > 0.02 && reach(x, z) ? Math.min(1, 0.2 + gap / 0.3) : 0; });      // dust lies only where the brushes can get to (a round can always be finished), and thins out right beside what stands
    // The deck in sixteen parts, like slices of a cake: when one is clean, its lamp on the rim comes on and a note sounds.
    const part = new Uint8Array(floor.cols * floor.rows), parts = [];
    for (let index = 0; index < part.length; index++) part[index] = Math.floor(((Math.atan2(floor.z(index), floor.x(index)) - 0.196 + TAU * 2) % TAU) / TAU * 16) % 16;
    for (let n = 0; n < 16; n++) parts.push({ full: 0, dirt: 0, clean: false });
    function survey(first) {
      parts.forEach(function (slice) { slice.dirt = 0; });
      for (let index = 0; index < part.length; index++) if (floor.open[index]) parts[part[index]].dirt += floor.dust[index] + floor.slime[index];
      if (first) parts.forEach(function (slice) { slice.full = Math.max(1, slice.dirt); });
    }
    let full = 1, unit = 1;                                       // the dust of a deck that is all dusty, and what one square of it counts as
    function dusty(snapshot) {
      floor.fill(function (x, z) { return 0.86 + 0.14 * Math.sin(x * 1.7 + Math.cos(z * 1.3) * 2) * Math.cos(z * 2.1); });
      full = floor.sum; unit = TOTAL / full;
      survey(true);
      if (snapshot) floor.unpack(snapshot);
      survey(false);
      parts.forEach(function (slice, n) { slice.clean = slice.dirt < slice.full * 0.012; lamps[n].material.emissive.set(slice.clean ? 0x9dffcf : 0x3b4a7a); lamps[n].material.emissiveIntensity = slice.clean ? 3.2 : 1.2; });
      cleaned = parts.filter(function (slice) { return slice.clean; }).length;
      nav.survey();
    }

    // ── What is reflected in the clean deck ───────────────────────────────
    let glass = null;
    if (extras) {                                                 // the fine picture: the clean deck really mirrors what stands on it and the stars above
      glass = new extras.Reflector(new THREE.CircleGeometry(R, 96), { clipBias: 0.003, textureWidth: 1024, textureHeight: 1024, color: 0xa9b6dc });
      glass.rotation.x = -Math.PI / 2; glass.position.y = -0.005;
      scene.add(glass);
      Object.assign(deckLook, { transparent: true, opacity: 0.58 });
      kit.glow(extras, 0.55, 0.5, 1.1);
    }
    function mirror() {
      const target = new THREE.WebGLCubeRenderTarget(256), eye = new THREE.CubeCamera(0.5, 2500, target), maker = new THREE.PMREMGenerator(kit.renderer);
      eye.position.set(0, 1.3, 0);
      const hidden = [deck, glass].concat(floor.meshes).filter(Boolean);
      hidden.forEach(function (mesh) { mesh.visible = false; });
      eye.update(kit.renderer, scene);
      hidden.forEach(function (mesh) { mesh.visible = true; });
      const map = maker.fromCubemap(target.texture).texture;
      scene.environment = map; scene.environmentIntensity = 0.55;
      deckLook.envMap = map;
      maker.dispose(); target.dispose();
    }

    // ── The pod ───────────────────────────────────────────────────────────
    const rider = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE }), pod = new THREE.Group(), body = new THREE.Group();
    pod.add(body); scene.add(pod);
    // The pod is our own design, not a model of a kit: the owner tried a kit's craft as its body and wanted ours back ("our original was much better", 15 Dec 2026).
    const hull = put(body, new THREE.CapsuleGeometry(0.56, 1.0, 8, 20), solid(0xf4f7ff, 0.22, 0.15), 0, 0.5, -0.05);
    hull.rotation.x = Math.PI / 2; hull.scale.set(1.3, 1, 0.62);
    put(body, new THREE.BoxGeometry(1.5, 0.1, 0.5), solid(0xff7a1a, 0.4, 0.1), 0, 0.46, -0.55);
    put(body, new THREE.SphereGeometry(0.44, 24, 14, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7fe3ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.5 }), 0, 0.66, 0.12, false);
    put(body, new THREE.SphereGeometry(0.2, 16, 12), solid(0xffb020, 0.4), 0, 0.78, 0.1, false);
    // The front is a sweeper head: a cowl with the intake in its middle, two round brushes whose bristles reach the floor, each under
    // a guard, a strip of light along the lip and a lamp on each shoulder. What glows on it (brushLook) turns red when the brushes jam.
    const brushLook = solid(0x0b3a4a, 0.5, 0.1, 0x38e8ff, 1.4), shell = solid(0xf4f7ff, 0.22, 0.15), navy = solid(0x2a3360, 0.4, 0.6);
    brushLook.side = THREE.DoubleSide;
    const cowl = put(body, new THREE.CapsuleGeometry(0.15, 1.72, 6, 18), navy, 0, 0.29, 0.98);      // it ends under the lamps
    cowl.rotation.z = Math.PI / 2; cowl.scale.set(0.8, 1, 1.55);
    const lid = put(body, new THREE.CapsuleGeometry(0.13, 1.25, 6, 18), shell, 0, 0.38, 0.93);      // a white lid on it, like the hull
    lid.rotation.z = Math.PI / 2; lid.scale.set(0.55, 1, 1.3);
    [-0.45, 0.45].forEach(function (x) { put(body, new THREE.BoxGeometry(0.16, 0.09, 0.44), shell, x, 0.42, 0.72).rotation.x = 0.22; });      // two arms hold the head to the hull
    put(body, new THREE.BoxGeometry(0.6, 0.085, 0.05), solid(0x05070f, 0.6, 0.2), 0, 0.275, 1.2, false);      // the intake: a dark mouth
    put(body, new THREE.BoxGeometry(0.7, 0.022, 0.07), brushLook, 0, 0.33, 1.185, false);      // under a lit lip
    const brushes = [-0.62, 0.62].map(function (x) {
      const brush = put(body, new THREE.CylinderGeometry(0.5, 0.5, 0.035, 28), navy, x, 0.02, 1.02, false);      // the plate that turns
      put(brush, new THREE.CylinderGeometry(0.56, 0.5, 0.13, 28, 1, true), brushLook, 0, -0.065, 0, false);      // its skirt
      put(brush, new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10), METAL, 0, 0.1, 0, false);      // the shaft up into the cowl
      put(brush, new THREE.CylinderGeometry(0.14, 0.17, 0.07, 14), METAL, 0, 0.04, 0, false);
      for (let n = 0; n < 3; n++) { const arm = put(brush, new THREE.BoxGeometry(0.07, 0.025, 0.4), WHITE, Math.cos(n * 2.094) * 0.28, 0.025, Math.sin(n * 2.094) * 0.28, false); arm.rotation.y = -n * 2.094 + Math.PI / 2; }      // three arms show that it turns
      for (let n = 0; n < 14; n++) {                              // and fourteen tufts of bristles lean out and down to the floor
        const turn = n * 0.449, tuft = put(brush, new THREE.BoxGeometry(0.045, 0.14, 0.045), WHITE, Math.cos(turn) * 0.54, -0.1, Math.sin(turn) * 0.54, false);
        tuft.rotation.set(Math.sin(turn) * 0.35, 0, -Math.cos(turn) * 0.35);
      }
      const guard = put(body, new THREE.TorusGeometry(0.6, 0.028, 6, 26, Math.PI), shell, x, 0.13, 1.02, false);      // a guard round its front half
      guard.rotation.x = Math.PI / 2;
      return brush;
    });
    [-0.62, 0.62].forEach(function (x) { put(body, new THREE.CylinderGeometry(0.2, 0.26, 0.5, 14), METAL, x, 0.42, -0.86).rotation.x = Math.PI / 2; put(body, new THREE.CircleGeometry(0.17, 14), solid(0x06243a, 0.3, 0, 0x4fd8ff, 3), x, 0.42, -1.115, false).rotation.y = Math.PI; });
    [-0.93, 0.93].forEach(function (x) {                          // a lamp on each shoulder of the head: a housing, a lens, a bright ring, and the glare of its light
      put(body, new THREE.CylinderGeometry(0.105, 0.085, 0.15, 16), METAL, x, 0.46, 1.0).rotation.x = Math.PI / 2;
      put(body, new THREE.CircleGeometry(0.088, 18), solid(0x333333, 0.2, 0, 0xfff4d6, 3.2), x, 0.46, 1.077, false);
      put(body, new THREE.TorusGeometry(0.094, 0.014, 6, 22), solid(0xdfe6f5, 0.2, 0.9), x, 0.46, 1.077, false);
      const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: P3.speck(THREE), color: 0xfff1cf, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
      glare.position.set(x, 0.46, 1.1); glare.scale.setScalar(0.42); body.add(glare);
    });
    [[-0.6, 0.55], [0.6, 0.55], [-0.6, -0.6], [0.6, -0.6]].forEach(function (at) { put(body, new THREE.CylinderGeometry(0.2, 0.16, 0.07, 16), METAL, at[0], 0.2, at[1], false); put(body, new THREE.CircleGeometry(0.15, 16), solid(0x06243a, 0.3, 0, 0x4fd8ff, 2.2), at[0], 0.162, at[1], false).rotation.x = Math.PI / 2; });
    const bar = put(body, new THREE.BoxGeometry(1.55, 0.03, 0.03), brushLook, 0, 0.365, 1.172, false);      // the strip of light along the lip
    [-0.36, 0.36].forEach(function (x) { put(body, new THREE.BoxGeometry(0.02, 0.02, 1.5), DARK, x, 0.83 - Math.abs(x) * 0.42, -0.05, false); });
    put(body, new THREE.TorusGeometry(0.45, 0.025, 6, 32), METAL, 0, 0.67, 0.12, false).rotation.x = Math.PI / 2;
    const jets = [-0.62, 0.62].map(function (x) { const jet = put(body, new THREE.ConeGeometry(0.16, 0.9, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x6fdcff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), x, 0.42, -1.55, false); jet.rotation.x = -Math.PI / 2; return jet; });
    put(body, new THREE.CylinderGeometry(0.012, 0.02, 0.7, 6), METAL, -0.34, 1.05, -0.5, false);
    const tip = put(body, new THREE.SphereGeometry(0.05, 8, 6), solid(0x220505, 0.4, 0, 0xff4040, 3), -0.34, 1.42, -0.5, false);
    [-1, 1].forEach(function (way) { const fin = put(body, new THREE.BoxGeometry(0.06, 0.34, 0.62), solid(0xff7a1a, 0.4, 0.1), way * 0.78, 0.62, -0.62); fin.rotation.z = -way * 0.5; });
    const halo = put(pod, new THREE.RingGeometry(0.95, 1.12, 48), new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }), 0, 0.03, 0, false);
    halo.rotation.x = -Math.PI / 2;
    const beam = new THREE.SpotLight(0xffffff, 26, 14, 0.55, 0.7, 1.4), under = new THREE.PointLight(0x38e8ff, 8, 5, 1.6);
    beam.position.set(0, 1.1, 0.6); beam.target.position.set(0, 0, 6); under.position.set(0, 0.25, 0);
    beam.castShadow = kit.fine;                                   // the headlight throws shadows: a heap, a ball or a pin in its light has a dark side and a long shadow behind it
    beam.shadow.mapSize.set(1024, 1024); beam.shadow.camera.near = 0.5; beam.shadow.camera.far = 15; beam.shadow.bias = -0.003; beam.shadow.radius = 3;
    pod.add(beam, beam.target, under);

    // ── Helpers, trouble makers and what else moves ───────────────────────
    const sparks = P3.Sparks(THREE, scene, 900), drones = [], crews = [], waves = [], blobs = [], badges = [], clouds = [], meteors = [], credits = {};
    const droneBody = new THREE.CylinderGeometry(0.34, 0.42, 0.16, 20), droneEye = new THREE.SphereGeometry(0.17, 14, 10, 0, TAU, 0, Math.PI / 2), droneRing = new THREE.TorusGeometry(0.36, 0.05, 6, 20);
    const credit = function (who, cleaned, dirtied) {
      if (!who) return;
      const row = credits[who.username] || (credits[who.username] = [0, 0]);
      row[0] += cleaned * unit; row[1] += dirtied * unit;
    };
    function drone(who, seconds, lane) {                          // a helper with its sender's name; a crew member has a lane to fly instead of a mind of its own
      const group = new THREE.Group(), colour = new THREE.Color().setHSL(hue(who ? who.username : "tiknova") / 360, 0.85, 0.6), from = Math.random() * TAU;
      put(group, droneBody, WHITE, 0, 0, 0);
      put(group, droneEye, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: colour, emissiveIntensity: 2.6, roughness: 0.3 }), 0, 0.08, 0, false);
      const ring = put(group, droneRing, brushLook, 0, -0.1, 0, false);
      ring.rotation.x = Math.PI / 2;
      if (who && who.nickname) { const name = P3.label(THREE, who.nickname, "#fde68a"); name.position.y = 0.85; group.add(name); }
      const item = { group: group, ring: ring, who: who, until: performance.now() + seconds * 1000, x: Math.cos(from) * (R - 1), z: Math.sin(from) * (R - 1), aim: null, lane: lane || null, colour: [colour.r, colour.g, colour.b] };
      if (lane) { item.x = lane.x0; item.z = lane.z0; }
      group.position.set(item.x, 0.45, item.z);
      scene.add(group);
      (lane ? crews : drones).push(item);
      return item;
    }
    function blob(who) {                                          // slime that crawls about and leaves its trail; the pod can run it over
      const group = new THREE.Group(), from = Math.random() * TAU, look = new THREE.MeshStandardMaterial({ color: 0x9be22d, roughness: 0.1, transparent: true, opacity: 0.9, emissive: 0x244a00, emissiveIntensity: 0.8 });
      put(group, new THREE.SphereGeometry(0.7, 20, 14), look, 0, 0.42, 0).scale.set(1, 0.62, 1);
      [-0.22, 0.22].forEach(function (x) { put(group, new THREE.SphereGeometry(0.13, 10, 8), WHITE, x, 0.62, 0.5, false); put(group, new THREE.SphereGeometry(0.06, 8, 6), solid(0x0a0a0a, 0.3), x, 0.63, 0.61, false); });
      const item = { group: group, who: who, until: performance.now() + 16000, x: Math.cos(from) * R * 0.6, z: Math.sin(from) * R * 0.6, turn: from + Math.PI, next: 0 };
      group.position.set(item.x, 0, item.z);
      scene.add(group);
      blobs.push(item);
    }
    function badge(who) {                                         // a viewer's name badge, lost under the dust
      for (let attempt = 0; attempt < 40; attempt++) {
        const turn = Math.random() * TAU, far = (0.25 + Math.random() * 0.6) * R, x = Math.cos(turn) * far, z = Math.sin(turn) * far;
        if (floor.at(x, z) < 0.5 || Math.hypot(x - rider.x, z - rider.z) < 5) continue;
        const group = new THREE.Group(), colour = new THREE.Color().setHSL(hue(who.username) / 360, 0.9, 0.6);
        put(group, new THREE.CylinderGeometry(0.3, 0.3, 0.02, 6), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: colour, emissiveIntensity: 1.2, roughness: 0.3 }), 0, 0.004, 0, false);
        const name = P3.label(THREE, who.nickname, "#a5f3fc");
        name.position.y = 0.9; group.add(name);
        group.position.set(x, 0, z);
        scene.add(group);
        badges.push({ group: group, name: name, who: who, x: x, z: z, found: 0 });
        return;
      }
    }
    // Loose things, for the joy of it: five balls that roll, a stack of cargo and six pins that fall over. They are real
    // bodies with weight (cannon-es): the pod pushes them, they knock each other, they come to rest. They are put
    // back where they stood when a round starts.
    const C = o.cannon, loose = [], stirred = [];
    let space = null, hull3 = null, knocked = 0, headed = 0, falling = 0, gale = null, storm = 0;
    // Dust in the air. A grain that carries dust (load) lays it down where it lands; one that brings new dirt (spot) puts it on the
    // floor there, in its sender's name. So nothing that is thrown is lost, and what falls from above lies where it really fell.
    const grains = P3.Grains(THREE, scene, 2600, function (grain) {
      if (grain.load) floor.drop(grain.x, grain.z, grain.load, grain.kind, grain.kind ? 0.22 : 0.3);
      if (grain.spot) { falling -= 1; credit(grain.who, 0, floor.add(grain.x, grain.z, grain.spot[0], grain.spot[1], grain.kind, true)); }      // on top of what lies there: gift after gift, the heaps grow
    });
    const mist = P3.Grains(THREE, scene, 500, null, 0.8);         // fine dust: big soft puffs that hang in the air for a moment and are gone
    function billow(x, y, z, vx, vy, vz, life, strength) { mist.one({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, colour: [DUST[0], DUST[1], DUST[2], strength || 0.22], fall: 0.06, drag: 2.4, bounces: 0, life: life }); }
    const intake = { x: 0, y: 0.3, z: 0 };                        // where the pod sucks in what its brushes loosen
    function puff(x, z, radius, count, power) {                   // something stirs up the dust that lies at a place: it flies up and comes down again
      floor.clean(x, z, radius, count * 1.2);
      const dust = floor.took[0], slime = floor.took[1];
      if (slime > 0) floor.drop(x, z, slime, 1, radius);          // slime does not fly: it stays
      if (dust <= 0.3) { if (dust > 0) floor.drop(x, z, dust, 0, radius); return; }
      const many = Math.min(count, Math.ceil(dust / 0.5));
      for (let n = 0; n < many; n++) {
        const turn = Math.random() * TAU, far = Math.random() * radius, speed = power * (0.4 + Math.random() * 0.6);
        if (!grains.one({ x: x + Math.cos(turn) * far, y: 0.06, z: z + Math.sin(turn) * far, vx: Math.cos(turn) * speed, vy: power * (0.5 + Math.random() * 0.7), vz: Math.sin(turn) * speed, colour: DUST, fall: 0.8, drag: 1.4, load: dust / many })) floor.drop(x, z, dust / many, 0, radius);
        if (n % 2 === 0) billow(x + Math.cos(turn) * far, 0.2, z + Math.sin(turn) * far, Math.cos(turn) * speed * 0.6, 0.5 + Math.random() * 0.6, Math.sin(turn) * speed * 0.6, 0.8 + Math.random() * 0.5);
      }
    }
    function kick(x, z, inner, outer, power) {                    // a blast throws what lies loose away from a place
      loose.forEach(function (item) {
        const dx = item.body.position.x - x, dz = item.body.position.z - z, far = Math.hypot(dx, dz) || 0.01;
        if (far < inner || far >= outer) return;
        const go = power / (1 + item.body.mass * 0.2);
        item.body.wakeUp();
        item.body.velocity.x += dx / far * go; item.body.velocity.y += go * 0.3; item.body.velocity.z += dz / far * go;
        item.body.angularVelocity.x += (Math.random() - 0.5) * go; item.body.angularVelocity.z += (Math.random() - 0.5) * go;
      });
    }
    function podOver(x, z, room) {                                // is the pod over a place (with a little room around it)?
      const sin = Math.sin(rider.heading), cos = Math.cos(rider.heading);
      for (let k = 0; k < SHAPE.length; k++) { const part = SHAPE[k]; if (Math.hypot(rider.x + part.x * cos + part.z * sin - x, rider.z + part.z * cos - part.x * sin - z) < part.r + room) return true; }
      return false;
    }
    if (C) {
      space = new C.World({ gravity: new C.Vec3(0, -9.82, 0) });
      space.allowSleep = true;
      Object.assign(space.defaultContactMaterial, { friction: 0.22, restitution: 0.32 });
      const still = function (shape, x, y, z, turn) { const body = new C.Body({ type: C.Body.STATIC, shape: shape }); body.position.set(x, y, z); if (turn) body.quaternion.setFromEuler(turn[0], turn[1], turn[2]); space.addBody(body); };
      still(new C.Plane(), 0, 0, 0, [-Math.PI / 2, 0, 0]);
      for (let n = 0; n < 32; n++) { const turn = n / 32 * TAU; still(new C.Box(new C.Vec3(R * 0.11, 1.5, 0.3)), Math.cos(turn) * (R - 0.15), 1.5, Math.sin(turn) * (R - 0.15), [0, -turn + Math.PI / 2, 0]); }      // a wall along the posts of the rim
      world.rounds.forEach(function (thing) { still(new C.Cylinder(thing.r, thing.r, 2.4, 14), thing.x, 1.2, thing.z); });      // whatever stands firm for the pod stands firm for what rolls
      world.boxes.forEach(function (box) { still(new C.Box(new C.Vec3(box.hx, 1.2, box.hz)), box.x, 1.2, box.z, [0, box.turn, 0]); });
      hull3 = new C.Body({ type: C.Body.KINEMATIC, allowSleep: false });      // the pod: it moves as the streamer drives, and pushes with the same shape it bumps with.
      // It must never fall asleep: a body that sleeps is not woken by being moved, and a pod that had stood still for a second went through everything loose.
      SHAPE.forEach(function (part) { hull3.addShape(new C.Sphere(part.r), new C.Vec3(part.x, part.r, part.z)); });
      space.addBody(hull3);
      const body = function (mesh, shape, mass, sound, damping, reach, long, lying) {      // reach: how big it is seen from above; long: how far its ends are from its middle, if it is longer than wide
        const item = new C.Body({ mass: mass, linearDamping: damping, angularDamping: damping, sleepSpeedLimit: 0.12, sleepTimeLimit: 0.8 });
        item.addShape(shape, new C.Vec3(0, 0, 0), lying ? new C.Quaternion().setFromEuler(Math.PI / 2, 0, 0) : undefined);      // a drum that lies has its round side on the deck
        item.position.copy(mesh.position); item.quaternion.copy(mesh.quaternion);
        const entry = { body: item, mesh: mesh, home: mesh.position.clone(), turn: mesh.quaternion.clone(), reach: reach, long: long || 0, share: mass / (mass + 7), damping: damping, puffed: 0, soft: [] };
        for (let n = 0; n < (long ? 3 : 1); n++) entry.soft.push({ x: 0, z: 0, r: reach, share: entry.share, vx: 0, vz: 0 });      // what the pod feels of it: its size and weight, where it is and how it moves
        item.addEventListener("collide", function (event) {       // what it sounds like depends on how hard it was hit; a hard knock stirs up the dust it stands in
          const hard = Math.abs(event.contact.getImpactVelocityAlongNormal()), now = performance.now();
          if (hard > 1.1 && now - knocked > 110) { knocked = now; SFX.sample(sound + (1 + Math.floor(Math.random() * (sound === "bump-" ? 2 : 3))), { gain: Math.min(1, 0.25 + hard / 8), rate: 0.9 + Math.random() * 0.25 }); }
          if (hard > 2.2 && item.position.y < reach + 0.6 && now - entry.puffed > 350) { entry.puffed = now; stirred.push([item.position.x, item.position.z, reach + 0.3, Math.min(10, Math.round(hard * 2)), Math.min(3.2, hard * 0.6)]); }
        });
        space.addBody(item);
        loose.push(entry);
        mesh.updateMatrixWorld();
      };
      [0x38e8ff, 0xffa63d, 0xff5fd2, 0xb6ff5f, 0xffffff].forEach(function (colour, n) {      // five glass balls around the globe
        const turn = 0.42 + n * 1.257, mesh = put(scene, new THREE.SphereGeometry(0.42, 28, 18), solid(0xf4f7ff, 0.16, 0.2), Math.cos(turn) * R * 0.22, 0.42, Math.sin(turn) * R * 0.22);
        put(mesh, new THREE.TorusGeometry(0.425, 0.035, 8, 32), solid(0x111111, 0.4, 0, colour, 2.2), 0, 0, 0, false).rotation.x = Math.PI / 2;
        put(mesh, new THREE.TorusGeometry(0.425, 0.02, 8, 32), solid(0x111111, 0.4, 0, colour, 1.4), 0, 0, 0, false);
        body(mesh, new C.Sphere(0.42), 3, "glass-", 0.12, 0.42);
      });
      drums.forEach(function (drum) { const wide = drum.size.x * 0.46; body(drum.group, new C.Cylinder(wide, wide, drum.size.y, 12), 5, "bump-", 0.22, wide); });
      tanks.forEach(function (tank) { const wide = tank.size.x * 0.48, long = Math.max(tank.size.z, tank.size.x) * 0.96; body(tank.group, new C.Cylinder(wide, wide, long, 12), 6, "bump-", 0.1, wide, long / 2 - wide, true); });
      skips.forEach(function (skip) { body(skip.group, new C.Box(new C.Vec3(skip.size.x / 2, skip.size.y / 2, skip.size.z / 2)), 14, "bump-", 0.3, skip.size.x / 2, skip.size.z / 2 - skip.size.x / 2 + 0.15); });
      const alley = 3.45, pinLook = solid(0xf4f7ff, 0.3, 0.1), stripe = solid(0x111111, 0.4, 0, 0xff5fd2, 1.8);      // six pins in a triangle, waiting to be bowled over
      [[0, 0], [-0.3, 0.55], [0.3, 0.55], [-0.6, 1.1], [0, 1.1], [0.6, 1.1]].forEach(function (spot) {
        const far = R * 0.5 + spot[1], x = Math.cos(alley) * far - Math.sin(alley) * spot[0], z = Math.sin(alley) * far + Math.cos(alley) * spot[0];
        const pin = put(scene, new THREE.CylinderGeometry(0.1, 0.17, 0.8, 16), pinLook, x, 0.4, z);
        put(pin, new THREE.SphereGeometry(0.12, 14, 10), pinLook, 0, 0.42, 0);
        put(pin, new THREE.CylinderGeometry(0.135, 0.15, 0.08, 16), stripe, 0, 0.12, 0, false);
        body(pin, new C.Cylinder(0.11, 0.17, 0.8, 10), 1.1, "pin-", 0.25, 0.17);
      });
    }
    const AHEAD = C ? new C.Vec3(0, 0, 1) : null, spare = C ? new C.Vec3() : null;
    function settle() {                                           // everything loose back to where it stood
      loose.forEach(function (item) { item.body.position.copy(item.home); item.body.quaternion.copy(item.turn); item.body.velocity.setZero(); item.body.angularVelocity.setZero(); item.body.wakeUp(); });
    }
    function tumble(dt) {
      if (!space) return;
      hull3.position.set(rider.x, 0, rider.z); hull3.quaternion.setFromEuler(0, rider.heading, 0);
      hull3.velocity.set(rider.vx, 0, rider.vz); hull3.angularVelocity.set(0, dt > 0 ? wrap(rider.heading - headed) / dt : 0, 0);
      headed = rider.heading;
      space.fixedStep(1 / 60, 4);
      world.soft.length = 0;                                      // what the pod can run into, where it is now
      loose.forEach(function (item) {
        const at = item.body.position, speed = Math.hypot(item.body.velocity.x, item.body.velocity.z);
        if (at.y < -2 || Math.hypot(at.x, at.z) > R + 3) { item.body.position.copy(item.home); item.body.velocity.setZero(); item.body.angularVelocity.setZero(); }      // out of the world: back home
        item.mesh.position.copy(at); item.mesh.quaternion.copy(item.body.quaternion);
        if (at.y > 1.7) return;
        const axis = item.long ? item.body.quaternion.vmult(AHEAD, spare) : null;      // a long thing is three round ones in a row
        item.soft.forEach(function (round, n) {
          const way = n ? n * 2 - 3 : 0;
          round.x = at.x + (axis ? axis.x * item.long * way : 0); round.z = at.z + (axis ? axis.z * item.long * way : 0); round.vx = item.body.velocity.x; round.vz = item.body.velocity.z;
          world.soft.push(round);
        });
        if (item.body.sleepState === 2 || speed < 0.35 || at.y > item.reach + 0.5) return;
        item.body.linearDamping = Math.min(0.97, item.damping + Math.min(4, floor.work(at.x, at.z)) * 0.45);      // dust brakes what rolls through it, a heap stops it; on the clean deck it runs on and on
        floor.plough(at.x, at.z, item.reach * 0.85, item.body.velocity.x / speed, item.body.velocity.z / speed, Math.min(0.5, speed * dt * 0.9));      // and it leaves its track in the dust
      });
      while (stirred.length) puff.apply(null, stirred.pop());
    }
    // Glints: a star of light that flashes where the deck has just come clean.
    const glintLook = texture(paint(64, 64, function (g) { const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32); fade.addColorStop(0, "#ffffff"); fade.addColorStop(0.2, "rgba(220,240,255,.7)"); fade.addColorStop(1, "rgba(200,230,255,0)"); g.fillStyle = fade; g.fillRect(0, 0, 64, 64); g.strokeStyle = "rgba(255,255,255,.95)"; g.lineWidth = 2; g.beginPath(); g.moveTo(32, 2); g.lineTo(32, 62); g.moveTo(2, 32); g.lineTo(62, 32); g.stroke(); }));
    const glints = [];
    for (let n = 0; n < 14; n++) { const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintLook, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })); flash.visible = false; scene.add(flash); glints.push({ sprite: flash, born: 0 }); }
    let glinted = 0;
    function glint(x, z, now, big) {
      const flash = glints[glinted++ % glints.length];
      flash.sprite.position.set(x, 0.12, z); flash.sprite.visible = true; flash.born = now; flash.size = big ? 1.6 : 0.5 + Math.random() * 0.5;
    }
    function remove(list, item) { scene.remove(item.group); list.splice(list.indexOf(item), 1); }
    function stands(x, z, room) { return P3.gap(firm, x, z) < room; }      // is something firm here (with a little room around it)?
    function lift(item, low, dt, now) {                           // a drone flies low over the deck and climbs over whatever is in its way: furniture, cargo, the pod
      let high = low;
      if (stands(item.x, item.z, 0.5)) high = 2.5;
      else if (podOver(item.x, item.z, 0.45)) high = 1.7;
      else for (let i = 0; i < world.soft.length; i++) if (Math.hypot(item.x - world.soft[i].x, item.z - world.soft[i].z) < world.soft[i].r + 0.45) { high = 2.3; break; }
      const before = item.high === undefined ? low : item.high;
      item.high = before + (high - before) * Math.min(1, dt * 4);
      return item.high + 0.05 * Math.sin(now / 300 + item.x);
    }
    const rockShape = new THREE.IcosahedronGeometry(0.3, 0), rockLook = solid(0x3a2a22, 0.8, 0, 0xff7a2a, 2.6);      // a meteor, glowing from its fall

    // ── The round ─────────────────────────────────────────────────────────
    let state = o.state, playing = false, elapsed = state.elapsed || 0, meter = state.meter, ready = state.ready, turbo = 0, jam = 0, dark = 0, mode = 0, last = performance.now(), shown = -1, written = "";
    let path = null, repath = 0, reverse = 0, slow = 0, surveyed = 0, mapped = 0, reports = 0, cranked = 0, tapped = 0, bumped = 0, tick = 0, cleaned = 0, sliced = 0, sweeping = 0, brush = null, hum = null, finishing = false, spin = 0, orbit = 0, shake = 0, load = 0, tapGoal = 0, tapPower = 0, tappedAt = 0;
    // Viewers who tap: their names rise from the pod, and their tapping powers the brushes for as long as it goes on.
    const cheers = [], named = new Map();
    function cheer(who, count, now) {
      const colour = new THREE.Color().setHSL(hue(who.username) / 360, 0.9, 0.66), turn = Math.random() * TAU;
      sparks.burst(rider.x + Math.cos(turn) * 1.1, 0.9, rider.z + Math.sin(turn) * 1.1, Math.min(9, 2 + Math.ceil(count / 4)), [colour.r, colour.g, colour.b], 3.2, 0.8, 2.5);
      if (cheers.length >= 5 || cheers.some(function (item) { return item.name === who.username; })) return;
      let name = named.get(who.username);
      if (!name) {
        if (named.size >= 60) { const oldest = named.keys().next().value, gone = named.get(oldest); named.delete(oldest); if (gone.material.map) gone.material.map.dispose(); gone.material.dispose(); }
        name = P3.label(THREE, who.nickname, "#" + colour.getHexString());
        named.set(who.username, name);
      }
      name.position.set(rider.x + Math.cos(turn) * 1.7, 1.5, rider.z + Math.sin(turn) * 1.7);
      scene.add(name);
      cheers.push({ name: who.username, sprite: name, born: now });
    }
    const skip = new Map(), input = P3.input(), map = o.map.getContext("2d"), chart = document.createElement("canvas");
    chart.width = floor.cols; chart.height = floor.rows;          // the map's picture of the dust: one dot for every square of the count
    const chartPaint = chart.getContext("2d"), chartData = chartPaint.createImageData(floor.cols, floor.rows);
    function clear() {
      [drones, crews, blobs, badges, clouds].forEach(function (list) { list.slice().forEach(function (item) { if (item.group) scene.remove(item.group); }); list.length = 0; });
      waves.length = 0;
      meteors.forEach(function (item) { scene.remove(item.rock); }); meteors.length = 0;
      grains.clear(); mist.clear(); falling = 0; gale = null; storm = 0; lamp.material.emissive.set(0x37ff8b);
      Object.keys(credits).forEach(function (name) { delete credits[name]; });
      turbo = jam = dark = 0; path = null; finishing = false; tapGoal = tapPower = 0;
      cheers.forEach(function (item) { scene.remove(item.sprite); }); cheers.length = 0;
    }
    function round(next, snapshot) {
      state = next;
      clear();
      dusty(snapshot);
      elapsed = snapshot ? next.elapsed || 0 : 0;
      Object.assign(rider, { x: START.x, z: START.z, heading: START.heading, speed: 0, vx: 0, vz: 0 });
      settle();
      shown = -1;
      playing = next.phase === "play";
      o.hud({ jam: 0 });
    }
    function say_(effect, who, trouble) { o.line(T.said[effect].replace("{0}", who ? who.nickname : T.streamer), trouble ? "#fda4af" : effect === "pulse" ? "#a5f3fc" : "#fde68a"); }

    /** What the server passes on: a gift's effect, the likes' charge, a name. */
    function event(data) {
      const who = data.who, times = data.times || 1, now = performance.now();
      if (data.effect === "charge") { meter = data.meter; ready = data.ready; return; }
      if (data.effect === "tap") {                               // viewers are tapping: how hard, and who
        tapGoal = data.power || 0; tappedAt = now;
        if (playing) (data.taps || []).forEach(function (tap) { cheer(tap.who, tap.count, now); });
        return;
      }
      if (!playing) return;
      if (data.effect === "name") { if (who && badges.length < 12) { badge(who); SFX.sample("badge"); } return; }
      const trouble = ["dust", "slime", "jam", "blackout", "storm", "airlock"].indexOf(data.effect) >= 0;
      say_(data.effect, who, trouble);
      SFX.sample(SOUND[data.effect], data.support === "tap" ? { gain: 0.5 } : undefined);
      if (data.effect === "drone") { for (let n = 0; n < times; n++) if (data.support !== "tap" || drones.length < 10) drone(who, data.support === "tap" ? 10 : data.support ? 15 : 30); }      // a tapper's own drone is a short visit, and ten at once are enough
      else if (data.effect === "turbo") turbo = Math.max(now, turbo) + 20000 * times;
      else if (data.effect === "crew") {
        for (let run = 0; run < times; run++) {
          const turn = Math.random() * TAU, dx = Math.cos(turn), dz = Math.sin(turn);
          for (let n = -1; n <= 1; n++) { const off = n * R * 0.5, reach = Math.sqrt(Math.max(1, R * R - off * off)) - 0.6; drone(who, 60, { x0: -dx * reach - dz * off, z0: -dz * reach + dx * off, x1: dx * reach - dz * off, z1: dz * reach + dx * off, t: -run * 0.5 - (n + 1) * 0.15 }); }
        }
      } else if (data.effect === "wave" || data.effect === "pulse") waves.push({ x: rider.x, z: rider.z, reach: R * (data.effect === "wave" ? 0.48 * Math.sqrt(times) : 0.21), age: 0, seconds: data.effect === "wave" ? 1.6 : 0.8, limit: data.effect === "wave" ? 0 : 2.5, who: who, done: 0, ring: null });      // the pulse takes the top off a heap, the wave takes all of it
      else if (data.effect === "dust") for (let n = 0; n < times; n++) clouds.push({ kind: "puff", who: who, at: now + n * 350 });
      else if (data.effect === "slime") for (let n = 0; n < times; n++) blob(who);
      else if (data.effect === "jam") { jam = Math.min(20, jam + 10 * times); cranked = now + 1000; o.hud({ jam: jam }); }
      else if (data.effect === "blackout") { dark = Math.max(now, dark) + 14000 * times; }
      else if (data.effect === "storm") for (let n = 0; n < 26 * times; n++) clouds.push({ kind: "storm", who: who, at: now + n * 160 });
      else if (data.effect === "airlock") { clouds.push({ kind: "blast", who: who, at: now + 500 }); shake = now + 900; lamp.material.emissive.set(0xff3030); }
    }
    function crank() {                                            // one blow against what is tangled in the brushes
      if (!jam) return;
      jam -= 1; cranked = performance.now() + 1000; shake = performance.now() + 160;
      SFX.sample("crank-" + (1 + jam % 3));
      o.hud({ jam: jam });
      if (!jam) { o.line(T.free, "#a5f3fc"); SFX.sample("free"); }
    }
    input.pressed.Space = input.pressed.Enter = function () { if (!playing) return; if (jam) crank(); else if (ready) o.session.post("pulse"); };
    input.pressed.KeyC = function () { mode = (mode + 1) % 3; };
    input.pressed.KeyQ = function () { o.auto(!state.autopilot); };      // auto mode on and off; the server keeps it, so the tab shows the same
    o.canvas.addEventListener("pointerdown", function () { window.focus(); if (playing && jam) crank(); });

    function drive(now, dt) {
      let steer = input.steer(), throttle = input.throttle();
      const hands = !state.autopilot || input.idle() < 2, fast = now < turbo, sweep = power * (fast ? 2.2 : 1) * (1 + 0.5 * tapPower) / TRACK, ax = Math.sin(rider.heading), az = Math.cos(rider.heading);      // sweep: the speed at which the brushes leave nothing behind
      // Dust is work: the thicker it lies before the brushes, the slower the pod goes, just as slow as they need to take all of it. So one
      // pass leaves the deck clean; over a thin film it is quicker, and on the clean deck it glides at full speed.
      const ahead = (floor.work(rider.x + ax * 2.4, rider.z + az * 2.4) + floor.work(rider.x + ax * 2.3 + az * 0.8, rider.z + az * 2.3 - ax * 0.8) + floor.work(rider.x + ax * 2.3 - az * 0.8, rider.z + az * 2.3 + ax * 0.8)) / 3;      // slime is sticky: it counts for more      // what lies just ahead of the brushes, untouched
      const under = (floor.work(rider.x + ax * 1.5 + az * 0.6, rider.z + az * 1.5 - ax * 0.6) + floor.work(rider.x + ax * 1.5 - az * 0.6, rider.z + az * 1.5 + ax * 0.6)) / 2;      // and what is under them: a heap it is digging into
      load += (Math.min(10, Math.max(ahead, under)) - load) * Math.min(1, dt * 6);
      rider.boost = (fast ? 1.3 : 1) * (jam ? 0.35 : load > 0.02 ? Math.max(0.09, Math.min(1, sweep / (load * 5.4 * (fast ? 1.3 : 1)))) : 1);
      if (!hands) {                                               // auto mode, and the streamer's hands are off the keys: the pod finds the dust by itself
        if (jam && now >= cranked) crank();
        if (now < reverse) { throttle = -0.7; steer = spin; }
        else {
          if (!path || !path.length || now >= repath) {
            nav.survey();
            skip.forEach(function (until, index) { if (now > until) skip.delete(index); else nav.worth[index] = 0; });
            path = nav.path(rider.x, rider.z, 1.5); repath = now + 1400;
          }
          while (path && path.length > 1 && Math.hypot(path[0].x - rider.x, path[0].z - rider.z) < 1.1) path.shift();
          if (path && path.length) {
            const aim = path[0], off = wrap(Math.atan2(aim.x - rider.x, aim.z - rider.z) - rider.heading);
            steer = Math.max(-1, Math.min(1, -off * 2.4));
            throttle = Math.abs(off) > 1.0 ? 0.22 : 0.9;
            slow = Math.abs(rider.speed) < 0.2 ? slow + dt : 0;
            if (slow > 1.5) { reverse = now + 800; spin = Math.random() < 0.5 ? -1 : 1; slow = 0; skip.set(nav.index(aim.x, aim.z), now + 12000); path = null; }      // it cannot get there: back out and try somewhere else
          } else throttle = 0;
        }
      }
      if (rider.step(dt, throttle, steer, world) && now - bumped > 400) { bumped = now; SFX.sample("bump-" + (1 + Math.floor(Math.random() * 2)), { gain: 0.8 }); }
      return steer;
    }
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      heavens.rotation.y += dt * 0.004;
      globe.rotation.y += dt * 0.5; globe.rotation.x += dt * 0.13; core.scale.setScalar(1 + 0.06 * Math.sin(now / 400));
      const cut = now < dark, level = cut ? 0.1 : 1;                // a power cut: the deck's own lights are nearly gone, an alarm light turns
      lit.forEach(function (pair) { pair[0].intensity += (pair[1] * (pair[0] === sun ? (cut ? 0.25 : 1) : level) - pair[0].intensity) * Math.min(1, dt * 4); });
      alarm.intensity = cut ? 220 * (0.5 + 0.5 * Math.sin(now / 230)) : 0;
      CYAN.emissiveIntensity = cut ? 0.1 : 1.6; AMBER.emissiveIntensity = cut ? 0.1 : 1.8;
      let steer = 0;
      if (now - tappedAt > 3000) tapGoal = 0;                     // nobody has been heard for a while: the power runs down
      tapPower += (tapGoal - tapPower) * Math.min(1, dt * 2.5);
      cheers.slice().forEach(function (item) {                    // a tapper's name rises from the pod and fades
        const age = (now - item.born) / 1500;
        if (age >= 1) { scene.remove(item.sprite); cheers.splice(cheers.indexOf(item), 1); return; }
        item.sprite.position.y = 1.5 + age * 1.4; item.sprite.material.opacity = Math.min(1, (1 - age) * 2.2);
      });
      if (playing && state.enabled) {
        elapsed += dt;
        steer = drive(now, dt);
        const fast = now < turbo, fx = Math.sin(rider.heading), fz = Math.cos(rider.heading);
        intake.x = rider.x + fx * 0.78; intake.z = rider.z + fz * 0.78;
        if (!jam) {                                               // the brushes: most of what they loosen is sucked into the pod; a little they throw ahead, and it lands again
          const bx = rider.x + fx * 1.02, bz = rider.z + fz * 1.02, removed = floor.clean(bx, bz, fast ? 1.6 : 1.22, power * (fast ? 2.2 : 1) * (1 + 0.5 * tapPower) * dt / (floor.cell * floor.cell));      // tapping gives the brushes up to half as much again
          const dust = floor.took[0], slime = floor.took[1], thrown = dust * Math.min(0.25, 0.08 + 0.02 * Math.abs(rider.speed)), flung = slime * 0.15, rx = fz, rz = -fx;
          sweeping += (removed / dt - sweeping) * Math.min(1, dt * 5);      // how hard the brushes are working right now
          if (thrown > 0.2) {                                     // a bow of dust ahead of the brushes: the faster the pod, the more
            const many = Math.min(3, Math.ceil(thrown / 0.7));
            for (let n = 0; n < many; n++) {
              const across = (Math.random() - 0.5) * 2.2, ahead = 1.4 + Math.random() * 2.2;
              if (!grains.one({ x: bx + rx * across * 0.5 + fx * 0.5, y: 0.08, z: bz + rz * across * 0.5 + fz * 0.5, vx: rider.vx + fx * ahead + rx * across * 0.6, vy: 1.3 + Math.random() * 1.5, vz: rider.vz + fz * ahead + rz * across * 0.6, colour: DUST, drag: 1.1, load: thrown / many })) floor.drop(bx + fx * 1.6, bz + fz * 1.6, thrown / many, 0);
              billow(bx + rx * across * 0.6 + fx * 0.5, 0.18, bz + rz * across * 0.6 + fz * 0.5, rider.vx * 0.8 + fx * ahead * 0.5 + rx * across * 0.6, 0.35 + Math.random() * 0.5, rider.vz * 0.8 + fz * ahead * 0.5 + rz * across * 0.6, 0.7 + Math.random() * 0.5);      // and the fine dust that hangs over it for a moment
            }
          }
          if (flung > 0.15) {                                     // slime sticks: the brushes fling drops of it out to the sides
            const way = Math.random() < 0.5 ? -1 : 1, out = 2.2 + Math.random() * 2.2;
            if (!grains.one({ x: bx + rx * way, y: 0.12, z: bz + rz * way, vx: rider.vx * 0.6 + rx * way * out, vy: 1.6 + Math.random() * 1.4, vz: rider.vz * 0.6 + rz * way * out, colour: SLIME, fall: 1.2, drag: 0.3, bounces: 0, load: flung, kind: 1 })) floor.drop(bx, bz, flung, 1);
          }
          if (removed > 0.4) {                                    // what is sucked in: grains that swirl under the brushes and into the pod
            for (let n = 0; n < Math.min(3, Math.ceil(removed / 2.5)); n++) {
              const turn = Math.random() * TAU, far = 0.45 + Math.random() * 0.65;
              grains.one({ x: bx + Math.cos(turn) * far, y: 0.05, z: bz + Math.sin(turn) * far, vx: rider.vx - Math.sin(turn) * 2.4, vy: 0.9, vz: rider.vz + Math.cos(turn) * 2.4, colour: slime > dust ? SLIME : fast ? [1, 0.75, 0.45] : DUST, life: 0.6, pull: intake });
            }
            if (Math.random() < 0.35) { const turn = Math.random() * TAU; sparks.one(bx + Math.cos(turn) * 0.9, 0.08, bz + Math.sin(turn) * 0.9, -Math.cos(turn) * 2.2, 1.4, -Math.sin(turn) * 2.2, fast ? [1, 0.6, 0.2] : [0.5, 0.9, 1], 0.4, 0); }      // stardust glitters
            if (now - tapped > 320) { tapped = now; tick = tick % 5 + 1; SFX.sample("tick-" + tick, { gain: 0.32, pan: (Math.random() - 0.5) * 0.6, wet: 0.35 }); glint(bx + (Math.random() - 0.5) * 1.6, bz + (Math.random() - 0.5) * 1.6, now, false); }
          }
        } else if (rider.speed > 0.4) floor.plough(rider.x + fx * 1.05, rider.z + fz * 1.05, 1.15, fx, fz, Math.min(0.5, rider.speed * dt * 0.9));      // jammed brushes clean nothing: they shove the dust ahead and aside
        drones.slice().forEach(function (item) {                  // a drone flies to the nearest dust and cleans it; it rises over what stands in its way
          if (now >= item.until) { sparks.burst(item.x, 0.5, item.z, 14, item.colour, 3, 0.6, 2); remove(drones, item); return; }
          if (!item.aim || floor.at(item.aim.x, item.aim.z) < 0.05) {
            let best = -1, score = 0;
            for (let index = 0; index < nav.worth.length; index++) if (nav.worth[index] > 1) { const worth = nav.worth[index] / (Math.hypot(nav.x(index) - item.x, nav.z(index) - item.z) + 3) * (drones.some(function (other) { return other !== item && other.aim && other.aim.index === index; }) ? 0.2 : 1); if (worth > score) { score = worth; best = index; } }
            item.aim = best < 0 ? null : { index: best, x: nav.x(best) + (Math.random() - 0.5) * 0.6, z: nav.z(best) + (Math.random() - 0.5) * 0.6 };
          }
          if (item.aim) { const dx = item.aim.x - item.x, dz = item.aim.z - item.z, far = Math.hypot(dx, dz) || 1, pace = far > 1.6 ? 4.5 : 0.9; item.x += dx / far * Math.min(far, pace * dt); item.z += dz / far * Math.min(far, pace * dt); }
          if (item.high < 1) credit(item.who, floor.clean(item.x, item.z, 0.75, full * 0.001 * dt), 0);      // three in a hundred of the deck in its thirty seconds; it cleans while it is down at the floor
          item.group.position.set(item.x, lift(item, 0.45, dt, now), item.z);
          item.ring.rotation.z += dt * 9;
        });
        crews.slice().forEach(function (item) {                   // a crew member crosses the deck once on its lane and leaves it clean
          item.lane.t += dt / 4.2;
          if (item.lane.t >= 1) { remove(crews, item); return; }
          const t = Math.max(0, item.lane.t);
          item.x = item.lane.x0 + (item.lane.x1 - item.lane.x0) * t; item.z = item.lane.z0 + (item.lane.z1 - item.lane.z0) * t;
          if (item.lane.t > 0) {                                  // a plain layer is gone where it passes; of a heap it takes the top
            const fromX = item.wasX === undefined ? item.x : item.wasX, fromZ = item.wasZ === undefined ? item.z : item.wasZ, steps = Math.max(1, Math.ceil(Math.hypot(item.x - fromX, item.z - fromZ) / 0.2));
            for (let step = 1; step <= steps; step++) credit(item.who, floor.clean(fromX + (item.x - fromX) * step / steps, fromZ + (item.z - fromZ) * step / steps, 1.0, 22 * dt / steps / (floor.cell * floor.cell)), 0);      // it is fast: it cleans all along its way, not only where a picture shows it, so its lane has a straight edge at any frame rate
            item.wasX = item.x; item.wasZ = item.z;
          }
          item.group.position.set(item.x, lift(item, 0.5, dt, now), item.z); item.group.scale.setScalar(1.5); item.ring.rotation.z += dt * 14;
        });
        waves.slice().forEach(function (wave) {                   // a ring of light that leaves the deck clean where it has passed
          wave.age += dt;
          const part = Math.min(1, wave.age / wave.seconds), reach = wave.reach * part;
          if (!wave.ring) { wave.ring = put(scene, new THREE.RingGeometry(0.93, 1, 128), new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, depthWrite: false, side: THREE.DoubleSide }), wave.x, 0.12, wave.z, false); wave.ring.rotation.x = -Math.PI / 2; wave.ring.renderOrder = 6; }
          wave.ring.scale.set(Math.max(0.01, reach), Math.max(0.01, reach), 1); wave.ring.material.opacity = 1 - part * 0.8;
          if (reach - wave.done > 0.25 || part >= 1) { credit(wave.who, floor.wipe(wave.x, wave.z, reach, wave.limit, wave.done), 0); kick(wave.x, wave.z, wave.done, reach, 3.2); wave.done = reach; for (let n = 0; n < 10; n++) { const turn = Math.random() * TAU; sparks.one(wave.x + Math.cos(turn) * reach, 0.1, wave.z + Math.sin(turn) * reach, 0, 2.5, 0, [1, 0.9, 0.5], 0.6, 2); } }
          if (part >= 1) { scene.remove(wave.ring); waves.splice(waves.indexOf(wave), 1); }
        });
        blobs.slice().forEach(function (item) {
          if (now >= item.until) {                                // nobody ran it over: it melts into a thick puddle where it is
            credit(item.who, 0, floor.add(item.x, item.z, 1.2, 2.6, 1, true));
            sparks.burst(item.x, 0.3, item.z, 14, [0.6, 1, 0.2], 2.5, 0.7, 4); SFX.sample("pop-" + (1 + Math.floor(Math.random() * 3)), { gain: 0.6, rate: 0.6 });
            remove(blobs, item); return;
          }
          if (now >= item.next) { item.turn += (Math.random() - 0.5) * 2.2; item.next = now + 1500; SFX.sample("pop-" + (1 + Math.floor(Math.random() * 3)), { gain: 0.3, rate: 0.8 + Math.random() * 0.5 }); }
          if (Math.hypot(item.x, item.z) > R - 2.5) item.turn = Math.atan2(-item.z, -item.x);
          const bx = item.x + Math.cos(item.turn) * 1.5 * dt, bz = item.z + Math.sin(item.turn) * 1.5 * dt;
          if (stands(bx, bz, 0.75) || world.soft.some(function (thing) { return Math.hypot(bx - thing.x, bz - thing.z) < thing.r + 0.6; })) { item.turn += 1.6 + Math.random(); item.next = now + 900; }      // the blob crawls around what stands or lies in its way, not through it
          else { item.x = bx; item.z = bz; }
          credit(item.who, 0, floor.add(item.x, item.z, 0.7, 1.1 * dt, 1, true));      // its trail lies on what is there: where trails cross, and where a blob lingers, the slime gets thick
          item.group.position.set(item.x, 0, item.z); item.group.rotation.y = -item.turn + Math.PI / 2;
          item.group.scale.set(1 + 0.1 * Math.sin(now / 130), 1 - 0.1 * Math.sin(now / 130), 1 + 0.1 * Math.sin(now / 130));
          if (podOver(item.x, item.z, 0.5)) {                     // run over: it bursts, and drops of it fly and stick where they land
            for (let n = 0; n < 18; n++) { const turn = Math.random() * TAU, out = 1.8 + Math.random() * 3.4; if (!grains.one({ x: item.x, y: 0.4, z: item.z, vx: Math.cos(turn) * out, vy: 2 + Math.random() * 2.5, vz: Math.sin(turn) * out, colour: SLIME, fall: 1.2, drag: 0.3, bounces: 0, load: 1.1, kind: 1 })) break; }
            sparks.burst(item.x, 0.5, item.z, 22, [0.6, 1, 0.2], 5, 0.8, 6); o.line(T.splat, "#bef264"); SFX.sample("splat"); SFX.sample("pop-" + (1 + Math.floor(Math.random() * 3)), { gain: 0.9 }); remove(blobs, item); }
        });
        clouds.slice().forEach(function (cloud) {                 // what a gift has sent on its way arrives
          if (now < cloud.at) return;
          clouds.splice(clouds.indexOf(cloud), 1);
          if (cloud.kind === "blast") { gale = { who: cloud.who, from: now, reach: 0 }; sparks.burst(lock.x, 1.4, lock.z + 1, 120, [0.8, 0.75, 0.9], 16, 1.2, 3); return; }
          let x = 0, z = 0;
          for (let tries = 0; tries < 8; tries++) { const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * (R - 4.5); x = Math.cos(turn) * far; z = Math.sin(turn) * far; if (P3.gap(firm, x, z) > 1) break; }
          if (cloud.kind === "puff") { meteors.push({ who: cloud.who, x: x, z: z, age: 0, rock: put(scene, rockShape, rockLook, x + 7, 15, z + 4, false) }); return; }
          storm = now + 2600;                                     // a squall of the storm: dust that falls through the air and drifts with the wind before it lies
          for (let n = 0; n < 22; n++) {
            const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * 2, gx = x + Math.cos(turn) * far, gz = z + Math.sin(turn) * far;
            falling += 1;
            if (!grains.one({ x: gx, y: 6 + Math.random() * 3.5, z: gz, vx: grains.wind.x, vy: -1.5, vz: grains.wind.z, colour: DUST, fall: 0.6, drag: 1.4, bounces: 0, life: 6, who: cloud.who, spot: [0.62, 0.28] })) { falling -= 1; credit(cloud.who, 0, floor.add(gx, gz, 0.62, 0.28, 0, true)); }
          }
        });
        meteors.slice().forEach(function (item) {                 // a meteor comes down through the dome and bursts into dust where it hits the deck
          item.age += dt / 0.6;
          const left = Math.max(0, 1 - item.age);
          item.rock.position.set(item.x + 7 * left, 15 * left + 0.2, item.z + 4 * left); item.rock.rotation.x += dt * 9; item.rock.rotation.z += dt * 7;
          sparks.one(item.rock.position.x, item.rock.position.y, item.rock.position.z, 0, 0.5, 0, [1, 0.6, 0.25], 0.35, 0);
          if (left > 0) return;
          scene.remove(item.rock); meteors.splice(meteors.indexOf(item), 1);
          credit(item.who, 0, floor.add(item.x, item.z, 1.3, 3.2, 0, true));      // a heap where it struck, on top of what lay there, and what it throws out lands all around
          for (let n = 0; n < 46; n++) {
            const turn = Math.random() * TAU, out = 2.2 + Math.random() * 3.6;
            falling += 1;
            if (!grains.one({ x: item.x + Math.cos(turn) * 0.4, y: 0.15, z: item.z + Math.sin(turn) * 0.4, vx: Math.cos(turn) * out, vy: 1.6 + Math.random() * 3.2, vz: Math.sin(turn) * out, colour: DUST, drag: 0.5, who: item.who, spot: [0.6, 0.3] })) { falling -= 1; credit(item.who, 0, floor.add(item.x + Math.cos(turn) * out * 0.5, item.z + Math.sin(turn) * out * 0.5, 0.6, 0.3, 0, true)); }
          }
          kick(item.x, item.z, 0, 4.5, 5);
          for (let n = 0; n < 22; n++) { const turn = Math.random() * TAU, out = 0.8 + Math.random() * 3; billow(item.x + Math.cos(turn) * 0.5, 0.3, item.z + Math.sin(turn) * 0.5, Math.cos(turn) * out, 0.6 + Math.random() * 1.6, Math.sin(turn) * out, 1.2 + Math.random() * 0.9, 0.3); }
          sparks.burst(item.x, 0.3, item.z, 26, [1, 0.7, 0.4], 5, 0.5, 4);
          SFX.sample("bump-1", { gain: 0.9, rate: 0.55 });
          if (Math.hypot(item.x - rider.x, item.z - rider.z) < 6) { rider.jolt = 1; shake = now + 220; }
        });
        if (gale) {                                               // the airlock is open: a gale comes in at the door and carries dust across the whole deck
          const blown = (now - gale.from) / 1000, front = Math.min(R * 2 + 1, blown * R * 2 / 2.4), blow = Math.max(0, 1 - blown / 2.6);
          credit(gale.who, 0, floor.flood(lock.x, lock.z, gale.reach, front, 0.93));
          gale.reach = front;
          grains.wind.x = mist.wind.x = 0; grains.wind.z = mist.wind.z = 11 * blow;
          if (blown < 1.7) {
            for (let n = 0; n < 7; n++) grains.one({ x: lock.x + (Math.random() - 0.5) * 3.4, y: 0.15 + Math.random() * 2.6, z: lock.z + 0.9, vx: (Math.random() - 0.5) * 9, vy: Math.random() * 2, vz: 8 + Math.random() * 8, colour: DUST, fall: 0.22, drag: 0.8, bounces: 0, life: 1.6 + Math.random() * 1.4 });
            for (let n = 0; n < 3; n++) billow(lock.x + (Math.random() - 0.5) * 3.6, 0.3 + Math.random() * 2.2, lock.z + 1, (Math.random() - 0.5) * 7, Math.random() * 1.2, 9 + Math.random() * 7, 1.4 + Math.random() * 1.2, 0.26);
          }
          loose.forEach(function (item) {                         // what lies loose is blown away from the door as the gale reaches it
            const dx = item.body.position.x - lock.x, dz = item.body.position.z - lock.z, far = Math.hypot(dx, dz) || 1;
            if (far > front || far < front - 9) return;
            const go = 16 * blow * dt / (1 + item.body.mass * 0.25);
            item.body.wakeUp(); item.body.velocity.x += dx / far * go; item.body.velocity.z += dz / far * go;
          });
          const px = rider.x - lock.x, pz = rider.z - lock.z, away = Math.hypot(px, pz) || 1;
          if (away < front && away > front - 9) { rider.vx += px / away * 9 * blow * dt; rider.vz += pz / away * 9 * blow * dt; rider.jolt = Math.max(rider.jolt, 0.5 * blow); }      // the pod feels it too
          if (blown > 3) { gale = null; lamp.material.emissive.set(0x37ff8b); }
        } else if (now < storm) { grains.wind.x = mist.wind.x = Math.cos(now / 2300) * 1.2; grains.wind.z = mist.wind.z = Math.sin(now / 2300) * 1.2; }      // the storm's wind turns slowly
        else grains.wind.x = grains.wind.z = mist.wind.x = mist.wind.z = 0;
        badges.forEach(function (item) {
          if (!item.found && floor.at(item.x, item.z) < 0.08) { item.found = now; sparks.burst(item.x, 0.3, item.z, 36, [0.65, 0.95, 1], 4, 0.9, 3); o.line(T.found.replace("{0}", item.who.nickname), "#a5f3fc"); SFX.sample("found"); }
          item.name.position.y = item.found ? 0.9 + Math.min(1.2, (now - item.found) / 1500) : 0.9 + 0.08 * Math.sin(now / 400 + item.x);
          item.name.material.opacity = item.found ? Math.max(0, 1 - (now - item.found) / 6000) : 1;
        });
        floor.settle(0.9, 0.22);                                 // heaps slide until they lie no steeper than dust can
        floor.ooze(0.3, 0.05);                                   // and thick slime creeps outwards: a puddle spreads
        if (now - surveyed > 400) { surveyed = now; nav.survey(); }
        tumble(dt);
        if (now - sliced > 500) {                                 // a part of the deck that has come clean: its lamp on the rim, a note that climbs with every part, a flash along it
          sliced = now;
          survey(false);
          parts.forEach(function (slice, n) {
            const clean = slice.clean ? slice.dirt < slice.full * 0.06 : slice.dirt < slice.full * 0.012;
            if (clean === slice.clean) return;
            slice.clean = clean;
            lamps[n].material.emissive.set(clean ? 0x9dffcf : 0x3b4a7a); lamps[n].material.emissiveIntensity = clean ? 3.2 : 1.2;
            cleaned += clean ? 1 : -1;
            if (!clean || finishing) return;
            const turn = (n + 0.5) / 16 * TAU + 0.196;
            SFX.sample("chord-" + (1 + (cleaned - 1) % 8), { gain: 0.8, wet: 0.4 });
            for (let step = 1; step <= 6; step++) setTimeout(function () { glint(Math.cos(turn) * R * step / 6.6, Math.sin(turn) * R * step / 6.6, performance.now(), true); }, step * 70);
          });
        }
        if (!finishing && floor.sum + grains.load <= full * 0.004 && !clouds.length && !blobs.length && !meteors.length && !falling && !gale) {      // the last crumbs go by themselves, and the round is won
          finishing = true;
          floor.wipe(0, 0, R + 1);
          o.session.post("won", { seconds: elapsed, credits: credits });
        }
      }
      if (!brush && SFX.state() === "running") { brush = SFX.voice("brush"); hum = SFX.voice("hum"); }      // the two sounds that run on, once the window may be heard
      if (brush) {
        const busy = playing && state.enabled, most = power * 2.2 / (floor.cell * floor.cell), pace = Math.abs(rider.speed) / 5.4;
        if (!busy || jam) sweeping *= Math.exp(-dt * 6);
        brush.set(busy ? Math.min(0.5, Math.sqrt(sweeping / most) * 0.62) : 0, 0.92 + pace * 0.2 + (now < turbo ? 0.12 : 0));
        hum.set(busy ? 0.05 + pace * 0.16 : 0, 0.82 + pace * 0.45);
      }
      floor.flush();
      sparks.step(dt);
      grains.light = mist.light = cut ? 0.35 : 1;
      grains.step(dt); mist.step(dt);
      glints.forEach(function (flash) {                           // each flashes up and is gone within half a second
        if (!flash.sprite.visible) return;
        const age = (now - flash.born) / 520;
        if (age >= 1) { flash.sprite.visible = false; return; }
        const swell = Math.sin(age * Math.PI);
        flash.sprite.scale.setScalar(flash.size * (0.4 + swell)); flash.sprite.material.opacity = swell; flash.sprite.material.rotation = age * 0.8;
      });

      // The pod: it hovers, leans into its turns, and its brushes spin unless they are jammed.
      rider.jolt *= Math.exp(-dt * 5);
      const jolt = (now < shake ? Math.sin(now / 14) * 0.05 : 0) + Math.sin(now / 38) * 0.06 * rider.jolt;
      pod.position.set(rider.x + jolt, 0.16 + 0.03 * Math.sin(now / 330), rider.z);
      pod.rotation.y = rider.heading;
      body.rotation.z += (steer * 0.16 * Math.min(1, Math.abs(rider.speed) / 3) - body.rotation.z) * Math.min(1, dt * 6);
      body.rotation.x += (-rider.speed * 0.012 - body.rotation.x) * Math.min(1, dt * 5);
      brushes.forEach(function (brush, n) { if (!jam) brush.rotation.y += dt * (n ? -16 : 16) * (now < turbo ? 1.8 : 1) * (1 + tapPower); });
      brushLook.emissive.set(jam ? 0xff3030 : now < turbo ? 0xff9a2e : 0x38e8ff);
      halo.material.color.set(now < turbo ? 0xff9a2e : 0x38e8ff);
      halo.scale.setScalar((now < turbo ? 1.32 : 1) * (1 + 0.22 * tapPower) * (1 + 0.04 * Math.sin(now / 200)));
      halo.material.opacity = 0.55 + 0.4 * tapPower; under.intensity = 8 + 14 * tapPower;      // tap power is seen: the glow under the pod swells
      tip.material.emissiveIntensity = Math.sin(now / 260) > 0.6 ? 4 : 0.3;
      jets.forEach(function (jet, n) { const push = Math.max(0.15, Math.min(1.6, rider.speed / 3.2)) * (1 + 0.12 * Math.sin(now / 40 + n)); jet.scale.set(1, push, 1); jet.position.z = -1.1 - 0.45 * push; jet.material.color.set(now < turbo ? 0xffb347 : 0x6fdcff); });
      bar.scale.x = 1 + 0.04 * Math.sin(now / 150);
      orbits.forEach(function (ring, n) { ring.rotation.y += dt * (n ? -0.7 : 0.9); });
      haze.rotation.y += dt * 0.012;

      // The camera: behind the pod, above it, or circling the whole deck.
      const tall = kit.tall;
      camera.fov += ((tall ? 62 : 52) - camera.fov) * 0.1; camera.updateProjectionMatrix();
      const fx = Math.sin(rider.heading), fz = Math.cos(rider.heading), ease = 1 - Math.exp(-dt * 3.2);
      if (mode === 0) {
        const back = tall ? 10.5 : 8.2, high = tall ? 9 : 4.7;
        camera.up.set(0, 1, 0);
        let cx = rider.x - fx * back, cz = rider.z - fz * back;
        const room = Math.sqrt(R * R - high * high) - 1.6, far = Math.hypot(cx, cz);      // the camera stays under the dome, also when the pod is at the rim
        const short = Math.max(0, far - room);
        if (far > room) { cx *= room / far; cz *= room / far; }
        camera.position.x += (cx - camera.position.x) * ease; camera.position.y += (high + short * 0.55 - camera.position.y) * ease; camera.position.z += (cz - camera.position.z) * ease;
        camera.lookAt(rider.x + fx * (tall ? 1.5 : 3.2), 0.6, rider.z + fz * (tall ? 1.5 : 3.2));
      } else if (mode === 1) {
        camera.up.set(fx, 0, fz);
        camera.position.x += (rider.x - camera.position.x) * ease; camera.position.y += (Math.min(tall ? 30 : 21, Math.sqrt(Math.max(9, R * R - rider.x * rider.x - rider.z * rider.z)) - 1.6) - camera.position.y) * ease; camera.position.z += (rider.z - camera.position.z) * ease;      // above the pod, but under the dome
        camera.lookAt(camera.position.x, 0, camera.position.z);
      } else {
        orbit += dt * 0.07;
        camera.up.set(0, 1, 0);
        camera.position.set(Math.cos(orbit) * R * 0.8, R * 0.52, Math.sin(orbit) * R * 0.8);      // a slow round under the dome, looking across the whole deck
        camera.lookAt(-Math.cos(orbit) * R * 0.15, 0, -Math.sin(orbit) * R * 0.15);
      }
      if (window.SHINE.live && window.SHINE.live.look) { const look = window.SHINE.live.look; camera.up.set(0, 1, 0); camera.position.set(look[0], look[1], look[2]); camera.lookAt(look[3], look[4], look[5]); }      // a check looks at something from where it likes
      kit.draw();

      // The panels: the big number runs to where it should be.
      const dirt = (floor.sum + grains.load) * unit;             // what is in the air has not gone: it counts until it is sucked in
      if (shown < 0) shown = dirt;
      shown += (dirt - shown) * Math.min(1, dt * 7);
      const number = TN.format(Math.max(0, Math.round(shown)));
      if (number !== written) { written = number; o.count(number); }
      if (now - mapped > 200) {
        mapped = now;
        o.hud({ share: Math.max(0, 1 - (floor.sum + grains.load) / full), elapsed: elapsed, meter: ready ? 1 : meter, ready: ready && playing, jam: jam, turbo: now < turbo, tap: tapPower });
        // The map: the dust as it really lies, square by square of the count, with what stands on the deck and all that moves on it.
        const pixels = chartData.data;
        for (let index = 0; index < part.length; index++) {
          const slimy = floor.slime[index], at = index * 4;
          if (slimy > 0.04) { const pool = Math.min(1, Math.max(0, slimy - 1) / 4); pixels[at] = 190 - 168 * pool; pixels[at + 1] = 242 - 79 * pool; pixels[at + 2] = 100 - 26 * pool; pixels[at + 3] = Math.min(255, 110 + slimy * 240); }      // slime: light green where it is thin, deep green where it is a puddle
          else {                                                  // dust: a plain layer is lilac, and a heap shows like heat, from yellow through orange to red for the highest
            const lies = floor.dust[index], high = Math.min(1, Math.max(0, lies - 1) / 9), step = high <= 0 ? 0 : high < 0.25 ? 1 : high < 0.6 ? 2 : 3, part = high <= 0 ? 0 : step === 1 ? high / 0.25 : step === 2 ? (high - 0.25) / 0.35 : (high - 0.6) / 0.4;
            const from = HEAT[Math.max(0, step - 1)], to = HEAT[step];
            pixels[at] = from[0] + (to[0] - from[0]) * part; pixels[at + 1] = from[1] + (to[1] - from[1]) * part; pixels[at + 2] = from[2] + (to[2] - from[2]) * part; pixels[at + 3] = Math.min(lies > 1 ? 255 : 238, lies * 255);
          }
        }
        chartPaint.putImageData(chartData, 0, 0);
        const size = o.map.width, scale = size / (R * 2 + 1);
        map.setTransform(1, 0, 0, 1, 0, 0);
        map.clearRect(0, 0, size, size);
        map.setTransform(scale, 0, 0, scale, size / 2, size / 2);  // from here on in metres: x to the right, z down
        map.save();
        map.beginPath(); map.arc(0, 0, R, 0, TAU); map.clip();
        map.fillStyle = "rgba(9, 11, 38, .88)"; map.fillRect(-R, -R, R * 2, R * 2);
        map.imageSmoothingEnabled = true; map.imageSmoothingQuality = "high";
        map.scale(1, -1); map.drawImage(chart, -side / 2, -side / 2, side, side); map.scale(1, -1);      // the first row of the count is the far side of the deck
        map.fillStyle = "rgba(129, 140, 248, .8)";                 // what stands on the deck
        world.rounds.forEach(function (thing) { map.beginPath(); map.arc(thing.x, thing.z, thing.r, 0, TAU); map.fill(); });
        world.boxes.forEach(function (box) { map.save(); map.translate(box.x, box.z); map.rotate(-box.turn); map.fillRect(-box.hx, -box.hz, box.hx * 2, box.hz * 2); map.restore(); });
        map.fillStyle = "rgba(226, 232, 240, .85)";                // what lies loose
        world.soft.forEach(function (thing) { map.beginPath(); map.arc(thing.x, thing.z, thing.r, 0, TAU); map.fill(); });
        map.restore();
        map.strokeStyle = "rgba(129, 140, 248, .9)"; map.lineWidth = 0.28; map.beginPath(); map.arc(0, 0, R - 0.14, 0, TAU); map.stroke();
        const dot = function (x, z, colour, radius) { map.fillStyle = colour; map.beginPath(); map.arc(x, z, radius, 0, TAU); map.fill(); };
        badges.forEach(function (item) { if (!item.found) dot(item.x, item.z, "#67e8f9", 0.45); });
        drones.concat(crews).forEach(function (item) { dot(item.x, item.z, "#fde047", 0.5); });
        blobs.forEach(function (item) { dot(item.x, item.z, "#a3e635", 0.7); });
        meteors.forEach(function (item) { dot(item.x, item.z, "#fb923c", 0.6); });
        dot(rider.x, rider.z, "rgba(56, 232, 255, .28)", 2.3);    // the pod: a glow, and an arrow as long as the pod that points where it is heading
        map.save(); map.translate(rider.x, rider.z); map.rotate(-rider.heading);
        map.fillStyle = "#ffffff"; map.beginPath(); map.moveTo(0, 1.9); map.lineTo(1.3, -1.25); map.lineTo(0, -0.55); map.lineTo(-1.3, -1.25); map.closePath(); map.fill();
        map.restore();
      }
    }

    setInterval(function () {                                     // every two seconds the server hears how the round stands; a timer, so it also hears it while the window is covered
      if (!playing || finishing || !state.enabled) { o.session.post("report", {}); return; }
      reports += 1;
      o.session.post("report", { dirt: Math.round((floor.sum + grains.load) * unit), total: TOTAL, elapsed: elapsed, credits: credits, snapshot: reports % 5 === 0 ? floor.pack() : undefined })
        .then(function (answer) { if (!answer.success) o.session.post("seat"); });      // the server was restarted and has forgotten this window: it sits down again
    }, 2000);
    round(state, state.snapshot);
    kit.renderer.render(scene, camera);                           // once, so every shape is ready before it is mirrored
    mirror();
    camera.position.set(rider.x * 1.6, 7, rider.z * 1.6);         // behind the pod from the first picture on
    requestAnimationFrame(frame);
    window.SHINE.live = { rider: rider, world: world, firm: firm, loose: loose, floor: floor, grains: grains, reach: reach, camera: camera, look: null };      // look: [x, y, z, to x, to y, to z] holds the camera there      // for the checks that drive the pod into everything (tests, the console)
    return {
      event: event,
      round: function (next) { round(next, ""); },
      /** The server says how it stands: settings, the best helpers, whether the game is switched on. */
      state: function (next) { const size = state.size, quality = state.quality; state = Object.assign(next, { snapshot: undefined }); playing = next.phase === "play" && !finishing; return size !== next.size || quality !== next.quality; },
      won: function () { playing = false; for (let n = 0; n < 6; n++) setTimeout(function () { sparks.burst((Math.random() - 0.5) * R, 3 + Math.random() * 4, (Math.random() - 0.5) * R, 60, [1, 0.8 + Math.random() * 0.2, 0.3 + Math.random() * 0.5], 9, 1.4, 5); }, n * 420); mode = 2; },
      playing: function () { return playing; },
    };
  }
  window.SHINE = { start: start };
})();
