/* The living room after film night: popcorn between sofa and table, crisps, chocolate drops, a drink that fell over, dust under everything.
   It starts in the last light of the day, the television runs through the night, and when all is clean the morning sun shines in. */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, W = 40, D = 32, H = 14.3, WIN = { z0: -9.5, z1: 8.5, high: 12.2 };
  HOME.PLACES = HOME.PLACES || {};
  HOME.PLACES.living = function* (site) {
    const THREE = site.THREE, P3 = window.P3, C = site.C, world = site.world, low = site.low, dark = site.dark, mesh = site.mesh, random = site.random, kit = site.kit, sky = site.sky, sound = site.sound, rough = P3.unrest(THREE);
    world.boxes.push(P3.box(0, -D / 2 - 1, W / 2 + 2, 1), P3.box(0, D / 2 + 1, W / 2 + 2, 1), P3.box(-W / 2 - 1, 0, 1, D / 2 + 2), P3.box(W / 2 + 1, 0, 1, D / 2 + 2));

    // ── The room: walls, ceiling, the big window to the garden ──
    const plaster = new THREE.MeshStandardMaterial({ color: 0xe9e1d3, roughness: 0.95, bumpMap: rough, bumpScale: 0.25 }), white = new THREE.MeshPhysicalMaterial({ color: 0xf3efe8, roughness: 0.4, clearcoat: 0.2 }), steel = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.42, metalness: 0.6 }), green = new THREE.MeshStandardMaterial({ color: 0x56655a, roughness: 0.96, bumpMap: rough, bumpScale: 0.25 });
    const slab = function (w, h, d, x, y, z, m) { return mesh(new THREE.BoxGeometry(w, h, d), m || plaster, x, y, z); }, long = WIN.z1 - WIN.z0, middle = (WIN.z0 + WIN.z1) / 2;
    slab(W + 2, H, 1, 0, H / 2, -D / 2 - 0.5); slab(W + 2, H, 1, 0, H / 2, D / 2 + 0.5, green); slab(1, H, D + 2, W / 2 + 0.5, H / 2, 0);
    slab(1, H, D / 2 + WIN.z0 + 1, -W / 2 - 0.5, H / 2, (-D / 2 - 1 + WIN.z0) / 2); slab(1, H, D / 2 - WIN.z1 + 1, -W / 2 - 0.5, H / 2, (D / 2 + 1 + WIN.z1) / 2); slab(1, H - WIN.high, long, -W / 2 - 0.5, (H + WIN.high) / 2, middle);
    slab(W + 2, 0.6, D + 2, 0, H + 0.3, 0, new THREE.MeshStandardMaterial({ color: 0xf4f0e9, roughness: 1 }));
    const skirt = function (w, d, x, z) { mesh(new THREE.BoxGeometry(w, 0.5, d), white, x, 0.25, z, false); };
    skirt(W, 0.09, 0, D / 2 - 0.045); skirt(0.09, D, W / 2 - 0.045, 0); skirt(0.09, D / 2 + WIN.z0, -W / 2 + 0.045, (-D / 2 + WIN.z0) / 2); skirt(0.09, D / 2 - WIN.z1, -W / 2 + 0.045, (D / 2 + WIN.z1) / 2);
    [0.09, WIN.high - 0.09].forEach(function (y) { mesh(new THREE.BoxGeometry(0.34, 0.18, long), steel, -W / 2 - 0.3, y, middle); }); for (let i = 0; i <= 3; i++) mesh(new THREE.BoxGeometry(0.34, WIN.high, 0.2), steel, -W / 2 - 0.3, WIN.high / 2, WIN.z0 + long * i / 3);
    const pane = mesh(new THREE.PlaneGeometry(long, WIN.high), new THREE.MeshPhysicalMaterial({ color: 0x9fb4b8, roughness: 0.03, transparent: true, opacity: 0.10, depthWrite: false }), -W / 2 - 0.34, WIN.high / 2, middle, false); pane.rotation.y = Math.PI / 2; pane.receiveShadow = false;
    yield [0.34, "house"];
    const [tiles, grass, linen, teddy, wool, walnut, oak, parquet] = yield Promise.all([site.look("patio_tiles", 2, 7), site.look("leafy_grass", 8, 12, { color: 0x86b85a }), site.maps("rough_linen", 1, 1), site.maps("curly_teddy_natural", 1, 1), site.maps("poly_wool_herringbone", 1, 1), site.look("old_wooden_floor_01", 1, 1, { roughness: 0.9 }, "walnut"), site.look("laminate_floor_02", 0.5, 0.5, { color: 0xd8c3a5 }), site.maps("herringbone_parquet", W / 13, D / 13)]);
    mesh(new THREE.BoxGeometry(14, 0.3, D + 20), tiles, -W / 2 - 8, -0.2, 0, false); mesh(new THREE.PlaneGeometry(60, 90).rotateX(-Math.PI / 2), grass, -W / 2 - 44, -0.12, 0, false);
    const hang = [[WIN.z0 - 0.2, 5.4, 9, 0], [WIN.z1 + 0.2, 5.4, 9, 0], [WIN.z0 + 5.4, 6.2, 9, 0.42]].map(function (a) { const c = HOME.curtain(THREE, { wide: a[1], high: H - 0.5, folds: a[2], colour: a[3] ? 0xffffff : 0xd9c4a2, cloth: linen[0], sheer: a[3] }); c.group.position.set(-W / 2 + (a[3] ? 0.42 : 0.75), (H - 0.5) / 2 + 0.1, a[0]); c.group.rotation.y = Math.PI / 2; site.add(c.group); return c; });
    mesh(new THREE.BoxGeometry(0.16, 0.16, long + 8), steel, -W / 2 + 0.62, H - 0.3, middle);

    // ── What stands here ──
    yield [0.44, "things"];
    const cloth = function (set, colour, more) { return new THREE.MeshStandardMaterial(Object.assign({ map: set[0], normalMap: set[1], roughness: 0.95, color: colour }, more || {})); };
    const sofa = site.stand(HOME.sofa(THREE, { x: 0, z: 7.0, width: 15.4, cloth: cloth(teddy, 0xe6ddd0, { normalScale: new THREE.Vector2(0.9, 0.9) }), wood: walnut })), lamp = site.stand(HOME.arc(THREE, { x: 13.4, z: 9.6, turn: Math.PI - 0.5, reach: 5.4, high: 10.4 }));
    const slats = HOME.slats(THREE, 24, H - 0.02, walnut); slats.position.set(0, 0, -D / 2); site.add(slats);
    const RUG = { x: 0, z: -1.6, width: 19, depth: 12.4 }, TABLE = { x: 0, z: -1.9 }, CHAIR = { x: 12.6, z: -3.6 };
    const [board, table] = yield Promise.all([site.model("modern_wooden_cabinet", 0, -D / 2 + 1.75, 0, 1), site.model("modern_coffee_table_01", TABLE.x, TABLE.z, Math.PI / 2, 1.08, 0.12), site.model("mid_century_lounge_chair", CHAIR.x, CHAIR.z, -2.2, 1)]);
    site.tall(0, -D / 2 + 1.75, board.size.x / 2, board.size.z / 2 + 0.1, board.size.y); world.rounds.push({ x: CHAIR.x, z: CHAIR.z, r: 1.75 }); dark.push({ x: CHAIR.x, z: CHAIR.z, r: 1.2, lift: 1.4, much: 0.6 }); site.tall(CHAIR.x, CHAIR.z, 2.3, 2.3, 5.8, 0, false);
    [-1, 1].forEach(function (s) { world.boxes.push(P3.box(TABLE.x + s * (table.size.x / 2 - 0.42), TABLE.z, 0.30, table.size.z / 2 - 0.06)); });      // between the legs of the table it drives through
    low.push(Object.assign(P3.box(TABLE.x, TABLE.z, table.size.x / 2, table.size.z / 2), { y0: 1.78, y1: table.size.y + 0.12 })); dark.push(Object.assign(P3.box(TABLE.x, TABLE.z, table.size.x / 2, table.size.z / 2), { lift: 1.9, much: 0.55 }));
    const tv = HOME.screen(THREE, 9.4); tv.group.position.set(0, board.size.y + 0.85 + tv.high / 2, -D / 2 + 0.46); site.add(tv.group);
    mesh(HOME.soft(THREE, 6.2, 0.36, 0.55, 0.14, 3), new THREE.MeshStandardMaterial({ color: 0x26272a, map: wool[0], roughness: 0.95 }), 0, board.size.y + 0.19, -D / 2 + 2.15);
    const shelf = HOME.shelf(THREE, { cols: 6, rows: 4, cell: 1.92, deep: 1.7, wood: walnut, random: random }); shelf.group.position.set(-3, 0, D / 2 - 0.86); shelf.group.rotation.y = Math.PI; site.add(shelf.group); site.tall(-3, D / 2 - 0.86, shelf.wide / 2, 0.86, shelf.high);
    yield [0.52, "things"];
    const plant = function (name, only, x, z, r, h, colour, scale, y) { const p = HOME.pot(THREE, r, h, colour); p.position.set(x, y || 0, z); site.add(p); if (!y) { world.rounds.push({ x: x, z: z, r: r }); dark.push({ x: x, z: z, r: r, much: 0.5 }); } return site.model(name, x, z, random() * 6, scale, (y || 0) + h - 0.3, only); };
    yield Promise.all([plant("pachira_aquatica_01", /_d$/, -16.4, -12.4, 1.35, 2.0, 0xd9d2c6, 1.15), plant("calathea_orbifolia_01", /_b$/, 16.6, -12.8, 1.25, 1.9, 0x3d4a45, 2.4), plant("calathea_orbifolia_01", /_a$/, 5.4, -D / 2 + 1.75, 0.42, 0.62, 0xc46a45, 1.15, board.size.y)]);
    [[0, 3.6, 4.7, 9.2, 7.6, D / 2, Math.PI], [2, 3.6, 4.7, 13.6, 7.6, D / 2, Math.PI], [1, 6.6, 4.6, W / 2, 7.8, -3.4, -Math.PI / 2]].forEach(function (a) { const p = HOME.art(THREE, a[0], a[1], a[2], random); p.position.set(a[3], a[4], a[5]); p.rotation.y = a[6]; site.add(p); });
    const door = new THREE.Group(), leaf = new THREE.Mesh(new THREE.BoxGeometry(0.14, 11.2, 4.9), oak), top = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 5.4), white), knob = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.55, 4, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.3, metalness: 0.8 }));      // the door to the hall
    leaf.position.y = 5.6; top.position.y = 11.45; knob.position.set(-0.24, 5.4, -1.9); door.add(leaf, top, knob); [-2.55, 2.55].forEach(function (z) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 11.6, 0.3), white); post.position.set(0, 5.7, z); door.add(post); }); door.traverse(function (m) { m.receiveShadow = true; }); door.position.set(W / 2 - 0.06, 0, 8); site.add(door);

    // ── The floor and what lies on it ──
    yield [0.60, "floor"];
    const base = site.floor({ width: W, depth: D, thick: 3, sticky: 3, start: { x: -14, z: 10.6, heading: Math.PI / 2 + 0.7 } }), floor = base.floor, shade = HOME.shade(THREE, W, D, dark); site.trash.push(shade.texture);
    const pattern = HOME.paint(THREE, 1024, 668, function (g) { g.fillStyle = "#e9e0d0"; g.fillRect(0, 0, 1024, 668); g.strokeStyle = "#4a4038"; g.lineWidth = 7; g.lineJoin = "round"; const N = 5, w = 1024 / N, h = 668 / 3, j = function () { return (random() - 0.5) * 9; }; for (let r = -1; r <= 3; r++) for (let c = -1; c <= N; c++) { g.beginPath(); const x = (c + (r % 2 ? 0.5 : 0)) * w, y = r * h; g.moveTo(x + w / 2 + j(), y + j()); g.lineTo(x + w + j(), y + h / 2 + j()); g.lineTo(x + w / 2 + j(), y + h + j()); g.lineTo(x + j(), y + h / 2 + j()); g.closePath(); g.stroke(); } g.lineWidth = 5; g.strokeRect(16, 16, 992, 636); }); site.trash.push(pattern);
    const ground = HOME.ground(THREE, { floor: floor, width: W, depth: D, map: parquet[0], normal: parquet[1], rough: parquet[2], tint: 0xe6d2b8, shade: shade, mirror: site.fine ? site.extras : null, shine: 0.55, bump: 0.7 }); site.add(ground.mesh); if (ground.mirror) site.trash.push(ground.mirror);
    const rug = HOME.rug(THREE, Object.assign({ floor: floor, art: pattern, shade: shade, random: random, hem: 0xcdc2ae }, RUG)); site.add(rug.group);
    const height = function (x, z) { return rug.on(x, z) * rug.high; }, litter = HOME.litter(THREE, { floor: floor, world: world, random: random, shade: shade, ground: height, taken: site.taken }); site.add(litter.group);
    const under = function (x, z) { return Math.abs(x) < 7.6 && Math.abs(z - 7) < 2.6; };

    // ── Loose things with weight ──
    const bodies = HOME.bodies(C, world, { width: W, depth: D }), clack = function (body, name, gain) { body.addEventListener("collide", function (e) { const hard = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (hard > 0.8) sound.hit(name, { x: body.position.x, z: body.position.z, force: hard / 6, gain: gain }); }); return body; };
    bodies.still(new C.Box(new C.Vec3(RUG.width / 2, rug.high / 2, RUG.depth / 2)), RUG.x, rug.high / 2, RUG.z); bodies.still(new C.Box(new C.Vec3(7.7, 1.4, 2.7)), 0, sofa.under + 1.45, 7); bodies.still(new C.Box(new C.Vec3(table.size.x / 2, 0.12, table.size.z / 2)), TABLE.x, table.size.y, TABLE.z);
    const drop = function (item, x, y, z, a, b, c) { item.position.set(x, y, z); item.rotation.set(a || 0, b || 0, c || 0); site.add(item); return item; };
    [[-8.7, 1.5, 0.9], [-13.4, -3.6, 2.2], [8.9, 4.2, 0.2]].forEach(function (p) { clack(bodies.loosen(drop(HOME.can(THREE), p[0], 0.3, p[1], Math.PI / 2, 0, p[2]), new C.Cylinder(0.182, 0.182, 0.62, 14), 0.12, 0.25), "home-can", 0.45); });
    clack(bodies.loosen(drop(HOME.bucket(THREE), 5.6, 0.75, 1.0, Math.PI / 2, 0, -1.0), new C.Cylinder(0.62, 0.46, 1.35, 16), 0.16, 0.45), "home-brick", 0.3); clack(bodies.loosen(drop(HOME.remote(THREE), -3.4, 0.3, 3.9, 0, 0.7, 0), new C.Box(new C.Vec3(0.12, 0.05, 0.49)), 0.14, 0.5), "home-brick", 0.6);
    const rust = cloth(wool, 0xd98a5c), moss = cloth(wool, 0x9aa57e), sand = cloth(teddy, 0xf0e4cf);
    [[rust, 10.4, 4.6, 0.4, 2.5], [moss, -8.7, 4.4, 1.1, 2.3]].forEach(function (p) { clack(bodies.loosen(drop(HOME.cushion(THREE, p[4], p[0]), p[1], 0.8, p[2], 0, p[3], 0), new C.Box(new C.Vec3(p[4] * 0.42, 0.34, p[4] * 0.42)), 0.35, 0.75, undefined, { r: p[4] * 0.42, share: 0.06 }), "home-sofa", 0.4); });
    [[rust, -5.2, 0.5], [moss, 5.0, -0.4], [sand, 3.7, 0.3]].forEach(function (p, i) { const c = drop(HOME.cushion(THREE, 2.4, p[0]), p[1], sofa.under + 2.95, 7.0); c.rotation.set(1.15, 0, 0); c.rotateY(p[2]); c.position.z = 6.95 - i * 0.12; });
    clack(bodies.loosen(drop(HOME.pouf(THREE, 1.45, 1.7, cloth(wool, 0xc7b69a)), 11.4, 0.9, -8.6), new C.Cylinder(1.45, 1.45, 1.7, 18), 0.9, 0.7, undefined, { r: 1.3, share: 0.12 }), "home-sofa", 0.4);

    // ── Light ──
    const film = new THREE.SpotLight(0xffffff, 0, 46, 1.22, 1, 1.15); film.position.set(0, tv.group.position.y, -D / 2 + 1.0); film.target.position.set(0, 0.5, 5); film.castShadow = true; film.shadow.mapSize.set(1024, 1024); film.shadow.bias = -0.0016; film.shadow.normalBias = 0.14; film.shadow.radius = 5; site.add(film, film.target, lamp.down, lamp.down.target, lamp.up);
    const day = new THREE.RectAreaLight(0xcfe2ff, 0, long, WIN.high); day.position.set(-W / 2 - 0.2, WIN.high / 2, middle); day.lookAt(0, WIN.high / 2 - 1, middle); site.add(day);
    const beam = new THREE.SpotLight(0xe8f3ff, 0, 24, 0.58, 0.8, 0.55); site.add(beam, beam.target);
    const sun = sky.light; Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 26, bottom: -26, near: 5, far: 120 }); sun.shadow.mapSize.set(3072, 3072); sun.shadow.radius = 2; sun.shadow.bias = -0.0006;
    const motes = site.motes(site.fine ? 300 : 120, [-W / 2, W * 0.3, -D * 0.4, D * 0.4, 9], 0.04, 0xffeccb), eye = HOME.eye(kit, { width: W, depth: D, high: H, walls: low, loose: bodies.loose }), probe = HOME.probe(THREE, kit, [0, 6.5, 0]); site.trash.push(probe);
    if (ground.mirror) ground.mirror.hidden = [litter.group, motes.dots];
    [film, lamp.down].forEach(function (light) { light.shadow.autoUpdate = false; });
    let strong = 0;

    return { mode: "vacuum", width: W, depth: D, high: H - 1.5, floor: floor, nav: base.nav, reach: base.reach, start: base.start, world: world, bodies: bodies, litter: litter, rug: rug, mirror: ground.mirror, eye: eye, probe: probe, glow: [0.18, 1.35], speed: 4.2, wet: "cola", door: [W / 2 - 2.2, 8], hours: [18.4, 32.4], around: 0.85,
      ground: height, clack: clack, cushions: [rust, moss, sand],
      dirty: function () {
        const here = site.patches(), more = Math.max(1, site.much), j = function () { return (random() - 0.5) * 1.6; };
        floor.fill(function (x, z) { if (!here(x, z)) return 0; const a = Math.sin(x * 0.9 + z * 0.4) * Math.sin(z * 0.7 - x * 0.3), edge = Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z)); return Math.min(1, 0.60 + 0.16 * a + 0.35 * Math.exp(-edge / 2.2) + (under(x, z) ? 0.4 : 0)); });
        const heap = function (kind, x, z, count, radius) { litter.heap(kind, x, z, Math.round(count * more), radius); };
        heap("corn", 4.4 + j(), 1.9 + j(), 140, 1.5); heap("corn", 2.4, 2.4, 50, 3.4); heap("corn", -2 + j(), 3.6, 34, 4.5); heap("corn", 0, 7.4, 28, 5.5); heap("crumb", -4.6 + j(), 1.6, 180, 2.6); heap("crumb", 3, 0, 160, 5); heap("crumb", 11, -1, 100, 2.6); heap("crumb", 0, 7, 90, 6);
        heap("chip", -5.2 + j(), 1.4 + j(), 24, 2.0); heap("chip", 9.8, 0.6, 12, 1.8); heap("sweet", 8.6 + j(), 3.4 + j(), 34, 2.1); heap("sweet", -9.5 + j(), -5 + j(), 14, 2.4);
        for (let i = 0; i < 26; i++) litter.heap("fluff", (random() - 0.5) * 14, 5.4 + random() * 3.6, 1, 0.3); [[-18.6, -14.6], [18.4, 14.6], [18.8, 2], [-18.7, 13], [8, 14.8], [-15, 14.9], [14.4, -14.6]].forEach(function (p) { litter.heap("fluff", p[0], p[1], 3, 0.7); }); for (let i = 0; i < 60; i++) litter.heap("hair", (random() - 0.5) * (W - 3), (random() - 0.5) * (D - 3), 1, 0.3);
        litter.keep(function (one) { return floor.at(one.x, one.z) > 0.02; });
        [[-10.6, 0.6, 1.5, 1.5], [-11.7, 1.3, 1.0, 1.4], [-9.6, 0.1, 1.0, 1.2], [-12.7, 1.7, 0.55, 1.1], [-10.9, -0.8, 0.6, 1.0], [-13.3, 0.6, 0.24, 0.9], [-12.4, 2.6, 0.2, 0.9], [-8.8, 0.9, 0.8, 0.9]].forEach(function (s) { floor.add(s[0], s[1], s[2], s[3], 1, true); });      // a drink fell over and ran out: on the parquet it stands as a puddle, in the wool it is a stain
      },
      swept: function (x, z, heading, r) { if (rug.on(x, z) > 0) rug.brush(x, z, heading, r); },
      step: function (dt, seconds, now) {
        const n = Math.max(sky.night, sky.dusk * 0.8), up = 1 - sky.night, s = Math.sin(now.rider.heading), c = Math.cos(now.rider.heading), cut = now.cut;
        lamp.glow(n * 0.42 * (1 - cut)); tv.step(seconds, (0.35 + 0.65 * n) * (1 - cut)); film.color.copy(tv.light); film.intensity = 120 * tv.strong * (0.25 + 0.75 * n) * (1 - cut);
        strong += ((eye.roof(now.rider.x, now.rider.z, 0.2) < 90 ? 1 : n) - strong) * Math.min(1, dt * 4); beam.intensity = 9 * strong * (1 + 9 * cut) + 90 * cut; beam.angle = 0.58 + 0.22 * cut; beam.position.set(now.rider.x + s * 0.7, 0.55 + now.up, now.rider.z + c * 0.7); beam.target.position.set(now.rider.x + s * 7, 0.1, now.rider.z + c * 7);
        day.intensity = 5.2 * up * (1 - 0.6 * sky.dusk) + 0.05; day.color.setRGB(0.80 + 0.2 * sky.dusk, 0.88 - 0.24 * sky.dusk, 1.0 - 0.42 * sky.dusk);
        kit.renderer.toneMappingExposure = (1.12 - 0.10 * n) * (1 - 0.76 * cut); motes.dots.material.opacity = 0.16 + 0.44 * up; motes.step(dt, seconds, 0);
        hang.forEach(function (h, i) { h.step(seconds + i * 2, (i === 2 ? 0.55 : 0.12) + now.storm * 3); });
      },
      shadows: function (count) { if (count % 9 === 4) sun.shadow.needsUpdate = true; else (count % 2 ? film : lamp.down).shadow.needsUpdate = true; },
      listen: function (now) {
        const soft = rug.on(now.rider.x, now.rider.z), below = eye.roof(now.rider.x, now.rider.z, 0) < 90 ? 0.9 : 1;
        sound.run("home-floor", (0.20 + 0.10 * now.moves + 0.06 * now.work) * (1 - soft) * below, (0.92 + 0.10 * now.moves + 0.12 * now.fast) * below); sound.run("home-rug", (0.22 + 0.10 * now.moves + 0.06 * now.work) * soft * below, (0.86 + 0.08 * now.moves + 0.12 * now.fast) * below);
        sound.run("home-night", 0.10 * sky.night, 1, { x: -W / 2, z: 0 }); sound.run("home-birds", 0.22 * (1 - sky.night), 1, { x: -W / 2, z: 0 }); sound.run("home-clock", 0.05, 1, { x: -3, z: D / 2 });
      },
      tour: function (seconds) { const a = seconds * 0.075 - 0.6; return [Math.cos(a) * (W / 2 - 4), H - 3.4, Math.sin(a) * (D / 2 - 4), -Math.cos(a) * 3, 1, -Math.sin(a) * 2.4]; },
    };
  };
})();
