/* Small dirt that is really there, piece by piece: popcorn, crumbs, leaves, coffee beans, toy bricks, shards, gravel, screws, coins, gummy bears. Every piece lies somewhere, on the
   floor or on others (heaps), is drawn in by the suction, flicked by the side brushes, pushed aside by the bumper, rolls and comes to
   rest. What is flicked onto a clean floor leaves a little dust there (P3.Floor), so counting and auto mode find it again.

   HOME.litter(THREE, { floor, world, random, ground, shade, taken, tones, water, float, kinds }) gives { group, add, heap, step, left, count }
     ground(x, z)                       how high the floor is there (a rug)
     holds(x0, z0, x1, z1)              is something firm between here and there? What the robot pushes would otherwise slip through a thin board
     shade                              how dark it is there (HOME.shade): a piece under the sofa is as dark as the floor it lies on
     tones                              other colours for a kind in this place: { leaf: [[r, g, b], …] }
     water                              it all lies under water: everything sinks slowly
     float                              how fast things fall, 1: as on earth (0.16 on the moon)
     kinds                              what can lie there, so that nothing else has to be made (more: these besides the usual ones); what a gift brings must be among them
     add(kind, x, z, options)           one piece; its kinds: see KINDS; options: y, vx, vy, vz: it is thrown; who: by whom
     heap(kind, x, z, count, radius)    many, on top of each other in the middle
     step(dt, rider, on)                once a frame; on: 0 to 1, how strongly the robot sucks; more than 1: how much further it reaches
     stir(x, z, r, vx, vz, high)        something rolls through it (a ball, a pumpkin), up to `high`: what lies in its way is kicked aside
     wind                               how hard it blows, 0 to 1: what is light and lies on top flutters where it lies
     draw(x, z, r, to, by)              another robot takes what lies within r: to: { x, z } where it goes, by: whose doing it is
     fly(x, z, r, to, options)          everything within r whirls through the air to a place that may move; options: inner (only from there on), life (seconds), high, by
     fade(test)                         what lies still and test(piece) picks shrinks away within half a second (its mark: piece.fading, 1 down to 0.001); what is kicked meanwhile stays
     clear()                            nothing lies there any more
     taken(piece, by)                   called for every piece that is gone for good

   How it lies on each other: most kinds count how many of them lie in one square (CELL), and every three lift the next by a step. What makes a real layer (bed: how
   much one of them adds to its square: leaves, wrapping paper) has a surface that runs smoothly from square to square: a piece comes to rest on it wherever it lands, as steep
   as the heap is there, everything else lies on top of it, what loses its hold sinks, and a wall that is too steep slides down. */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2, CELL = 0.36, R = 0.98;
  const KINDS = {                                                 // much: what a piece counts, in squares of dust (P3.Floor); size; how high one lies on another; how easily it flies; how it comes to a halt; how much of it is there at most
    corn: { size: 0.15, much: 12, step: 0.115, light: 1, drag: 3.2, most: 460, looks: 3 }, crumb: { size: 0.037, much: 2, step: 0.03, light: 0.8, drag: 5, most: 900, looks: 1 }, chip: { size: 0.24, much: 14, step: 0.06, light: 1.1, drag: 4, most: 70, looks: 1 },
    sweet: { size: 0.085, much: 10, step: 0.07, light: 0.7, drag: 1.1, most: 160, looks: 1 }, fluff: { size: 0.29, much: 12, step: 0.12, light: 2.2, drag: 2.2, most: 90, looks: 2 }, hair: { size: 0.5, much: 4, step: 0, light: 0, drag: 9, most: 90, looks: 2 },
    feather: { size: 0.26, much: 8, step: 0.03, light: 2.0, drag: 3, most: 260, looks: 1, falls: 1.1 }, confetti: { size: 0.10, much: 4, step: 0.012, light: 1.6, drag: 4, most: 520, looks: 1, falls: 2.4 },      // falls: no faster than that, as the air carries it
    skin: { size: 0.17, much: 8, step: 0.03, light: 2.0, drag: 4, most: 160, looks: 1, falls: 1.3, lie: 0.16 },
    bean: { size: 0.062, much: 4, step: 0.05, light: 0.7, drag: 2.6, most: 900, looks: 1, lie: 0.60 }, loop: { size: 0.115, much: 9, step: 0.06, light: 0.9, drag: 2.4, most: 420, looks: 1, lie: 0.34 }, brick: { size: 0.17, much: 16, step: 0.12, light: 0.5, drag: 5, most: 170, looks: 1, lie: 0.30 },
    paper: { size: 0.20, much: 14, step: 0.16, light: 1.5, drag: 2.6, most: 60, looks: 1, lie: 0.78 }, straw: { size: 0.24, much: 4, step: 0.02, light: 1.4, drag: 6, most: 420, looks: 1, lie: 0.12 }, crayon: { size: 0.25, much: 15, step: 0.07, light: 0.5, drag: 2.0, most: 60, looks: 1, lie: 0.17 },
    stone: { size: 0.12, much: 9, step: 0.08, light: 0.5, drag: 5, most: 700, looks: 2, lie: 0.55 }, grit: { size: 0.045, much: 3, step: 0.035, light: 0.7, drag: 5, most: 1100, looks: 1, lie: 0.55 }, shard: { size: 0.22, much: 12, step: 0.05, light: 0.6, drag: 5, most: 260, looks: 2, lie: 0.20 }, twig: { size: 0.34, much: 10, step: 0.04, light: 1.0, drag: 6, most: 260, looks: 2, lie: 0.10 }, nut: { size: 0.115, much: 9, step: 0.08, light: 0.7, drag: 1.4, most: 300, looks: 1, lie: 0.72 },
    screw: { size: 0.15, much: 11, step: 0.04, light: 0.5, drag: 3, most: 260, looks: 2, lie: 0.30 }, coin: { size: 0.14, much: 12, step: 0.025, light: 0.6, drag: 2.4, most: 420, looks: 1, lie: 0.10 }, star: { size: 0.15, much: 9, step: 0.05, light: 1.3, drag: 3, most: 520, looks: 1, lie: 0.24 }, gum: { size: 0.13, much: 10, step: 0.10, light: 0.6, drag: 4, most: 380, looks: 2, lie: 0.60 },
    wrap: { size: 0.17, much: 12, step: 0.10, light: 0.8, drag: 2.6, most: 280, looks: 1, lie: 0.34 }, mallow: { size: 0.15, much: 10, step: 0.12, light: 1.8, drag: 3, most: 420, looks: 1, lie: 0.66 }, ribbon: { size: 0.27, much: 7, step: 0.05, light: 1.9, drag: 4, most: 320, looks: 2, lie: 0.24, falls: 2.0 }, slip: { size: 0.18, much: 8, step: 0.015, light: 1.7, drag: 4.5, most: 320, looks: 1, lie: 0.07, falls: 1.6 },
    flask: { size: 0.36, much: 26, step: 0.20, light: 0.8, drag: 1.6, most: 90, looks: 1, lie: 0.36 }, gem: { size: 0.13, much: 11, step: 0.09, light: 0.6, drag: 4, most: 420, looks: 2, lie: 0.62 }, marble: { size: 0.105, much: 10, step: 0.11, light: 0.6, drag: 0.7, most: 300, looks: 1, lie: 1.0 }, puff: { size: 0.30, much: 12, step: 0.16, light: 2.2, drag: 2, most: 260, looks: 1, lie: 0.55, falls: 1.0 }, flake: { size: 0.115, much: 6, step: 0.03, light: 1.7, drag: 4, most: 700, looks: 1, lie: 0.16, falls: 1.2 },      // lie: how high its middle is over the floor, in its own size
  };
  const LIMP = { hair: 1.1, ribbon: 0.8, tinsel: 0.8, fluff: 0.5, noodle: 0.5, feather: 0.4, shaving: 0.4, hay: 0.3, straw: 0.2 };
  const MOUTH = 0.55;                                             // so far before its middle the robot takes things in
  /** How strongly the air draws at a piece, 0 to 1 and more: nothing far away and behind, more and more the nearer it comes. Heavy things feel less of it. */
  const draws = function (k, far, ahead, pull, more) { const wide = (k.light > 2 ? 0.95 : 0.60) + more, near = 1 - (far - R) / wide; if (near <= 0 || pull <= 0.3 || !k.light) return 0; const before = Math.min(1, Math.max(0, (ahead - 0.15 + more * 0.5) * 2)); return near * near * before * k.light; };
  const LIE = { sweet: 0.56, chip: 0.25, fluff: 0.36, feather: 0.10, confetti: 0.16 }, FLAT = { sweet: 1, skin: 1, brick: 1, straw: 1, crayon: 1, loop: 1, shard: 1, twig: 1, screw: 1, coin: 1, star: 1, wrap: 1, ribbon: 1, slip: 1, flask: 1, flake: 1, gum: 1 };      // FLAT: how it lies when nobody has touched it
  const PURE = { brick: 1, sweet: 1, confetti: 1, crayon: 1, gum: 1, wrap: 1, marble: 1, ribbon: 1, coin: 1, star: 1, gem: 1 };      // what is made in one colour, not grown
  const TONES = {                                                 // the colours of what comes in many
    confetti: [[0.95, 0.12, 0.30], [0.98, 0.55, 0.04], [0.10, 0.45, 0.95], [0.10, 0.70, 0.35], [0.60, 0.18, 0.90], [0.98, 0.82, 0.10]], sweet: [[0.80, 0.07, 0.05], [0.95, 0.42, 0.03], [0.95, 0.74, 0.06], [0.10, 0.48, 0.16], [0.05, 0.24, 0.72], [0.32, 0.12, 0.05]],
    skin: [[0.62, 0.30, 0.09], [0.50, 0.19, 0.05], [0.72, 0.42, 0.16]], bean: [[0.16, 0.070, 0.028], [0.115, 0.048, 0.020], [0.21, 0.098, 0.040]], loop: [[0.80, 0.10, 0.10], [0.88, 0.40, 0.04], [0.90, 0.66, 0.08], [0.22, 0.52, 0.12], [0.36, 0.14, 0.56], [0.12, 0.34, 0.66]],
    brick: [[0.72, 0.020, 0.018], [0.018, 0.14, 0.58], [0.90, 0.56, 0.010], [0.02, 0.32, 0.075], [0.82, 0.80, 0.76], [0.86, 0.20, 0.015], [0.10, 0.48, 0.62]], paper: [[0.84, 0.83, 0.80]], straw: [[0.62, 0.44, 0.15], [0.74, 0.56, 0.24], [0.50, 0.34, 0.11]], crayon: [[0.80, 0.03, 0.04], [0.03, 0.20, 0.72], [0.04, 0.45, 0.12], [0.92, 0.62, 0.02], [0.55, 0.08, 0.62], [0.95, 0.32, 0.02], [0.95, 0.30, 0.50]],    stone: [[0.42, 0.40, 0.37], [0.55, 0.52, 0.47], [0.30, 0.29, 0.28]], grit: [[0.50, 0.42, 0.31], [0.38, 0.32, 0.24]], shard: [[0.62, 0.25, 0.10], [0.70, 0.36, 0.17], [0.50, 0.17, 0.07]], twig: [[0.26, 0.15, 0.08], [0.34, 0.21, 0.12]], nut: [[0.36, 0.15, 0.04], [0.46, 0.22, 0.07]], screw: [[0.72, 0.73, 0.75], [0.80, 0.62, 0.26]], coin: [[0.95, 0.62, 0.12], [0.90, 0.55, 0.10]], star: [[1.0, 0.72, 0.16], [1.0, 0.86, 0.42], [0.62, 0.78, 1.0]],
    gum: [[0.86, 0.06, 0.06], [0.95, 0.46, 0.03], [0.95, 0.78, 0.06], [0.14, 0.62, 0.12], [0.86, 0.12, 0.42]], wrap: [[0.85, 0.05, 0.12], [0.05, 0.32, 0.80], [0.95, 0.66, 0.06], [0.10, 0.55, 0.22], [0.52, 0.12, 0.74]], mallow: [[0.95, 0.92, 0.90], [0.95, 0.62, 0.72]], ribbon: [[0.86, 0.05, 0.08], [0.95, 0.66, 0.10], [0.06, 0.42, 0.24]], slip: [[0.90, 0.84, 0.68]], flask: [[0.60, 0.82, 0.90], [0.42, 0.76, 0.48]], gem: [[0.32, 0.66, 0.95], [0.62, 0.36, 0.95], [0.30, 0.90, 0.72]],
    marble: [[0.10, 0.42, 0.90], [0.86, 0.12, 0.10], [0.10, 0.62, 0.30], [0.92, 0.62, 0.06]], puff: [[0.24, 0.25, 0.31], [0.32, 0.32, 0.38]], flake: [[0.86, 0.93, 1.0]],
  };

  function shapes(THREE, random, wanted) {
    const P3 = window.P3;
    const lump = function (detail, r, rough, tone) {              // a round thing that is not quite round, every corner with its own colour
      const g = new THREE.IcosahedronGeometry(r, detail).deleteAttribute("uv"), p = g.attributes.position, c = new Float32Array(p.count * 3), a = random() * 9, b = random() * 9;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r, k = 1 + rough * (Math.sin(x * 5 + a) * Math.sin(y * 6 + b) + 0.5 * Math.sin(z * 9 + a * 2)); p.setXYZ(i, x * r * k, y * r * k, z * r * k); const t = tone(k, x, y, z); c.set(t, i * 3); }
      g.setAttribute("color", new THREE.BufferAttribute(c, 3)); return HOME.smooth(g);
    };
    const corn = function () {                                    // popped: a heart with a brown skin, and soft white lobes that burst out of it
      const parts = [lump(1, 0.40, 0.1, function () { return [0.60, 0.33, 0.08]; })], count = 5 + Math.floor(random() * 2);
      for (let n = 0; n < count; n++) { const a = n / count * TAU + random() * 0.5, up = random() * 1.3 - 0.25, r = 0.40 + random() * 0.20, far = 0.42 + random() * 0.16, x = Math.cos(a) * Math.cos(up) * far, y = Math.sin(up) * far + 0.12, z = Math.sin(a) * Math.cos(up) * far, g = lump(1, r, 0.13, function (k, px, py, pz) { const inside = Math.max(0, Math.min(1, 0.55 - 0.9 * (px * x + py * y + pz * z) / far)); return [0.94 - 0.10 * inside, 0.86 - 0.24 * inside, 0.68 - 0.42 * inside]; }); g.translate(x, y, z); parts.push(g); }
      return P3.geometry.mergeGeometries(parts).scale(0.95, 0.95, 0.95);
    };
    const rings = new THREE.RingGeometry(0.0, 1, 26, 5).deleteAttribute("uv"), rp = rings.attributes.position, rc = new Float32Array(rp.count * 3);
    for (let i = 0; i < rp.count; i++) { const x = rp.getX(i) * 1.12, z = rp.getY(i) * 0.86, d = Math.hypot(rp.getX(i), rp.getY(i)), edge = Math.pow(d, 5); rp.setXYZ(i, x, 0.30 * (x * x - z * z * 0.8) + 0.045 * Math.sin(x * 9 + z * 5), z); rc.set([0.86 - 0.24 * edge, 0.56 - 0.24 * edge, 0.16 - 0.08 * edge], i * 3); } rings.setAttribute("color", new THREE.BufferAttribute(rc, 3)); rings.computeVertexNormals();
    const sweet = new THREE.SphereGeometry(1, 18, 12).scale(1, 0.56, 1).deleteAttribute("uv");
    const crumb = lump(1, 1, 0.42, function (k) { const t = 0.35 + 0.75 * k * k; return [0.50 * t, 0.29 * t, 0.11 * t]; });
    // a feather: a quill, and to its sides a vane that is bent up a little and frayed at its end; confetti: small stiff squares
    const vane = new THREE.PlaneGeometry(0.62, 2, 6, 14).rotateX(-Math.PI / 2).deleteAttribute("uv"), vp = vane.attributes.position, vc = new Float32Array(vp.count * 3);
    for (let i = 0; i < vp.count; i++) { const side = vp.getX(i) / 0.31, long = vp.getZ(i), wide = 0.31 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(long * 0.98 + 0.12), 2.6)), 0.7) * (long > 0.72 ? 0.22 : 1); vp.setXYZ(i, side * wide, 0.16 * long * long + 0.10 * Math.abs(side) * wide / 0.31, long + Math.abs(side) * -0.16); const t = 0.86 + 0.10 * Math.abs(side) + 0.04 * Math.sin(long * 23); vc.set([t, t * 0.985, t * 0.95], i * 3); }
    vane.setAttribute("color", new THREE.BufferAttribute(vc, 3)); vane.computeVertexNormals();
    const chad = new THREE.PlaneGeometry(1.5, 1.1, 2, 1).rotateX(-Math.PI / 2).deleteAttribute("uv"), hp = chad.attributes.position; for (let i = 0; i < hp.count; i++) hp.setY(i, 0.22 * hp.getX(i) * hp.getX(i)); chad.computeVertexNormals();
    // the skin of an onion; a coffee bean with its fold; a ring of cereal with sugar on it
    const husk = new THREE.PlaneGeometry(1.7, 2, 6, 6).rotateX(-Math.PI / 2).deleteAttribute("uv"), kp = husk.attributes.position, kc = new Float32Array(kp.count * 3);
    for (let i = 0; i < kp.count; i++) { const x = kp.getX(i), z = kp.getZ(i), slim = Math.sqrt(Math.max(0, 1 - z * z * 0.96)); kp.setXYZ(i, x * slim * (1 + 0.1 * Math.sin(z * 5)), 0.34 * x * x * slim + 0.18 * z * z + 0.05 * Math.sin(x * 6 + z * 3), z); const t = 0.8 + 0.3 * Math.abs(Math.sin(x * 9)); kc.fill(t, i * 3, i * 3 + 3); }
    husk.setAttribute("color", new THREE.BufferAttribute(kc, 3)); husk.computeVertexNormals();
    const bean = new THREE.SphereGeometry(1, 14, 10).deleteAttribute("uv"), bp = bean.attributes.position, bc = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), fold = y > 0 ? Math.exp(-Math.pow((z + 0.10 * Math.sin(x * 2.4)) / 0.13, 2)) : 0; bp.setXYZ(i, x, (y > 0 ? 0.50 : 0.62) * y - 0.20 * fold, z * 0.74); bc.fill(1 - 0.72 * fold, i * 3, i * 3 + 3); }
    bean.setAttribute("color", new THREE.BufferAttribute(bc, 3)); bean.computeVertexNormals();
    const ring = new THREE.TorusGeometry(0.66, 0.34, 10, 20).rotateX(Math.PI / 2).deleteAttribute("uv"), op = ring.attributes.position, oc = new Float32Array(op.count * 3);
    for (let i = 0; i < op.count; i++) { const x = op.getX(i), y = op.getY(i), z = op.getZ(i), k = 1 + 0.045 * Math.sin(x * 13 + z * 5) * Math.sin(y * 11 + z * 12); op.setXYZ(i, x * k, y * k, z * k); oc.fill(0.80 + 0.34 * Math.abs(Math.sin(x * 21 + z * 17 + y * 9)), i * 3, i * 3 + 3); }
    ring.setAttribute("color", new THREE.BufferAttribute(oc, 3)); HOME.smooth(ring);
    const studs = [HOME.soft(THREE, 2, 0.62, 1, 0.05, 1).toNonIndexed()]; for (let c = 0; c < 4; c++) for (let r = 0; r < 2; r++) studs.push(new THREE.CylinderGeometry(0.155, 0.155, 0.13, 12).translate(-0.75 + c * 0.5, 0.37, -0.25 + r * 0.5).toNonIndexed());
    studs.forEach(function (g) { g.deleteAttribute("uv"); });
    const ball = HOME.crumpled(THREE, 2, random);
    const stalk = new THREE.CylinderGeometry(0.032, 0.04, 2, 5, 3).rotateX(Math.PI / 2).deleteAttribute("uv"), sp = stalk.attributes.position; for (let i = 0; i < sp.count; i++) sp.setY(i, sp.getY(i) + 0.08 * (1 - sp.getZ(i) * sp.getZ(i))); stalk.computeVertexNormals();
    const wax = [new THREE.CylinderGeometry(0.16, 0.16, 1.6, 14), new THREE.CylinderGeometry(0.05, 0.13, 0.26, 14).translate(0, 0.92, 0), new THREE.CylinderGeometry(0.172, 0.172, 1.16, 14, 1, true)].map(function (g, n) { g.deleteAttribute("uv"); const many = g.attributes.position.count; g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(many * 3).fill(n === 2 ? 1.5 : 0.9), 3)); return g.rotateX(Math.PI / 2); });
    // dust bunnies and hairs: painted strands on small sheets
    const strands = function (count, long, draw) { return HOME.paint(THREE, 256, 256, function (g) { g.clearRect(0, 0, 256, 256); for (let n = 0; n < count; n++) draw(g, n / count, long); }); };
    const curl = function (g, x, y, a, bend, steps, step) { g.beginPath(); g.moveTo(x, y); for (let i = 0; i < steps; i++) { a += bend + (random() - 0.5) * 0.35; x += Math.cos(a) * step; y += Math.sin(a) * step; g.lineTo(x, y); } g.stroke(); };
    const fluffs = [0, 1].map(function () { return strands(520, 1, function (g) { const a = random() * TAU, r = Math.pow(random(), 0.75) * 78, l = 26 + random() * 40; g.strokeStyle = "hsla(" + (25 + random() * 20) + ",8%," + l + "%," + (0.45 + random() * 0.4) + ")"; g.lineWidth = 0.8 + random() * 1.5; curl(g, 128 + Math.cos(a) * r, 128 + Math.sin(a) * r, random() * TAU, (random() - 0.5) * 0.5, 14, 3.2); }); });
    const hairs = [0, 1].map(function (kind) { return strands(kind ? 5 : 11, 1, function (g) { g.strokeStyle = kind ? "rgba(38,22,14,.95)" : random() < 0.5 ? "rgba(205,190,165,.95)" : "rgba(120,92,66,.9)"; g.lineWidth = kind ? 1.6 : 2.0; curl(g, 50 + random() * 150, 50 + random() * 150, random() * TAU, (random() - 0.5) * (kind ? 0.16 : 0.3), kind ? 34 : 12, 5); }); });
    const sheets = [0, 1, 2].map(function (n) { const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2 + (n ? 0.9 : 0.12)); g.rotateY(n * 2.1); return g; }), flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const soft = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), dry = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), oily = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.48, side: THREE.DoubleSide }), candy = new THREE.MeshPhysicalMaterial({ roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 });
    const wool = function (map, test) { return new THREE.MeshStandardMaterial({ map: map, transparent: true, alphaTest: test, depthWrite: false, side: THREE.DoubleSide, roughness: 1 }); };
    const plain = function (g) { g.deleteAttribute("uv"); if (!g.attributes.color) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); return g; }, join = function (list) { return P3.geometry.mergeGeometries(list.map(function (g) { return plain(g.index ? g.toNonIndexed() : g); })); }, shaded = function (g, k) { plain(g); const c = g.attributes.color; const p = g.attributes.position; for (let i = 0; i < c.count; i++) { const l = typeof k === "function" ? k(p.getX(i), p.getY(i), p.getZ(i)) : k; c.setXYZ(i, l, l, l); } return g; };
    const matt = function (rough, more) { return new THREE.MeshPhysicalMaterial(Object.assign({ vertexColors: true, roughness: rough }, more || {})); };
    /** What came later, made only where it is asked for. */
    const later = {
      stone: function () { return [0, 1].map(function (n) { return [plain(HOME.pebble(THREE, n)), matt(0.80, { envMapIntensity: 0.6 })]; }); },
      grit: function () { return [[plain(lump(0, 1, 0.4, function () { return [1, 1, 1]; })), matt(0.9)]]; },
      shard: function () { return [0, 1].map(function (n) { const g = new THREE.SphereGeometry(2.0, 7, 5, 0, 1.0 + n * 0.25, Math.PI / 2 - 0.42, 0.8 + n * 0.12), p = g.attributes.position; g.computeBoundingBox(); const m = g.boundingBox.getCenter(new THREE.Vector3()), at = m.clone().normalize(); g.translate(-m.x, -m.y, -m.z); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(at, new THREE.Vector3(0, 1, 0))); for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (1 + 0.16 * Math.sin(p.getZ(i) * 9)), p.getY(i), p.getZ(i) * (1 + 0.16 * Math.sin(p.getX(i) * 8))); const back = g.clone().scale(0.985, 1, 0.985).translate(0, -0.13, 0); g.computeVertexNormals(); return [join([g, shaded(back, 0.72)]), matt(0.7, { side: THREE.DoubleSide })]; }); },
      twig: function () { return [0, 1].map(function (n) { const bit = function (from, to, a, b) { const g = new THREE.CylinderGeometry(b, a, 1, 6, 2), l = new THREE.Vector3().subVectors(to, from); g.scale(1, l.length(), 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), l.clone().normalize())); g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2); return g; }, v3 = function (x, y, z) { return new THREE.Vector3(x, y, z); }; return [join([bit(v3(0, 0, -1), v3(0.10, 0.06, 0), 0.085, 0.07), bit(v3(0.10, 0.06, 0), v3(0.02, 0, 1), 0.07, 0.03), bit(v3(0.08, 0.05, -0.1), v3(0.52, 0.10, 0.52), 0.05, 0.02)].concat(n ? [bit(v3(0.04, 0.03, 0.35), v3(-0.36, 0.08, 0.80), 0.04, 0.015)] : [])), matt(0.9)]; }); },
      nut: function () { return [[join([shaded(new THREE.SphereGeometry(0.72, 16, 12).scale(1, 1, 1.25), 1), shaded(new THREE.SphereGeometry(0.80, 16, 8, 0, TAU, 0, 1.35).rotateX(-Math.PI / 2).translate(0, 0, -0.22), 0.52), shaded(new THREE.CylinderGeometry(0.07, 0.09, 0.4, 7).rotateX(Math.PI / 2).translate(0, 0, -1.15), 0.42)]), matt(0.42, { clearcoat: 0.35 })]]; },
      screw: function () { const thread = [new THREE.CylinderGeometry(0.42, 0.42, 0.24, 6).rotateX(Math.PI / 2).translate(0, 0, -0.86), new THREE.CylinderGeometry(0.17, 0.15, 1.7, 12).rotateX(Math.PI / 2)]; for (let n = 0; n < 9; n++) thread.push(new THREE.TorusGeometry(0.17, 0.035, 5, 14).translate(0, 0, -0.35 + n * 0.135)); const hole = new THREE.Shape(); for (let i = 0; i < 6; i++) hole[i ? "lineTo" : "moveTo"](Math.cos(i / 6 * TAU) * 0.62, Math.sin(i / 6 * TAU) * 0.62); hole.closePath(); const ring_ = new THREE.Path(); ring_.absarc(0, 0, 0.30, 0, TAU, true); hole.holes.push(ring_); const steel = matt(0.32, { metalness: 0.9 }); return [[join(thread), steel], [plain(new THREE.ExtrudeGeometry(hole, { depth: 0.26, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 14 }).translate(0, 0, -0.13).rotateX(Math.PI / 2)), steel]]; },
      coin: function () { const s = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.24 : 0.56, a = i / 10 * TAU; s.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)); } return [[join([new THREE.CylinderGeometry(1, 1, 0.13, 30), new THREE.TorusGeometry(0.90, 0.075, 8, 34).rotateX(Math.PI / 2).translate(0, 0.05, 0), new THREE.ExtrudeGeometry(new THREE.Shape(s), { depth: 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 0.05, 0)]), matt(0.26, { metalness: 0.95 })]]; },
      star: function () { const s = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.46 : 0.94, a = i / 10 * TAU; s.push(new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r)); } return [[plain(new THREE.ExtrudeGeometry(new THREE.Shape(s), { depth: 0.10, bevelEnabled: true, bevelSize: 0.10, bevelThickness: 0.12, bevelSegments: 3 }).translate(0, 0, -0.05).rotateX(-Math.PI / 2)), matt(0.34, { clearcoat: 0.6, metalness: 0.25, emissive: 0xffc24a, emissiveIntensity: 0.10 })]]; },
      gum: function () { const s = function (r, x, y, z, a, b, c_) { return new THREE.SphereGeometry(r, 14, 10).scale(a || 1, b || 1, c_ || 1).translate(x, y, z); }, bear = join([s(0.46, 0, 0, -0.05, 1, 0.85, 1.2), s(0.36, 0, 0.10, 0.66), s(0.13, -0.25, 0.28, 0.80), s(0.13, 0.25, 0.28, 0.80), s(0.17, -0.40, 0.05, 0.25, 1.3, 1, 0.9), s(0.17, 0.40, 0.05, 0.25, 1.3, 1, 0.9), s(0.20, -0.32, 0.05, -0.52, 1, 1, 1.3), s(0.20, 0.32, 0.05, -0.52, 1, 1, 1.3)]), drop = plain(new THREE.LatheGeometry(HOME.rounded(THREE, [[0, -0.6], [0.80, -0.55, 0.15], [0.40, 0.82, 0.25], [0, 0.95]], 5), 24)), jelly = matt(0.16, { clearcoat: 1, clearcoatRoughness: 0.1, transmission: 0, sheen: 0 }); return [[bear, jelly], [drop, jelly]]; },
      wrap: function () { const fan = function (side) { const g = new THREE.ConeGeometry(0.52, 0.62, 14, 1, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)); if (p.getY(i) < 0) { const k = 1 + 0.20 * (i % 2 ? 1 : -1); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k * 0.6); } else p.setY(i, 0.30 + 0.01 * a); } g.rotateZ(side * Math.PI / 2); g.translate(side * 0.92, 0, 0); g.computeVertexNormals(); return shaded(g, 0.88); }; return [[join([new THREE.SphereGeometry(0.62, 18, 12).scale(1, 0.72, 0.8), fan(1), fan(-1)]), matt(0.24, { clearcoat: 0.9, metalness: 0.15, side: THREE.DoubleSide })]]; },
      mallow: function () { return [[plain(new THREE.LatheGeometry(HOME.rounded(THREE, [[0, -0.62], [0.66, -0.62, 0.26], [0.66, 0.62, 0.26], [0, 0.62]], 5), 22)), matt(0.88)]]; },
      ribbon: function () { return [0, 1].map(function (n) { const at = [], idx = [], turns = n ? 2.4 : 1.6; for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * turns * TAU, r = 0.34; [-0.16, 0.16].forEach(function (w) { at.push((t - 0.5) * 2 + w, Math.sin(a) * r + 0.1, Math.cos(a) * r); }); if (i < 40) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setIndex(idx); g.computeVertexNormals(); return [plain(g), matt(0.30, { clearcoat: 0.6, side: THREE.DoubleSide })]; }); },
      slip: function () { const g = new THREE.PlaneGeometry(1.0, 1.9, 4, 8).rotateX(-Math.PI / 2), p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, 0.20 * z * z + 0.06 * Math.sin(z * 5 + p.getX(i) * 3)); const band = Math.abs(z + 0.45) < 0.13 || Math.abs(z - 0.45) < 0.13 ? 0.55 : 1; c.fill(band, i * 3, i * 3 + 3); } g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.computeVertexNormals(); return [[plain(g), matt(0.85, { side: THREE.DoubleSide })]]; },
      flask: function () { return [[join([shaded(new THREE.LatheGeometry(HOME.rounded(THREE, [[0, -1], [0.30, -1, 0.08], [0.31, -0.2, 0.05], [0.29, -0.1, 0.03], [0.31, 0, 0.05], [0.31, 0.45, 0.14], [0.11, 0.78, 0.06], [0.11, 0.92]], 4), 20).rotateX(Math.PI / 2), 1), shaded(new THREE.CylinderGeometry(0.135, 0.135, 0.16, 16).rotateX(Math.PI / 2).translate(0, 0, 0.98), 1.6), shaded(new THREE.CylinderGeometry(0.318, 0.318, 0.42, 20, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.18), 0.55)]), matt(0.12, { clearcoat: 1 })]]; },
      gem: function () { return [[plain(new THREE.CylinderGeometry(0.42, 0.52, 1.5, 6).toNonIndexed()), 0], [plain(new THREE.OctahedronGeometry(0.95).scale(0.8, 1.1, 0.8)), 0]].map(function (one, n) { const g = n ? one[0] : join([new THREE.CylinderGeometry(0.46, 0.52, 1.1, 6), new THREE.ConeGeometry(0.46, 0.55, 6).translate(0, 0.82, 0)]); g.rotateZ(1.2); g.computeVertexNormals(); return [g, matt(0.06, { clearcoat: 1, metalness: 0.1, emissive: 0x3a5a9a, emissiveIntensity: 0.16, flatShading: true })]; }); },
      marble: function () { return [[plain(new THREE.SphereGeometry(1, 22, 16)), matt(0.05, { clearcoat: 1 })]]; },
      puff: function () { return [[join([[0, 0, 0, 0.72], [0.55, -0.10, 0.10, 0.50], [-0.52, -0.08, -0.12, 0.52], [0.10, 0.30, -0.35, 0.46], [-0.10, 0.02, 0.52, 0.46]].map(function (b) { return new THREE.IcosahedronGeometry(b[3], 2).translate(b[0], b[1], b[2]); })), matt(1)]].map(function (one) { return [HOME.smooth(one[0]), one[1]]; }); },
      flake: function () { const parts = []; for (let n = 0; n < 6; n++) { const a = n / 6 * TAU; [[0, 0.5, 1, 0.07, 0], [0.18, 0.62, 0.34, 0.05, 0.9], [-0.18, 0.62, 0.34, 0.05, -0.9]].forEach(function (b) { parts.push(new THREE.BoxGeometry(b[3], 0.06, b[2]).rotateY(b[4]).translate(b[0], 0, b[1]).rotateY(a)); }); } return [[join(parts), matt(0.20, { clearcoat: 0.8, emissive: 0x9ec8ff, emissiveIntensity: 0.10 })]]; },
    };
    const first = { corn: [corn(), corn(), corn()].map(function (g) { return [g, soft]; }), crumb: [[crumb, dry]], chip: [[rings, oily]], sweet: [[sweet, candy]], feather: [[vane, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })]], confetti: [[chad, new THREE.MeshPhysicalMaterial({ roughness: 0.35, metalness: 0.1, clearcoat: 0.6, side: THREE.DoubleSide })]], skin: [[husk, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.3, side: THREE.DoubleSide })]], bean: [[bean, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.4 })]], loop: [[ring, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })]],
      brick: [[P3.geometry.mergeGeometries(studs), new THREE.MeshPhysicalMaterial({ roughness: 0.24, clearcoat: 0.7, clearcoatRoughness: 0.12 })]], paper: [[ball, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })]], straw: [[stalk, new THREE.MeshStandardMaterial({ roughness: 0.6 })]], crayon: [[P3.geometry.mergeGeometries(wax), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })]], fluff: fluffs.map(function (map) { return [P3.geometry.mergeGeometries(sheets), wool(map, 0.08)]; }), hair: hairs.map(function (map) { return [flat, wool(map, 0.04)]; }) };
    const more = { join: join, plain: plain, shaded: shaded, matt: matt }; const all = {}; wanted.forEach(function (kind) { all[kind] = HOME.BITS && HOME.BITS[kind] ? HOME.BITS[kind].make(THREE, more, random) : later[kind] ? later[kind]() : first[kind]; }); return all;
  }

  /** The kinds of home_bits.js come to those of this file. */
  const learn = function () { const more = HOME.BITS || {}; Object.keys(more).forEach(function (kind) { const k = more[kind]; if (KINDS[kind]) return; KINDS[kind] = Object.assign({ looks: 1 }, k); if (k.flat) FLAT[kind] = 1; if (k.pure) PURE[kind] = 1; if (k.tones) TONES[kind] = k.tones; }); };

  /** Paper that somebody has crumpled into a ball: big facets that meet in sharp ridges and deep folds, and within every one of them smaller creases, twice over. */
  HOME.crumpled = function (THREE, times, random) {
    const at = [], sides = [], raw = new THREE.IcosahedronGeometry(1, 1).attributes.position, known = {}, spot = new THREE.Vector3(), one = function (v) { const key = v.toArray().map(function (n) { return Math.round(n * 1000); }).join(); if (known[key] === undefined) { known[key] = at.length; at.push(v.clone()); } return known[key]; };
    for (let i = 0; i < raw.count; i += 3) sides.push([0, 1, 2].map(function (k) { return one(spot.fromBufferAttribute(raw, i + k)); }));
    at.forEach(function (v, i) { v.set(v.x + (random() - 0.5) * 0.42, v.y + (random() - 0.5) * 0.42, v.z + (random() - 0.5) * 0.42).normalize().multiplyScalar(i % 3 ? 0.84 + 0.16 * random() : 0.58 + 0.16 * random()); });      // every third corner is pushed in
    let list = sides;
    for (let n = 0, much = 0.085; n < times; n++, much *= 0.42) {
      const middle = {}, half = function (a, b) { const key = Math.min(a, b) + "/" + Math.max(a, b); if (middle[key] === undefined) { const long = at[a].distanceTo(at[b]), v = at[a].clone().lerp(at[b], 0.36 + 0.28 * random()); v.multiplyScalar(1 + (random() - 0.5) * 2 * much * Math.min(1, long * 1.6)); middle[key] = at.length; at.push(v); } return middle[key]; };
      list = list.flatMap(function (f) { const a = half(f[0], f[1]), b = half(f[1], f[2]), c = half(f[2], f[0]); return [[f[0], a, c], [a, f[1], b], [c, b, f[2]], [a, b, c]]; });
    }
    const p = new Float32Array(list.length * 9), c = new Float32Array(list.length * 9), g = new THREE.BufferGeometry();
    list.forEach(function (f, i) { f.forEach(function (k, n) { const v = at[k], t = 0.62 + 0.38 * Math.min(1, Math.max(0, (v.length() - 0.60) / 0.30)); v.toArray(p, i * 9 + n * 3); c.set([t, t, t * 0.985], i * 9 + n * 3); }); });
    g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.computeVertexNormals(); return g;      // no corner is shared, so every crease stays sharp
  };
  HOME.litter = function (THREE, o) {
    learn();
    const P3 = window.P3, random = o.random || Math.random, floor = o.floor, group = new THREE.Group(), FIRST = ["corn", "crumb", "chip", "sweet", "fluff", "hair", "feather", "confetti", "skin", "bean", "loop", "brick", "paper", "straw", "crayon"], looks = shapes(THREE, random, Array.from(new Set((o.kinds || FIRST).concat(o.more || [])))), stacks = new Map(), moving = [], sets = {}, ground = o.ground || function () { return 0; };
    const tones = Object.assign({}, TONES, o.tones || {}), HEAVY = o.water ? 5 : 22 * (o.float || 1), SINK = o.water ? 1.5 : 1e9, c = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    Object.keys(looks).forEach(function (kind) { sets[kind] = looks[kind].map(function (look) { const mesh = new THREE.InstancedMesh(look[0], look[1], KINDS[kind].most); mesh.count = 0; mesh.userData.free = []; mesh.frustumCulled = false; mesh.castShadow = kind !== "hair" && kind !== "crumb" && kind !== "confetti"; mesh.receiveShadow = true; if (kind === "hair" || kind === "fluff") mesh.renderOrder = 4; group.add(mesh); return mesh; }); });
    { const map = { value: o.shade ? o.shade.texture : null }, span = { value: new THREE.Vector2(floor.cols * floor.cell, floor.rows * floor.cell) };
      new Set([].concat.apply([], Object.keys(looks).map(function (kind) { return looks[kind].map(function (look) { return look[1]; }); }))).forEach(function (material) {
        const also = material.userData.also; if (!o.shade && !also) return;
        material.customProgramCacheKey = function () { return "litter" + (o.shade ? 1 : 0) + (material.userData.name || ""); };
        material.onBeforeCompile = function (shader) {
          if (o.shade) {
            shader.uniforms.shadeMap = map; shader.uniforms.shadeSpan = span;
            shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform sampler2D shadeMap; uniform vec2 shadeSpan; varying float vDim;").replace("#include <project_vertex>", "#include <project_vertex>\n\tvec3 lieAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; vDim = mix(texture2D(shadeMap, vec2(lieAt.x, -lieAt.z) / shadeSpan + 0.5).r, 1.0, clamp(lieAt.y * 0.35 - 0.1, 0.0, 0.6));");
            shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vDim;").replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vDim; reflectedLight.indirectSpecular *= vDim; reflectedLight.directDiffuse *= mix(1.0, vDim, 0.55); reflectedLight.directSpecular *= vDim;");
          }
          if (also) also(shader);
        };
      });
    }
    const key = function (x, z) { return Math.floor(x / CELL) * 4096 + Math.floor(z / CELL); };
    const beds = Object.keys(looks).some(function (kind) { return KINDS[kind].bed; }), STEEP = 1.15, uneasy = new Set(), t_ = new THREE.Quaternion();      // uneasy: squares out of which something of a layer was taken, so that what lies round them may slide
    const bed = function (one) { const k = KINDS[one.kind]; return k.bed ? k.bed * one.size / k.size : 0; };
    const thick = function (cx, cz) { const stack = stacks.get(cx * 4096 + cz); return stack ? stack.bed : 0; };
    const bedAt = function (x, z) { if (!beds) return 0; const fx = x / CELL - 0.5, fz = z / CELL - 0.5, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j; return (thick(i, j) * (1 - a) + thick(i + 1, j) * a) * (1 - b) + (thick(i, j + 1) * (1 - a) + thick(i + 1, j + 1) * a) * b; };      // how high the layers lie at a place
    const squeeze = function (one) { const g = m.elements, wide = 1 / Math.sqrt(one.long); for (let i = 0; i < 9; i += 4) { const x = g[i], z = g[i + 2], w = (one.long - wide) * (x * one.ux + z * one.uz); g[i] = x * wide + w * one.ux; g[i + 1] *= one.flat; g[i + 2] = z * wide + w * one.uz; } };
    const draw = function (one) { q.setFromEuler(e.set(one.a, one.b, one.c)); if (one.tx || one.tz || one.flap) { const f = one.flap ? 0.34 * Math.sin(one.flap * 23 + one.b) * Math.min(1, one.flap * 3) : 0; q.premultiply(t_.set((one.tz + f * Math.cos(one.b * 3)) / 2, 0, -(one.tx + f * Math.sin(one.b * 3)) / 2, 1).normalize()); } m.compose(v.set(one.x, one.y, one.z), q, s.setScalar(one.gone ? 0 : one.size * one.shrink * (one.fading ? Math.exp(4 * one.fading - 4) : 1))); if (one.sucked && one.long) squeeze(one); one.mesh.setMatrixAt(one.index, m); one.mesh.instanceMatrix.needsUpdate = true; };
    const lies = function (one) { let y = ground(one.x, one.z) + (one.kind === "hair" ? 0.02 : one.size * (KINDS[one.kind].lie || LIE[one.kind] || 0.62)); return y + one.level * KINDS[one.kind].step + (beds ? one.cell === null ? bedAt(one.x, one.z) : one.base : 0); };
    const leave = function (one) {                                // it is taken out of its heap: what lay on it falls
      const stack = stacks.get(one.cell); if (!stack) return;
      const n = stack.indexOf(one); if (n < 0) return;
      const t = bed(one); stack.splice(n, 1); stack.bed -= t; if (!stack.length) stack.bed = 0;
      for (let k = n; k < stack.length; k++) { const other = stack[k]; if (!t) { if (KINDS[other.kind].bed) continue; other.level = Math.max(0, other.level - 1); } else other.base = Math.max(0, other.base - t); wake(other, true); }
      if (t) uneasy.add(one.cell); one.cell = null;
    };
    const wake = function (one, falls) { if (!one.awake) { one.awake = true; one.fading = 0; moving.push(one); } if (!falls && one.cell !== null) leave(one); };
    const rest = function (one) {
      const k = KINDS[one.kind]; if (beds) { one.base = bedAt(one.x, one.z); if (k.bed) { const h = 0.2, steep = [bedAt(one.x + h, one.z) - bedAt(one.x - h, one.z), bedAt(one.x, one.z + h) - bedAt(one.x, one.z - h)], loose = one.base > 0.02 ? 0.42 : 0.16; one.gx = Math.max(-0.9, Math.min(0.9, -steep[0] / h / 2)) + (random() - 0.5) * loose; one.gz = Math.max(-0.9, Math.min(0.9, -steep[1] / h / 2)) + (random() - 0.5) * loose; } }
      one.cell = key(one.x, one.z); let stack = stacks.get(one.cell); if (!stack) { stacks.set(one.cell, stack = []); stack.bed = 0; } if (stack.indexOf(one) < 0) { stack.bed += bed(one); one.level = k.bed || one.kind === "hair" || one.kind === "crumb" ? 0 : Math.floor(stack.filter(function (other) { return other.kind === one.kind; }).length / 3); stack.push(one); } };
    /** What lay on something that is gone sinks, and where a heap was cut into, its wall slides down into the gap. */
    const slump = function (dt) {
      uneasy.forEach(function (at) {
        const cx = Math.round(at / 4096), cz = at - cx * 4096, low = thick(cx, cz); let steep = false;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const stack = stacks.get((cx + i) * 4096 + cz + j); if (!stack || !stack.length) continue;
          stack.forEach(function (one) { if (one.awake) return; const most = bedAt(one.x, one.z); if (one.base > most + 0.015) { one.base = most; wake(one, true); } });
          if (!i && !j || stack.bed - low < STEEP * CELL * Math.hypot(i, j)) continue;
          steep = true; if (random() > dt * 9) continue;
          const one = stack[stack.length - 1]; if (one.awake || !KINDS[one.kind].bed) continue;
          wake(one); const v = 0.9 + random() * 0.8; one.vx = -i * v; one.vz = -j * v; one.vy = 0.25 + random() * 0.4;
        }
        if (!steep) uneasy.delete(at);
      });
    };
    const within = function (x, z, inner, r, each) {              // every piece that lies or moves within a ring
      const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), r0 = Math.floor((z - r) / CELL), r1 = Math.floor((z + r) / CELL), found = [];
      const look = function (one) { const far = Math.hypot(one.x - x, one.z - z); if (far <= r && far >= inner) found.push(one); };
      if ((c1 - c0) * (r1 - r0) > stacks.size) stacks.forEach(function (stack) { stack.forEach(look); }); else for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) { const stack = stacks.get(cx * 4096 + cz); if (stack) stack.forEach(look); }
      moving.forEach(function (one) { if (one.cell === null) look(one); });
      found.forEach(each); return found.length;
    };
    let puffs = 0, faint = [];                                    // faint: what shrinks away because of fade(). A place may do the same with pieces of its own: whoever has marked one first (piece.fading) sees it through
    const litter = { group: group, left: 0, count: 0, spin: 0, much: 0, wind: 0, KINDS: KINDS, moving: moving, high: bedAt,
      add: function (kind, x, z, options) {
        if (!sets[kind]) return null;
        const k = KINDS[kind], look = Math.floor(random() * k.looks), mesh = sets[kind][look], w = options || {}, again = mesh.userData.free;
        if (!again.length && mesh.count >= k.most) return null;
        const one = { kind: kind, mesh: mesh, index: again.length ? again.pop() : mesh.count++, who: w.who || null, flight: null, to: null, by: null, x: x, y: 0, z: z, vx: w.vx || 0, vy: w.vy || 0, vz: w.vz || 0, a: kind === "hair" || kind === "chip" ? (random() - 0.5) * (kind === "chip" ? 0.5 : 0) : random() * TAU, b: random() * TAU, c: kind === "hair" || kind === "chip" || kind === "sweet" ? (random() - 0.5) * (kind === "hair" ? 0 : 0.4) : random() * TAU, sa: 0, sb: 0, sc: 0, size: k.size * (0.78 + random() * 0.44), shrink: 1, fading: 0, level: 0, base: 0, tx: 0, tz: 0, gx: 0, gz: 0, flap: 0, ride: 0, cell: null, awake: false, sucked: 0, gone: false, load: 1 };
        if (FLAT[kind]) { one.a = one.c = 0; one.b = random() * TAU; if (k.bed && random() < 0.4) one.a = Math.PI; if (kind === "skin") one.c = random() < 0.5 ? Math.PI : 0; if (kind === "loop" || kind === "brick") { one.a = (random() - 0.5) * 0.24; one.c = (random() - 0.5) * 0.24; } }
        litter.left += 1; litter.count += 1; litter.much += k.much;
        if (kind === "feather" || kind === "confetti") { one.a = (random() - 0.5) * 0.3; one.c = (random() - 0.5) * 0.3; }
        if (tones[kind]) { const t = tones[kind][Math.floor(random() * tones[kind].length)], k_ = PURE[kind] ? 1 : 0.8 + random() * 0.4; one.tone = t; mesh.setColorAt(one.index, c.setRGB(t[0] * k_, t[1] * k_, t[2] * k_)); mesh.instanceColor.needsUpdate = true; }
        else if (kind === "crumb" || kind === "corn") { const t = 0.82 + random() * 0.32; mesh.setColorAt(one.index, c.setRGB(t, t * (0.95 + random() * 0.05), t * (0.88 + random() * 0.12))); mesh.instanceColor.needsUpdate = true; }
        if (w.vy !== undefined || w.y !== undefined) { one.y = w.y === undefined ? 0.2 : w.y; one.sa = (random() - 0.5) * 16; one.sc = (random() - 0.5) * 16; one.thrown = true; wake(one); } else { rest(one); one.tx = one.gx; one.tz = one.gz; one.y = lies(one); }
        draw(one); return one;
      },
      heap: function (kind, x, z, count, radius) { for (let n = 0; n < count; n++) { const a = random() * TAU, d = Math.pow(random(), 0.85) * radius, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (P3.gap(o.world, px, pz) > 0.12) litter.add(kind, px, pz); } },
      step: function (dt, rider, on, foot) {                      // foot: how high the robot stands, where that is not the ground there: below a board, or in a hole
        const spin = litter.spin, high = function (one, k) { return 2 * one.size * (k.lie || LIE[one.kind] || 0.62); }, near = function (one, k) { return high(one, k) > 0.13 && !k.bed ? R + 0.05 + 0.5 * one.size : R + 0.05; }, bristles = function (dx, dz) { return Math.hypot(Math.abs(dx * cos - dz * sin) - 0.62, dx * sin + dz * cos - 0.66) < 0.44; };
        const ROOF = 0.74, under = foot === undefined ? ground(rider.x, rider.z) : foot, sin = Math.sin(rider.heading), cos = Math.cos(rider.heading), pull = on === undefined ? 1 : on, more = Math.max(0, pull - 1), out_ = 1.55 + more, c0 = Math.floor((rider.x - 1.9 - more) / CELL), c1 = Math.floor((rider.x + 1.9 + more) / CELL), r0 = Math.floor((rider.z - 1.9 - more) / CELL), r1 = Math.floor((rider.z + 1.9 + more) / CELL);
        for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) {
          const stack = stacks.get(cx * 4096 + cz); if (!stack || !stack.length) continue;
          for (let n = stack.length - 1; n >= 0; n--) {
            const one = stack[n], dx = one.x - rider.x, dz = one.z - rider.z, far = Math.hypot(dx, dz), ahead = (dx * sin + dz * cos) / (far || 1), k = KINDS[one.kind]; if (foot !== undefined && one.y > under + ROOF + 0.25) continue;      // it lies on the board, the robot is below it
            if (far < near(one, k) && (far < R + 0.05 || ahead > 0 && pull > 0.3 && one.y < under + 0.3) || spin && pull > 0.3 && !k.bed && one.y < under + 0.3 && bristles(dx, dz)) { if (k.bed && one.y > under + ROOF) { if (!one.awake && far < R - 0.1) wake(one); continue; } wake(one); touch(one, dx, dz, far, ahead, pull); }      // what lies higher than the robot comes down on its lid
            else if (draws(k, far, ahead, pull, more) > 0.10 + 0.12 * (one.b % 1)) wake(one);      // the air has got hold of it: from now on it is drawn in, the light things first
            else if (k.bed && far < out_ + 1.1 && ahead > 0.35 && pull > 0.3 && one.flap <= 0 && random() < dt * 6) { wake(one, true); one.flap = 0.3 + random() * 0.4; }      // further off it only trembles
          }
        }
        if (beds) {
          slump(dt);
          for (puffs += dt * 46 * litter.wind; puffs > 1; puffs--) { const stack = stacks.get(key(rider.x + (random() - 0.5) * 22, rider.z + (random() - 0.5) * 22)), one = stack && stack[stack.length - 1]; if (one && !one.awake && KINDS[one.kind].bed) { wake(one, true); one.flap = 0.4 + random() * 0.7; } }
        }
        for (let n = moving.length - 1; n >= 0; n--) {
          const one = moving[n], k = KINDS[one.kind];
          if (one.flap > 0) one.flap = Math.max(0, one.flap - dt);
          if (k.bed) { const ease = 1 - Math.exp(-dt * 9), at = one.cell !== null; one.tx += ((at ? one.gx : 0) - one.tx) * ease; one.tz += ((at ? one.gz : 0) - one.tz) * ease; }
          if (one.flight) {                                       // round and round the place that calls it, nearer and nearer
            const f = one.flight; f.t += dt / f.life; const t = Math.min(1, Math.max(0, f.t)), go = t * t * (3 - 2 * t), a = f.a + go * f.swirl, far = f.far * (1 - go);
            one.x = f.to.x + Math.cos(a) * far; one.z = f.to.z + Math.sin(a) * far; one.y = f.y * (1 - go) + Math.sin(Math.min(1, go * 1.15) * Math.PI) * f.high + 0.35 * go; one.a += dt * 9; one.b += dt * 7; one.shrink = Math.max(0.05, Math.min(1, (1 - t) * 7));
            if (t >= 1) { gone(one, n); continue; }
            draw(one); continue;
          }
          if (one.sucked) {
            one.sucked += dt; if (!one.to && one.arc) {      // the side brush has it: round with the bristles, to the middle
              const lx = one.lx, lz = one.lz, side = lx < 0 ? -1 : 1, bx = lx * side - 0.62, bz = lz - 0.66; one.arc = Math.min(1, one.arc + dt * 20); const a = Math.atan2(bx, bz) - spin * one.arc * dt, r = Math.hypot(bx, bz) + (0.34 - Math.hypot(bx, bz)) * (1 - Math.exp(-dt * 14)), nx = (0.62 + Math.sin(a) * r) * side, nz = 0.66 + Math.cos(a) * r, wx = rider.x + nx * cos + nz * sin, wz = rider.z - nx * sin + nz * cos;
              if (a < -0.4 || a > 2.9 || one.sucked > 0.45 || P3.gap(o.world, wx, wz) < one.size * 0.5 || o.holds && o.holds(one.x, one.z, wx, wz)) { one.arc = 0; one.sucked = 0.0001; }
              else { one.lx = nx; one.lz = nz; one.vx = (wx - one.x) / dt; one.vz = (wz - one.z) / dt; one.x = wx; one.z = wz; const y = ground(wx, wz) + one.size * (k.lie || LIE[one.kind] || 0.62); one.y += (y - one.y) * (1 - Math.exp(-dt * 20)); if (!FLAT[one.kind] && one.kind !== "hair") one.b -= side * spin * dt; draw(one); continue; }
            }
            if (!one.to) {                      // under the bumper and in: it does not run along before the robot, it is drawn below it, faster and faster, and stays as large as it is until the hull hides it
              const mx = rider.x + sin * MOUTH - one.x, mz = rider.z + cos * MOUTH - one.z, way = Math.hypot(mx, mz) || 1, calm = Math.exp(-dt * 7), deep = R - Math.hypot(one.x - rider.x, one.z - rider.z); one.vx = one.vx * calm + mx / way * 85 * dt; one.vz = one.vz * calm + mz / way * 85 * dt; one.x += one.vx * dt; one.z += one.vz * dt;
              one.y += (ground(one.x, one.z) + Math.min(0.12, one.size * 0.6) - one.y) * (1 - Math.exp(-dt * 20)); if (one.kind !== "hair") { one.a += one.vz * 4 * dt; one.c -= one.vx * 4 * dt; } one.shrink = Math.max(0.05, Math.min(one.shrink, 1 - (deep - 0.10) * 2.2)); const t_ = Math.max(0, Math.min(1, (0.14 + 0.6 * one.size + deep) / 0.10)), low = Math.min(1, 0.115 / high(one, k)); one.flat = 1 - t_ * (1 - low); one.long = 1 + (k.limp || LIMP[one.kind] || 0.15) * t_; one.ux = mx / way; one.uz = mz / way; if (t_ > 0) one.y = Math.min(one.y, ground(one.x, one.z) + 0.01 + high(one, k) * 0.5 * one.flat); if (way < 0.16 || deep > 0.5 || one.sucked > 0.4 && deep > 0.1 || one.sucked > 1.2) { gone(one, n); continue; } draw(one); continue;
            }
            const to = one.to, mx = to.x, mz = to.z, t = 1 - Math.exp(-dt * 11);
            one.x += (mx - one.x) * t + (to.vx || 0) * dt * 0.5; one.z += (mz - one.z) * t + (to.vz || 0) * dt * 0.5; one.y += (ground(one.x, one.z) + 0.14 - one.y) * t; one.b += dt * 14; one.shrink = Math.max(0.05, 1 - one.sucked * 3.2);
            if (one.sucked > 0.24) { gone(one, n); continue; }
            draw(one); continue;
          }
          const falls = one.cell !== null, dx = one.x - rider.x, dz = one.z - rider.z, far = Math.hypot(dx, dz), x0 = one.x, z0 = one.z; let drawn = 0;
          if (!falls && far < R - 0.04 && one.y > under + ROOF - 0.12 && one.kind !== "hair" && pull > 0) {      // it comes down on the robot's lid: it bounces, or lies there and rides along for a while, until it slides off
            const lid = under + ROOF + one.size * (k.lie || 0.5); one.vy -= HEAVY * dt; if (k.falls && one.vy < -k.falls) one.vy = -k.falls; one.y += one.vy * dt; one.a += one.sa * dt; one.c += one.sc * dt; if (one.y > lid) { one.x += one.vx * dt; one.z += one.vz * dt; draw(one); continue; }
            one.y = lid; one.ride += dt; if (one.vy < -1.4) { one.vy *= -0.34; one.vx += dx / far * 1.4 + (random() - 0.5); one.vz += dz / far * 1.4 + (random() - 0.5); } else one.vy = 0;
            const hold = k.falls && one.ride < 1.6 ? 1 - Math.exp(-dt * 9) : 0, off = k.falls ? one.ride < 1.6 ? 0.15 : 2.6 : 4.5; one.vx += (rider.vx - one.vx) * hold + dx / (far || 1) * off * dt; one.vz += (rider.vz - one.vz) * hold + dz / (far || 1) * off * dt; one.x += one.vx * dt; one.z += one.vz * dt; if (one.vy === 0) { one.sa *= 0.8; one.sc *= 0.8; const lay = 1 - Math.exp(-dt * 12); one.a += (Math.round(one.a / Math.PI) * Math.PI - one.a) * lay; one.c += (Math.round(one.c / Math.PI) * Math.PI - one.c) * lay; } draw(one); continue;
          }
          one.ride = 0;
          if (!falls && one.y < under + ROOF && one.kind !== "hair" && (far < R + 0.03 || pull > 0.3 && dx * sin + dz * cos > 0 && far < near(one, k) || pull > 0.3 && spin && one.y < under + 0.3 && bristles(dx, dz))) touch(one, dx, dz, far, (dx * sin + dz * cos) / (far || 1), pull);
          if (one.sucked) { n++; continue; }                      // caught just now: from here on it is drawn in, not flown one more step past the mouth
          one.vy -= HEAVY * dt; if (one.vy < -SINK) one.vy = -SINK; if (k.falls && one.vy < -k.falls) { one.vy = -k.falls; const s_ = one.y * 2.1 + one.b; one.vx += Math.cos(s_) * 3 * dt; one.vz += Math.sin(s_) * 3 * dt; } const bottom = lies(one);      // what is light sways down
          if (!falls) {
            if (!one.thrown || one.vy <= 0) { const force = draws(k, far, (dx * sin + dz * cos) / (far || 1), pull, more); if (force > 0.02 && one.y < under + ROOF) { const mx = rider.x + sin * MOUTH - one.x, mz = rider.z + cos * MOUTH - one.z, way = Math.hypot(mx, mz) || 1; drawn = force; one.vx += mx / way * force * 80 * dt; one.vz += mz / way * force * 80 * dt; if (one.y < under + 0.3) one.vy += force * k.light * 11 * dt; } }
            const air = Math.exp(-dt * (one.kind === "fluff" || k.falls || o.water ? 3 : 0.5)); one.vx *= air; one.vz *= air; one.x += one.vx * dt; one.z += one.vz * dt; one.a += one.sa * dt; one.c += one.sc * dt;
            const gap = P3.gap(o.world, one.x, one.z); if (gap < one.size * 0.6) { const h = 0.05, gx = P3.gap(o.world, one.x + h, one.z) - gap, gz = P3.gap(o.world, one.x, one.z + h) - gap, long = Math.hypot(gx, gz) || 1, nx = gx / long, nz = gz / long, into = one.vx * nx + one.vz * nz; one.x += nx * (one.size * 0.6 - gap); one.z += nz * (one.size * 0.6 - gap); if (into < 0) { one.vx -= nx * into * 1.4; one.vz -= nz * into * 1.4; } }
            if (o.holds && !one.sucked && o.holds(x0, z0, one.x, one.z)) { one.x = x0; one.z = z0; one.vx *= -0.3; one.vz *= -0.3; }
          }
          one.y += one.vy * dt;
          if (one.y <= bottom) {
            one.y = bottom; if (one.vy < -1.6 && !falls) { one.vy *= -0.32; one.sa *= 0.6; one.sc *= 0.6; } else one.vy = 0;
            const grip = Math.exp(-dt * k.drag * 1.6); one.vx *= grip; one.vz *= grip; one.sa = FLAT[one.kind] || k.falls ? 0 : one.vz * 3; one.sc = one.kind === "crayon" ? (one.vz * Math.sin(one.b) - one.vx * Math.cos(one.a) * Math.cos(one.b)) * 8 : FLAT[one.kind] || k.falls ? 0 : -one.vx * 3 * Math.sign(Math.cos(one.a) * Math.cos(one.b));
            if (FLAT[one.kind]) { const lay = 1 - Math.exp(-dt * 16); one.a += (Math.round(one.a / Math.PI) * Math.PI - one.a) * lay; if (one.kind !== "crayon" && one.kind !== "straw") one.c += (Math.round(one.c / Math.PI) * Math.PI - one.c) * lay; } if (k.falls && !falls && !FLAT[one.kind]) { one.a = Math.sin(one.b * 9) * 0.16; one.c = Math.cos(one.b * 7) * 0.16; }
            if (one.vy === 0 && drawn < 0.10 && (falls || Math.hypot(one.vx, one.vz) < 0.12)) {
              one.vx = one.vz = 0;
              if (k.bed) {                                        // it leans on what is under it, and only then it lies still
                if (!falls) { const was = one.y; rest(one); one.y = was; if (one.thrown && floor.at(one.x, one.z) < 0.05) floor.add(one.x, one.z, 0.22, 0.10, 0); one.thrown = false; }
                if (Math.abs(one.tx - one.gx) + Math.abs(one.tz - one.gz) > 0.02 || one.flap > 0) { draw(one); continue; }
              }
              one.awake = false; moving.splice(n, 1);
              if (!falls && !k.bed) { one.level = 0; rest(one); one.y = lies(one); if (one.level && one.y > bottom + 0.01) { one.awake = true; moving.push(one); } if (one.thrown && floor.at(one.x, one.z) < 0.05) floor.add(one.x, one.z, 0.22, 0.10, 0); one.thrown = false; }
            }
          }
          draw(one);
        }
        if (faint.length) {
          faint = faint.filter(function (one) { if (one.gone || !one.fading) return false; if (one.awake) { one.fading = 0; draw(one); return false; } one.fading = Math.max(0.001, one.fading - dt * 2); draw(one); return true; });
          const done = new Set(faint.filter(function (one) { return one.fading === 0.001; })); if (done.size) { litter.keep(function (one) { return !done.has(one); }); faint = faint.filter(function (one) { return !one.gone; }); }
        }
        function gone(one, n) { one.gone = true; one.awake = false; litter.left -= 1; litter.much -= KINDS[one.kind].much; draw(one); moving.splice(n, 1); one.mesh.userData.free.push(one.index); if (o.taken) o.taken(one, one.by); }
        function touch(one, dx, dz, far, ahead, strong) {
          if (one.sucked) return; const k = KINDS[one.kind];
          const flicked = ahead > 0.1 && ahead < 0.8 && KINDS[one.kind].light < 1.2 && random() < 0.02; if (ahead > 0.1 && strong > 0.3 && !flicked || far < 0.7) { one.sucked = 0.0001; one.shrink = 1; const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos; one.lx = lx; one.lz = lz; one.arc = spin && k.light && lz > 0.12 && Math.abs(lx) > 0.30 ? 0.35 : 0; return; }      // under the bumper and in
          const nx = dx / (far || 1), nz = dz / (far || 1), out = R + 0.06; if (o.holds && o.holds(one.x, one.z, rider.x + nx * out, rider.z + nz * out)) { one.vx = one.vz = 0; if (strong > 0.3) one.sucked = 0.0001; return; }      // jammed between the robot and something firm: in with it
          const into = Math.max(0, (rider.vx - one.vx) * nx + (rider.vz - one.vz) * nz); one.x = rider.x + nx * out; one.z = rider.z + nz * out;      // the flank slides past it: it gives way to the side and is hardly taken along
          one.vx = rider.vx * 0.18 + nx * (0.35 + into * 0.9); one.vz = rider.vz * 0.18 + nz * (0.35 + into * 0.9); one.thrown = true;
          if (flicked) { const side = dx * cos - dz * sin < 0 ? -1 : 1, kick = 1.3 + 1.5 * random(); one.vx = rider.vx * 0.2 + cos * side * kick + nx * 0.4; one.vz = rider.vz * 0.2 - sin * side * kick + nz * 0.4; one.vy = 0.9 + random() * 1.1; }      // now and then a side brush throws one, to the side it turns to
        }
      },
      draw: function (x, z, r, to, by) { return within(x, z, 0, r, function (one) { if (one.sucked || one.flight) return; wake(one); one.sucked = 0.0001; one.vx = one.vz = 0; one.to = to; one.by = by || null; }); },
      fly: function (x, z, r, to, options) {
        const w = options || {};
        return within(x, z, w.inner || 0, r, function (one) { if (one.sucked || one.flight) return; wake(one); const dx = one.x - to.x, dz = one.z - to.z, far = Math.hypot(dx, dz); one.by = w.by || null; one.flight = { t: -random() * 0.25, life: (w.life || 0.9) * (0.75 + 0.5 * random()) * (0.6 + Math.min(1, far / 8) * 0.6), to: to, a: Math.atan2(dz, dx), far: far, y: one.y, swirl: (w.swirl === undefined ? 2.4 : w.swirl) * (0.7 + 0.6 * random()), high: (w.high || 1.4) * (0.5 + random()) }; });
      },
      stir: function (x, z, r, vx, vz, high) {
        const v = Math.hypot(vx, vz); if (v < 0.5) return 0;
        return within(x, z, 0, r + 0.12, function (one) {
          const k = KINDS[one.kind]; if (one.sucked || one.flight || !k.light || one.y > high || random() > 0.4) return; const dx = one.x - x, dz = one.z - z, far = Math.hypot(dx, dz) || 1, push = Math.min(3.2, v) * (0.5 + 0.5 * random());
          if (dx * vx + dz * vz < -0.2 * far * v) return; wake(one); one.vx = vx * 0.55 + dx / far * push * 0.6; one.vz = vz * 0.55 + dz / far * push * 0.6; one.vy = Math.max(one.vy, (0.3 + 0.5 * random()) * push * Math.min(1.4, k.light)); one.sa += (random() - 0.5) * 10; one.sc += (random() - 0.5) * 10;
        });
      },
      fade: function (test) { stacks.forEach(function (stack) { stack.forEach(function (one) { if (!one.fading && test(one) && !one.awake) { one.fading = 1; faint.push(one); } }); }); },
      clear: function () { stacks.clear(); uneasy.clear(); moving.length = faint.length = 0; Object.keys(sets).forEach(function (kind) { sets[kind].forEach(function (mesh) { mesh.count = 0; mesh.userData.free.length = 0; }); }); litter.left = litter.count = litter.much = 0; },
      /** only what test(piece) likes stays (a round that goes on: where it is clean, nothing lies) */
      keep: function (test) { stacks.forEach(function (stack, at) { let less = 0, fewer = 0; const under = {}, stay = stack.filter(function (one) { if (test(one)) { const n = under[one.kind] || 0; under[one.kind] = n + 1; if (fewer) { one.base = Math.max(0, one.base - less); one.level = Math.min(one.level, Math.floor(n / 3)); if (!one.awake) { one.y = lies(one); draw(one); } } return true; } fewer += 1; less += bed(one); one.gone = true; litter.left -= 1; litter.much -= KINDS[one.kind].much; draw(one); one.mesh.userData.free.push(one.index); return false; }); if (!fewer) return; stay.bed = Math.max(0, stack.bed - less); stacks.set(at, stay); }); },      // what lay on something that goes comes down with it
      /** the piece nearest to a place that still lies there */
      nearest: function (x, z) { let best = null, least = 1e9; stacks.forEach(function (stack) { stack.forEach(function (one) { const far = Math.hypot(one.x - x, one.z - z); if (!one.gone && far < least) { least = far; best = one; } }); }); return best; },
    };
    return litter;
  };
})();
