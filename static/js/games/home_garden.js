/* The garden: a meadow full of flowers that is mown lane by lane, under an old apple tree. The cut grass comes out as little round bales.
   It starts on a warm afternoon; the sun goes down while the robot works, and then the lights in the tree and the fire are lit. */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2, W = 48, D = 36, BED = 3.4, GREEN = [0.13, 0.22, 0.04];      // BED: how deep the bed along the hedge is
  HOME.PLACES = HOME.PLACES || {};
  HOME.PLACES.garden = function* (site) {
    const THREE = site.THREE, P3 = window.P3, C = site.C, world = site.world, mesh = site.mesh, random = site.random, kit = site.kit, sky = site.sky, sound = site.sound, SUN = sky.sun, paint = function (w, h, draw) { return HOME.paint(THREE, w, h, draw); };
    const wall = function (x, z, hx, hz) { world.boxes.push(P3.box(x, z, hx, hz)); }, round = function (x, z, r) { world.rounds.push({ x: x, z: z, r: r }); };
    wall(0, -D / 2 + BED / 2 - 1, W / 2 + 2, BED / 2 + 1); wall(0, D / 2 + 1, W / 2 + 2, 1); wall(-W / 2 - 1, 0, 1, D / 2 + 2); wall(W / 2 + 1.1, 0, 1, D / 2 + 2);

    // ── What grows ──
    const green = HOME.foliage(THREE, { sun: SUN, shine: sky.shine, around: sky.around }); site.add(green.group);
    green.hedge([-W / 2 - 3, -D / 2 - 1.5], [W / 2 + 12, -D / 2 - 1.5], 6.4, 3, random); green.hedge([-W / 2 - 1.5, D / 2 + 1], [-W / 2 - 1.5, -D / 2 - 1], 6.4, 3, random);
    yield [0.36, "house"];
    const roses = [], pale = []; for (let i = 0; i < 230; i++) { const nest = (Math.floor(random() * 9) - 4) * 6.4, s = nest + (random() - 0.5) * 3.6, y = 1.2 + random() * 5; (i % 3 ? roses : pale).push([s, y, -D / 2 + 0.06 + random() * 0.1, (random() - 0.5) * 0.7, 0.3 + random() * 0.4, 1, 0.24 + random() * 0.12, 0]); }
    green.blossoms(roses, 0xe05a7a, random); green.blossoms(pale, 0xf6e3df, random);
    const TREE = { x: -11.5, z: -6.5 }, tree = green.tree(TREE.x, TREE.z, 19, 17, random), PIT = { x: 7, z: 3 }; round(TREE.x, TREE.z, tree.trunk * 1.15); site.tall(TREE.x, TREE.z, tree.trunk * 0.8, tree.trunk * 0.8, 8, 0, false);
    const bushes = []; for (let x = -W / 2 + 2; x < W / 2 - 1; x += 1.75) if (Math.abs(x + 4) > 3.2 && Math.abs(x - 9) > 3.8) bushes.push([x + (random() - 0.5) * 0.3, -D / 2 + 2.05 + (random() - 0.5) * 0.35, 0.95 + random() * 0.3]);
    green.lavender(bushes, random);
    yield [0.42, "things"];
    const [soil, rock, board, tiles, turf] = yield Promise.all([site.look("farm_soil", 10, 0.7), site.look("concrete_floor", 0.3, 0.3, { color: 0xd9cdbb }), site.look("old_wooden_floor_01", 0.09, 1), site.look("patio_tiles", 1.4, 5.6), site.look("leafy_grass", 9, 6.75, { roughness: 1 })]);
    mesh(new THREE.BoxGeometry(W, 0.12, BED), soil, 0, 0.03, -D / 2 + BED / 2, false);
    const stones = []; for (let x = -W / 2; x < W / 2; x += 0.86) { const g = new THREE.IcosahedronGeometry(0.46, 2), p = g.attributes.position; g.scale(1, 0.62, 0.62); for (let i = 0; i < p.count; i++) { const n = 1 + 0.07 * Math.sin(p.getX(i) * 7 + x) * Math.sin(p.getY(i) * 9 + x * 2); p.setXYZ(i, p.getX(i) * n, p.getY(i) * n, p.getZ(i) * n); } g.computeVertexNormals(); g.rotateY((random() - 0.5) * 0.4); g.translate(x + 0.4, 0.12, -D / 2 + BED - 0.12); stones.push(g); }
    mesh(P3.geometry.mergeGeometries(stones), rock);              // the edge of the bed: rounded stones

    // ── The fence behind the start, the terrace and the house ──
    const boards = []; for (let x = -W / 2 - 0.4; x <= W / 2 + 9; x += 0.84) { const h = 6 + random() * 0.12, g = new THREE.BoxGeometry(0.836, h, 0.12), uv = g.attributes.uv, from = Math.floor(random() * 11) / 11; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 11 * 0.95 + from * 11, uv.getX(i) * 0.12 + from); g.rotateZ((random() - 0.5) * 0.008); g.translate(0, h / 2, (random() - 0.5) * 0.04); g.rotateY(Math.PI); g.translate(x, 0, D / 2 + 0.12); boards.push(g); }
    mesh(P3.geometry.mergeGeometries(boards), board); mesh(new THREE.BoxGeometry(9, 0.3, D), tiles, W / 2 + 4.5, 0, 0, false);
    const room = paint(512, 512, function (g) {                   // what one sees through the windows in the evening
      const r = g.createLinearGradient(0, 0, 0, 512); r.addColorStop(0, "#d88f45"); r.addColorStop(0.55, "#b8702f"); r.addColorStop(1, "#4a2a14"); g.fillStyle = r; g.fillRect(0, 0, 512, 512);
      [[150, 190], [372, 160]].forEach(function (p) { const l = g.createRadialGradient(p[0], p[1], 4, p[0], p[1], 170); l.addColorStop(0, "#fff2cf"); l.addColorStop(0.18, "#ffcf87"); l.addColorStop(1, "rgba(255,170,80,0)"); g.fillStyle = l; g.fillRect(0, 0, 512, 512); });
      g.fillStyle = "rgba(40,20,10,.75)"; g.fillRect(60, 372, 210, 90); g.fillRect(48, 330, 40, 132); g.fillRect(330, 300, 110, 162); g.fillStyle = "rgba(255,240,220,.55)"; for (let i = 0; i < 9; i++) { g.fillRect(i * 9, 0, 5, 512); g.fillRect(512 - i * 9, 0, 5, 512); }
    });
    const plaster = new THREE.MeshStandardMaterial({ color: 0xf1e9dc, roughness: 0.92 }), frame = new THREE.MeshStandardMaterial({ color: 0x3a3f42, roughness: 0.45, metalness: 0.4 }), glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1216, roughness: 0.04, metalness: 0, envMapIntensity: 1, emissive: 0xffffff, emissiveIntensity: 0, emissiveMap: room }), warm = new THREE.MeshStandardMaterial({ color: 0x20160c, emissive: 0xffb765, emissiveIntensity: 0 }), HX = W / 2 + 9;
    mesh(new THREE.BoxGeometry(1, 16, D + 8), plaster, HX + 0.5, 8, 0); mesh(new THREE.BoxGeometry(5, 0.35, D + 10), frame, HX - 1.4, 13.6, 0);
    [-9, 4].forEach(function (z) { mesh(new THREE.BoxGeometry(0.12, 11.4, 10), glass, HX - 0.02, 5.8, z, false); [[11.6, 0.34], [0.2, 0.3]].forEach(function (b) { mesh(new THREE.BoxGeometry(0.3, b[1], 10.4), frame, HX - 0.06, b[0], z, false); }); [-5.1, 0, 5.1].forEach(function (dz) { mesh(new THREE.BoxGeometry(0.3, 11.6, 0.26), frame, HX - 0.06, 5.8, z + dz, false); }); });
    [-2.5, 12].forEach(function (z) { mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.1, 20), warm, HX - 0.45, 8.6, z, false); mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 20), frame, HX - 0.45, 9.2, z, false); });

    // ── What stands about ──
    const put = function (name, x, z, turn, scale, solid, y) { return site.model(name, x, z, turn, scale, y).then(function (one) { if (solid) round(x, z, Math.min(one.size.x, one.size.z) / 2); return one; }); };
    const [apple] = yield Promise.all([site.load("food_apple_01"), site.model("planter_box_01", -4, -D / 2 + 1.7, 0, 1), site.model("planter_box_02", 9, -D / 2 + 1.7, 0, 1), site.model("outdoor_table_chair_set_01", W / 2 + 4.6, 3, 0.3, 1, 0.15), site.model("potted_plant_02", W / 2 + 7.4, -13, 0, 1.1, 0.15), site.model("wooden_lantern_01", W / 2 + 1.6, -6, 0.4, 1, 0.15),
      put("garden_gnome", -5.5, -10.5, 0.4, 0.8, true), put("watering_can_metal_01", 15.5, -12.5, 2.2, 1.15, true), put("stone_fire_pit", PIT.x, PIT.z, 0, 0.72, true, -0.34), put("wicker_basket_01", TREE.x + 3.4, TREE.z + 1.2, 0.5, 1, true), put("garden_sprinkler_01", -15, 9, 0.8, 0.8, true)]);
    yield [0.54, "things"];
    mesh(new THREE.CylinderGeometry(1.95, 2.0, 0.2, 40), new THREE.MeshStandardMaterial({ color: 0x2b2826, roughness: 1, bumpMap: P3.unrest(THREE), bumpScale: 5 }), PIT.x, 0.03, PIT.z, false);
    const fire = HOME.fire(THREE); fire.group.position.set(PIT.x, 0.12, PIT.z); site.add(fire.group);
    const fairy = HOME.fairy(THREE, [[[TREE.x + 1, 9.2, TREE.z + 0.4], [W / 2 + 8.8, 11, -11], 2.4, 22], [[TREE.x + 1, 9, TREE.z + 0.6], [W / 2 + 8.8, 11, 13], 2.6, 24], [[TREE.x, 8.6, TREE.z + 1], [-5, 6.3, D / 2], 1.4, 15]]); site.add(fairy.group);
    const glow = HOME.fireflies(THREE, 70, W - 3, D - 3, random); site.add(glow.group);
    const lamps = new THREE.PointLight(0xffb870, 0, 34, 1.5); lamps.position.set(HX - 3, 8, 4); site.add(lamps);
    const beam = new THREE.SpotLight(0xe8f3ff, 0, 22, 0.62, 0.7, 1.3); site.add(beam, beam.target);
    const steps = [], flat = []; for (let i = 0; i < 7; i++) { const t = i / 6; steps.push({ x: W / 2 - 1.1 - t * (W / 2 - 1.1 - PIT.x - 4.1), z: -4 + t * 6.2 + Math.sin(t * 5) * 0.7, r: 0.88 + random() * 0.18 }); }      // stepping stones from the terrace to the fire
    steps.forEach(function (s) { const n = 11, shape = []; for (let i = 0; i < n; i++) { const a = i / n * TAU, r = s.r * (0.9 + random() * 0.18); shape.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0)); } const g = new THREE.ExtrudeGeometry(new THREE.Shape().setFromPoints(new THREE.CatmullRomCurve3(shape, true).getPoints(36).map(function (p) { return new THREE.Vector2(p.x, p.y); })), { depth: 0.05, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.05, bevelSegments: 3 }); g.rotateX(-Math.PI / 2); g.translate(s.x, 0, s.z); flat.push(g); });
    mesh(P3.geometry.mergeGeometries(flat), new THREE.MeshStandardMaterial({ color: 0xa8a196, roughness: 0.9, bumpMap: P3.unrest(THREE), bumpScale: 3 }));
    const bare = function (x, z) { return z < -D / 2 + BED - 0.05 || Math.hypot(x - TREE.x, z - TREE.z) < tree.trunk + 0.35 || Math.hypot(x - PIT.x, z - PIT.z) < 2.45 || steps.some(function (s) { return Math.hypot(x - s.x, z - s.z) < s.r + 0.02; }); };

    // ── The meadow ──
    yield [0.62, "floor"];
    const base = site.floor({ width: W, depth: D, bare: bare, start: { x: 13, z: 11, heading: Math.PI + 0.75 } }), floor = base.floor; floor.fill(function () { return 1; });
    yield [0.68, "floor"];
    const lawn = HOME.lawn(THREE, { floor: floor, width: W, depth: D, sun: SUN, shine: sky.shine, around: sky.around, random: random, bare: bare, fine: site.fine, flowers: site.fine ? [150, 60, 46, 110, 90] : [80, 30, 24, 60, 50], ground: turf }); site.add(lawn.group);
    const litter = HOME.litter(THREE, { floor: floor, world: world, random: random, more: ["petal", "green", "twig"], taken: site.taken, ground: function (x, z) { return bare(x, z) ? 0.08 : 0.12 + 0.36 * Math.min(1, floor.at(x, z)); } }); site.add(litter.group);      // what falls on the meadow lies on the tips of the grass

    // ── Loose things with a real body ──
    const bodies = HOME.bodies(C, world, { width: W, depth: D }), clack = function (body, name, gain) { body.addEventListener("collide", function (e) { const hard = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (hard > 0.7) sound.hit(name, { x: body.position.x, z: body.position.z, force: hard / 6, gain: gain }); }); return body; };
    const beach = mesh(new THREE.SphereGeometry(1.05, 48, 32), new THREE.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25, map: paint(1024, 512, function (g) { ["#f4f1ea", "#e2483d", "#f4f1ea", "#2f8fd0", "#f4f1ea", "#f3b52c"].forEach(function (c, i) { g.fillStyle = c; g.fillRect(i * 1024 / 6, 0, 1024 / 6 + 1, 512); g.fillStyle = "rgba(0,0,0,.10)"; g.fillRect(i * 1024 / 6 - 1, 0, 3, 512); }); g.fillStyle = "#f4f1ea"; g.fillRect(0, 0, 1024, 34); g.fillRect(0, 478, 1024, 34); }) }), 2, 1.05, 11);
    beach.rotation.set(0.5, 0.4, 0.9); clack(bodies.loosen(beach, new C.Sphere(1.05), 0.6, 0.34, undefined, { r: 0.95, share: 0.05 }), "home-ball", 0.8);
    const core = new THREE.Box3().setFromObject(apple), big = core.getSize(new THREE.Vector3()), heart = core.getCenter(new THREE.Vector3());      // apples that fell from the tree
    for (let i = 0; i < 16; i++) { const a = random() * TAU, d = 2 + random() * 5.5, k = 0.44 / Math.max(big.x, big.z), one = new THREE.Group(), inner = apple.clone(); inner.position.copy(heart).multiplyScalar(-k); inner.scale.setScalar(k); inner.traverse(function (p) { if (p.isMesh) p.castShadow = p.receiveShadow = true; }); one.add(inner); one.position.set(TREE.x + Math.cos(a) * d, 0.23, TREE.z + Math.sin(a) * d * 0.9); if (one.position.z < -D / 2 + BED + 0.6 || P3.gap(world, one.position.x, one.position.z) < 0.25) continue; one.quaternion.setFromEuler(new THREE.Euler(random() * 2, random() * 6, random() * 2)); site.add(one); clack(bodies.loosen(one, new C.Sphere(0.21), 0.5, 0.42), "home-apple", 0.5); }
    // what the robot has cut it presses into little round bales
    const straw = paint(512, 256, function (g) { g.fillStyle = "#6f8b3a"; g.fillRect(0, 0, 512, 256); for (let i = 0; i < 5200; i++) { const l = 30 + random() * 40; g.strokeStyle = "hsla(" + (66 + random() * 26) + "," + (32 + random() * 26) + "%," + l * 0.8 + "%,.75)"; g.lineWidth = 0.7 + random() * 1.5; const x = random() * 512, y = random() * 256, a = 14 + random() * 46; g.beginPath(); g.moveTo(x, y); g.lineTo(x + a, y + (random() - 0.5) * 12); g.stroke(); } [64, 192].forEach(function (y) { g.fillStyle = "rgba(240,235,215,.95)"; g.fillRect(0, y, 512, 3); g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, y + 3, 512, 3); }); });
    const curl = paint(256, 256, function (g) { g.fillStyle = "#5f7a33"; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 2600; i++) { const r = random() * 128, a = random() * TAU, l = 0.15 + random() * 0.5; g.strokeStyle = "hsla(" + (64 + random() * 26) + ",38%," + (18 + random() * 40) + "%,.8)"; g.lineWidth = 0.8 + random() * 1.4; g.beginPath(); g.arc(128, 128, r + a * 1.2, a, a + l); g.stroke(); } });
    const roll = new THREE.CylinderGeometry(0.46, 0.46, 0.8, 32, 1).rotateZ(Math.PI / 2), skin = new THREE.MeshStandardMaterial({ map: straw, bumpMap: straw, bumpScale: 2, roughness: 0.95 }), cap = new THREE.MeshStandardMaterial({ map: curl, bumpMap: curl, bumpScale: 2, roughness: 0.95 }), lying = new C.Quaternion().setFromEuler(0, 0, Math.PI / 2);
    site.trash.push(roll, skin, cap, straw, curl);

    // ── Butterflies ──
    const wing = new THREE.Shape(); wing.moveTo(0, 0.02); wing.bezierCurveTo(0.05, 0.16, 0.2, 0.2, 0.2, 0.1); wing.bezierCurveTo(0.2, 0.03, 0.12, 0, 0.09, -0.01); wing.bezierCurveTo(0.17, -0.04, 0.13, -0.15, 0.07, -0.13); wing.bezierCurveTo(0.03, -0.11, 0.01, -0.06, 0, -0.02);
    const flies = [0xf6f1dc, 0x6fa8ff, 0xffa53c, 0xf6f1dc, 0xffd24d].map(function (colour, n) { const g = new THREE.Group(), look = new THREE.MeshStandardMaterial({ color: colour, side: THREE.DoubleSide, roughness: 0.7, emissive: colour, emissiveIntensity: 0.12 }), shape = new THREE.ShapeGeometry(wing, 8).rotateX(Math.PI / 2), left = new THREE.Mesh(shape, look), right = new THREE.Mesh(shape, look), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.14, 3, 6), frame); right.scale.x = -1; body.rotation.x = Math.PI / 2; left.castShadow = right.castShadow = true; g.add(left, right, body); g.scale.setScalar(1.5); site.add(g); return { g: g, left: left, right: right, n: n, x: (n - 2) * 6, y: 2, z: -6 + n * 2, goal: null, until: 0 }; });
    const flit = function (fly, dt, t) {
      if (t > fly.until) { const list = lawn.flowers[["daisy", "poppy", "corn", "lion"][Math.floor(Math.random() * 4)]].list.filter(function (f) { return !f.cut; }); fly.goal = list.length ? list[Math.floor(Math.random() * list.length)] : null; fly.until = t + 7 + Math.random() * 8; }
      const goal = fly.goal && !fly.goal.cut ? fly.goal : null, near = goal ? Math.hypot(goal.x - fly.x, goal.z - fly.z) : 9, tx = goal ? goal.x : Math.sin(t * 0.2 + fly.n) * 12, tz = goal ? goal.z : Math.cos(t * 0.17 + fly.n * 2) * 8, ty = goal && near < 1.2 ? goal.y * goal.size + 0.05 : 1.5 + Math.sin(t * 1.3 + fly.n) * 0.4, sits = goal && near < 0.06 && Math.abs(fly.y - ty) < 0.08;
      if (!sits) { const dx = tx - fly.x, dz = tz - fly.z, d = Math.hypot(dx, dz) || 1, v = Math.min(1.9, d * 1.5); fly.x += (dx / d * v + (near > 1 ? Math.sin(t * 5 + fly.n * 3) * 0.9 : 0)) * dt; fly.z += (dz / d * v + (near > 1 ? Math.cos(t * 4.3 + fly.n) * 0.9 : 0)) * dt; fly.y += (ty - fly.y) * Math.min(1, dt * 1.8) + (near > 1 ? Math.sin(t * 9 + fly.n) * 0.5 * dt : 0); fly.g.rotation.y = Math.atan2(dx, dz); }
      fly.g.position.set(fly.x, fly.y, fly.z); const beat = sits ? 0.75 + 0.5 * Math.sin(t * 1.6 + fly.n) : 0.35 + 1.0 * Math.sin(t * 26 + fly.n * 2); fly.left.rotation.z = beat; fly.right.rotation.z = -beat;
    };
    const motes = site.motes(260, [-W / 2, W / 2, -D / 2, D / 2, 6], 0.045, 0xffe9b8), sun = sky.light;
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30, near: 5, far: 130 }); sun.shadow.mapSize.set(site.fine ? 4096 : 1024, site.fine ? 4096 : 1024); sun.shadow.radius = 2; sun.shadow.bias = -0.0004;
    const eye = HOME.eye(kit, { width: W, depth: D, high: 30, walls: site.low, loose: bodies.loose, sides: [-W / 2 + 0.6, W / 2 + 7, -D / 2 + BED, D / 2 - 0.6] });
    let calls = 0;

    return { mode: "mower", gifts: { rain: ["petal", "green", "petal", "twig"], rainNoise: "home-petal", drink: "watering", jam: "hose", toss: "soccer", burst: ["green", 4], confetti: "petal", drops: ["petal", "twig"], crew: "straw", wave: "bubbles", tone: [0.78, 1.0, 0.62], dark: "thunder" }, width: W, depth: D, high: 14, above: 9.5, floor: floor, nav: base.nav, reach: base.reach, start: base.start, world: world, bodies: bodies, litter: litter, lawn: lawn, eye: eye, glow: [0.16, 1.5], speed: 4.4, wet: "grass", door: [W / 2 - 1.6, -4], hours: [15.6, 21.6], around: 1.25, clack: clack, colour: GREEN, chart: [120, 190, 60],
      ground: function () { return 0; },
      dirty: function () { floor.fill(site.patches()); },
      ready: function () { lawn.stripes(); },
      /** A bale instead of a pressed block. */
      block: function () { return { item: mesh(roll, [skin, cap, cap], 0, 0, 0), shape: new C.Cylinder(0.46, 0.46, 0.8, 16), turn: lying, soft: { r: 0.44, share: 0.07 }, sound: "home-bale" }; },
      swept: function (x, z, heading, r, took, who, thrown) {
        if (took <= 0) return;
        const cos = Math.cos(heading), sin = Math.sin(heading); lawn.cut(x, z, heading, r);
        for (let i = 0; i < Math.min(1, took / 14) * 7 * (thrown === undefined ? 1 : thrown); i++) { const side = Math.random() < 0.5 ? -1 : 1, a = 0.8 + Math.random() * 0.7; lawn.chaff(x + cos * side * r * 0.93 - sin * 0.3, 0.25 + Math.random() * 0.1, z - sin * side * r * 0.93 - cos * 0.3, cos * side * a * 1.5 - sin * Math.random() + who.vx * 0.5, 1 + Math.random() * 2.2, -sin * side * a * 1.5 - cos * Math.random() + who.vz * 0.5); }
        lawn.take(x, z, r * 0.93).forEach(function (flower) { if (flower.kind === "clock") sound.hit("home-seeds", { x: flower.x, z: flower.z, gain: 0.4 }); else sound.hit("home-petal", { x: flower.x, z: flower.z, gain: 0.32, rate: [0.89, 1, 1.12, 1.33, 1.5][calls++ * 3 % 5] }); });
      },
      grown: function (x, z, r) { lawn.sprout(x, z, r); },
      step: function (dt, seconds, now) {
        const n = sky.night, dusk = Math.min(1, n * 1.6), lit = dusk * (1 - now.cut), s = Math.sin(now.rider.heading), c = Math.cos(now.rider.heading);
        fire.step(seconds, lit); fairy.step(seconds, lit); glow.step(seconds, n, kit.renderer.domElement.height); lamps.intensity = 60 * lit; glass.emissiveIntensity = 0.95 * lit; warm.emissiveIntensity = 3 * lit; beam.intensity = 90 * dusk * (1 + 7 * now.cut) + 700 * now.cut;
        beam.position.set(now.rider.x + s * 0.9, 0.75, now.rider.z + c * 0.9); beam.target.position.set(now.rider.x + s * 7, 0.1, now.rider.z + c * 7);
        motes.dots.material.opacity = 0.8 * (1 - n); motes.step(dt, seconds, 0.12 + now.storm); kit.renderer.toneMappingExposure = (0.95 + 0.5 * Math.max(n, sky.dusk * 0.75)) * (1 - 0.9 * now.cut);
        lawn.wind = 0.3 + 1.7 * now.storm; green.step(seconds, lawn.wind); flies.forEach(function (f) { f.g.visible = n < 0.4; flit(f, dt, seconds); }); lawn.step(dt, seconds, now.rider, kit.camera.position);
      },
      shadows: function (count) { if (count % 2) sun.shadow.needsUpdate = true; },
      listen: function (now) {
        const day = 1 - sky.night;
        sound.run("home-mow", 0.22 + 0.1 * now.moves + 0.06 * now.work, 0.86 + 0.12 * now.moves - 0.05 * now.work + 0.14 * now.fast); sound.run("home-cut", 0.75 * now.work, 0.95 + 0.1 * now.work);
        sound.run("home-birds", 0.4 * day * day); sound.run("home-night", 0.34 * sky.night); sound.run("home-fire", 0.85 * Math.min(1, sky.night * 1.6) * (1 - now.cut), 1, PIT);
      },
      tour: function (seconds) { const a = 0.75 + 0.85 * Math.sin(seconds * 0.09 - 0.4), far = 0.88; return [Math.cos(a) * W / 2 * far, 6.4, Math.sin(a) * D / 2 * far, -4, 1.6, -3]; },
    };
  };
})();
