/* How high what stands firm really is. A place says where the robot cannot go (site.world: boxes and rounds, without a height, or with a rough one for the camera). What is thrown needs more: it lands on
   the seat of a sofa, rolls below a table and flies over a crate. So when a place is ready, this looks at everything one sees on those spots and gives the physics the same shape, in a few boxes for each thing.

   yield* HOME.firm(THREE, C, place, site)      → { looked, kept, ms }: how many things were given their shape, and how many keep their plain one because there is hardly anything to be seen of them.
        It is a step of building a place (P3.build) and stops for breath in between: the page has to go on telling the server that its window is there, or gifts get lost.
        A thing counts from the floor up to where it ends; a lamp that hangs over a table does not belong to it. What hangs over the floor (site.low with a y0: a table the robot drives below) becomes firm too. */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};
  const CELL = 0.3, STEP = 0.25, HIGH = 12, LAYERS = HIGH / STEP, MOST = 60, OPEN = 1.0, REACH = 9, HAIR = 0.15;      // OPEN: air has to be this high, or nothing rolls in; REACH: what begins higher up is never hit; HAIR: what sticks out of its spot by no more than this belongs to it, or a side that lies right on the edge would be missing and the thing be hollow

  /** One thing and the cells over it, in its own directions: seen holds how high the uppermost spot in each cell lies (0: nothing there). */
  const thing = function (of, round, y0) {
    const hx = round ? of.r : of.hx, hz = round ? of.r : of.hz, nu = Math.max(1, Math.min(80, Math.ceil(hx * 2 / CELL))), nv = Math.max(1, Math.min(80, Math.ceil(hz * 2 / CELL)));
    return { of: of, round: round, y0: y0, x: of.x, z: of.z, hx: hx, hz: hz, cos: round ? 1 : of.cos, sin: round ? 0 : of.sin, nu: nu, nv: nv, far: Math.hypot(hx, hz), seen: new Float32Array(nu * nv * LAYERS) };
  };
  /** Which cells belong together from the ground up: → [{ lo, hi, land }], one for each storey (a shelf has several), with a number for every column; hi 0 where nothing is. */
  const columns = function (t, ground) {
    const nu = t.nu, nv = t.nv, S = t.seen, n = nu * nv, land = new Float32Array(n), lo = new Float32Array(n), hi = new Float32Array(n), mark = new Uint8Array(S.length), todo = [];
    let lowest = 99; for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const c = v * nu + u, p = at(t, u, v); land[c] = ground(p[0], p[1]); if (t.round && Math.hypot((u + 0.5) / nu - 0.5, (v + 0.5) / nv - 0.5) > 0.5 + 0.1 / t.hx) land[c] = 99; for (let y = 0; y < LAYERS; y++) if (S[c * LAYERS + y]) { if (S[c * LAYERS + y] < land[c] + 0.12) S[c * LAYERS + y] = 0; else lowest = Math.min(lowest, S[c * LAYERS + y] - land[c]); } }
    const from = t.y0 === undefined ? Math.max(0.8, lowest + 0.5) : 0;
    for (let c = 0; c < n; c++) for (let y = 0; y < LAYERS; y++) { const s = S[c * LAYERS + y]; if (s && (t.y0 === undefined ? s < land[c] + from : s > t.y0 - 0.45 && s < Math.max(t.y0 + 0.9, t.of.y1 + 0.2))) { mark[c * LAYERS + y] = 1; todo.push(c * LAYERS + y); } }
    while (todo.length) {
      const k = todo.pop(), c = Math.floor(k / LAYERS), y = k - c * LAYERS, u = c % nu, v = (c - u) / nu;
      for (let j = Math.max(0, v - 1); j <= Math.min(nv - 1, v + 1); j++) for (let i = Math.max(0, u - 1); i <= Math.min(nu - 1, u + 1); i++) for (let h = Math.max(0, y - 1); h <= Math.min(LAYERS - 1, y + 1); h++) { const q = (j * nu + i) * LAYERS + h; if (S[q] && !mark[q] && (t.y0 === undefined || S[q] > t.y0 - 0.45)) { mark[q] = 1; todo.push(q); } }
    }
    // Air is what one gets to from outside, over the rim or from above, wherever it is high enough for something to roll in: so a crate is full, a table is not, and a pillar on a wide foot has air above the foot.
    const free = new Uint8Array(S.length), next = [], tall = OPEN / STEP; for (let c = 0; c < n; c++) {
      const g = land[c] > 98 ? 0 : Math.max(0, Math.floor(land[c] / STEP)); for (let y = g, from = g; y <= LAYERS; y++) if (y === LAYERS || mark[c * LAYERS + y]) { if (y - from >= tall || y === LAYERS) for (let h = from; h < y; h++) free[c * LAYERS + h] = 1; from = y + 1; }
      const u = c % nu, v = (c - u) / nu; if (u === 0 || v === 0 || u === nu - 1 || v === nv - 1 || land[c] > 98) for (let y = 0; y < LAYERS; y++) if (free[c * LAYERS + y] === 1) { free[c * LAYERS + y] = 2; next.push(c * LAYERS + y); }
    }
    while (next.length) { const k = next.pop(), y = k % LAYERS, c = (k - y) / LAYERS, u = c % nu, v = (c - u) / nu, go = function (q) { if (free[q] === 1) { free[q] = 2; next.push(q); } }; if (y) go(k - 1); if (y < LAYERS - 1) go(k + 1); if (u) go(k - LAYERS); if (u < nu - 1) go(k + LAYERS); if (v) go(k - nu * LAYERS); if (v < nv - 1) go(k + nu * LAYERS); }
    // From the ground up: what stands there, then what comes above the first air, and so on; what begins far up nobody gets to.
    const floors = []; for (let c = 0; c < n; c++) {
      if (land[c] > 98) continue; let f = 0, a = -1, b = -1; const g = Math.max(0, Math.floor(land[c] / STEP)), end = function () { if (b >= 0) { const low = a <= g ? land[c] - 0.5 : a * STEP, top = S[c * LAYERS + b]; if (top >= land[c] + 0.35 && low < REACH) { if (!floors[f]) floors[f] = { lo: new Float32Array(n).fill(99), hi: new Float32Array(n), land: land }; floors[f].lo[c] = low; floors[f].hi[c] = top; f++; } } a = b = -1; };
      for (let y = g; y < LAYERS; y++) if (free[c * LAYERS + y] === 2) end(); else { if (a < 0) a = y; if (mark[c * LAYERS + y]) b = y; } end();
    }
    if (!floors.length) floors.push({ lo: lo.fill(99), hi: hi, land: land }); return floors;
  };
  const at = function (t, u, v) { const a = ((u + 0.5) / t.nu * 2 - 1) * t.hx, b = ((v + 0.5) / t.nv * 2 - 1) * t.hz; return [t.x + a * t.cos + b * t.sin, t.z - a * t.sin + b * t.cos]; };
  /** The columns as few boxes: the whole is cut in two where that helps most, again and again, until what is in one box is about as high everywhere. → [{ u0, u1, v0, v1, lo, hi }] */
  const boxes = function (t, col) {
    const nu = t.nu, nv = t.nv, w = nu + 1, sums = [0, 1, 2, 3].map(function () { return new Float64Array(w * (nv + 1)); });      // how high, its square, where it begins, its square: added up from the corner on
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const c = v * nu + u, land = col.land[c] > 98 ? 0 : col.land[c], h = col.hi[c] ? col.hi[c] - land : 0, l = col.hi[c] ? Math.max(0, col.lo[c] - land) : 0, k = (v + 1) * w + u + 1; [h, h * h, l, l * l].forEach(function (x, n) { sums[n][k] = x + sums[n][k - 1] + sums[n][k - w] - sums[n][k - w - 1]; }); }
    const sum = function (n, u0, u1, v0, v1) { const s = sums[n]; return s[v1 * w + u1] - s[v0 * w + u1] - s[v1 * w + u0] + s[v0 * w + u0]; };
    const off = function (u0, u1, v0, v1) { const many = (u1 - u0) * (v1 - v0), h = sum(0, u0, u1, v0, v1), l = sum(2, u0, u1, v0, v1); return sum(1, u0, u1, v0, v1) - h * h / many + sum(3, u0, u1, v0, v1) - l * l / many; };
    const made = function (u0, u1, v0, v1) {      // and where it is best cut
      const one = { u0: u0, u1: u1, v0: v0, v1: v1, off: off(u0, u1, v0, v1), gain: 0, u: 0, v: 0 }; if (one.off < (u1 - u0) * (v1 - v0) * 0.012) return one;
      for (let u = u0 + 1; u < u1; u++) { const g = one.off - off(u0, u, v0, v1) - off(u, u1, v0, v1); if (g > one.gain) { one.gain = g; one.u = u; one.v = 0; } }
      for (let v = v0 + 1; v < v1; v++) { const g = one.off - off(u0, u1, v0, v) - off(u0, u1, v, v1); if (g > one.gain) { one.gain = g; one.v = v; one.u = 0; } }
      return one;
    };
    const all = [made(0, nu, 0, nv)];
    while (all.length < MOST) { let best = 0; for (let n = 1; n < all.length; n++) if (all[n].gain > all[best].gain) best = n; const o = all[best]; if (o.gain < 0.05) break; if (o.u) all.splice(best, 1, made(o.u0, o.u, o.v0, o.v1), made(o.u, o.u1, o.v0, o.v1)); else all.splice(best, 1, made(o.u0, o.u1, o.v0, o.v), made(o.u0, o.u1, o.v, o.v1)); }
    return all.map(function (o) {
      const tops = [], feet = []; for (let v = o.v0; v < o.v1; v++) for (let u = o.u0; u < o.u1; u++) { const c = v * nu + u; if (col.hi[c]) { tops.push(col.hi[c]); feet.push(col.lo[c]); } } if (!tops.length) return []; if (tops.length * 2 < (o.u1 - o.u0) * (o.v1 - o.v0)) return strips(t, col, o);
      const by = function (a, b) { return a - b; }; tops.sort(by); feet.sort(by); return [{ u0: o.u0, u1: o.u1, v0: o.v0, v1: o.v1, hi: tops[Math.floor(tops.length * 0.6)], lo: feet[Math.floor(feet.length * 0.4)] }];
    }).flat();
  };
  /** Where less than half of a box is filled (the boards round a flower bed): only what is there, each piece as long and as wide as it is about equally high. */
  const strips = function (t, col, o) {
    const nu = t.nu, done = new Set(), out = [], like = function (c, hi, lo) { return !done.has(c) && col.hi[c] > 0 && Math.abs(col.hi[c] - hi) < 0.5 && Math.abs(col.lo[c] - lo) < 0.5; };
    for (let v = o.v0; v < o.v1; v++) for (let u = o.u0; u < o.u1; u++) {
      const c = v * nu + u, hi = col.hi[c], lo = col.lo[c]; if (!hi || done.has(c)) continue;
      let u1 = u + 1, v1 = v + 1; while (u1 < o.u1 && like(v * nu + u1, hi, lo)) u1++;
      const row = function (w) { for (let i = u; i < u1; i++) if (!like(w * nu + i, hi, lo)) return false; return true; }; while (v1 < o.v1 && row(v1)) v1++;
      let high = 0, low = 99; for (let j = v; j < v1; j++) for (let i = u; i < u1; i++) { const k = j * nu + i; done.add(k); high += col.hi[k]; low = Math.min(low, col.lo[k]); }
      out.push({ u0: u, u1: u1, v0: v, v1: v1, hi: high / ((u1 - u) * (v1 - v)), lo: low });
    }
    return out.sort(function (a, b) { return (b.u1 - b.u0) * (b.v1 - b.v0) - (a.u1 - a.u0) * (a.v1 - a.v0); }).slice(0, 24);
  };

  HOME.firm = function* (THREE, C, place, site) {
    const start = performance.now(), bodies = place.bodies, X = place.width / 2 + 1, Z = place.depth / 2 + 1, G = 0.25, gx = Math.ceil(X * 2 / G), gz = Math.ceil(Z * 2 / G), things = [], told = { looked: 0, kept: 0, ms: 0 };
    if (!bodies || !bodies.firm) return told; const ground = place.ground || function () { return 0; };
    bodies.firm.forEach(function (one) { const o = one.of; if (bodies.space.bodies.indexOf(one.body) < 0 || Math.abs(o.x) > X - 1 || Math.abs(o.z) > Z - 1) return; const t = thing(o, one.round); t.body = one.body; things.push(t); });      // a place that made something else of it keeps that, and the walls round it are walls
    [true, false].forEach(function (round) { (round ? site.world.rounds : site.world.boxes).forEach(function (o) { if (Math.abs(o.x) > X - 1 || Math.abs(o.z) > Z - 1 || bodies.firm.some(function (one) { return one.of === o; })) return; const t = thing(o, round); t.late = true; things.push(t); }); });      // what a place put there after the physics were made
    (site.low || []).forEach(function (b) { if (b.y0 >= OPEN && b.y0 < 7 && site.world.boxes.indexOf(b) < 0) things.push(thing(b, false, b.y0)); });
    // Which things lie over each spot of the floor.
    const first = new Int32Array(gx * gz).fill(-1), link = []; things.forEach(function (t, n) {
      const i0 = Math.max(0, Math.floor((t.x - t.far + X) / G)), i1 = Math.min(gx - 1, Math.floor((t.x + t.far + X) / G)), k0 = Math.max(0, Math.floor((t.z - t.far + Z) / G)), k1 = Math.min(gz - 1, Math.floor((t.z + t.far + Z) / G));
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const dx = (i + 0.5) * G - X - t.x, dz = (k + 0.5) * G - Z - t.z; if (Math.abs(dx * t.cos - dz * t.sin) > t.hx + G * 0.75 + HAIR || Math.abs(dx * t.sin + dz * t.cos) > t.hz + G * 0.75 + HAIR) continue; link.push(n, first[k * gx + i]); first[k * gx + i] = link.length - 2; }
    });
    const spot = function (x, y, z) {
      if (y < -3 || y >= HIGH) return; const i = Math.floor((x + X) / G), k = Math.floor((z + Z) / G); if (i < 0 || k < 0 || i >= gx || k >= gz) return;
      for (let l = first[k * gx + i]; l >= 0; l = link[l + 1]) { const t = things[link[l]], dx = x - t.x, dz = z - t.z, a = dx * t.cos - dz * t.sin, b = dx * t.sin + dz * t.cos; if (y <= 0 || Math.abs(a) > t.hx + HAIR || Math.abs(b) > t.hz + HAIR) continue; const u = Math.max(0, Math.min(t.nu - 1, Math.floor((a / t.hx + 1) / 2 * t.nu))), v = Math.max(0, Math.min(t.nv - 1, Math.floor((b / t.hz + 1) / 2 * t.nv))), q = (v * t.nu + u) * LAYERS + Math.floor(y / STEP); if (y > t.seen[q]) t.seen[q] = y; }
    };
    const loose = bodies.loose.map(function (one) { return one.item; }), skip = [place.litter && place.litter.group, place.lawn && place.lawn.group], m = new THREE.Matrix4(), own = new THREE.Matrix4(), ball = new THREE.Sphere();
    const over = function () { const c = ball.center, r = ball.radius; return c.y - r < HIGH && things.some(function (t) { return Math.hypot(c.x - t.x, c.z - t.z) < r + t.far; }); };
    let P = new Float32Array(3000);
    const shape = function (g) {
      const p = g.attributes.position, ix = g.index, many = Math.min(g.drawRange.count, ix ? ix.count : p.count), e = m.elements; if (P.length < p.count * 3) P = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); P[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
      for (let i = 0; i + 2 < many; i += 3) {
        const a = (ix ? ix.getX(i) : i) * 3, b = (ix ? ix.getX(i + 1) : i + 1) * 3, c = (ix ? ix.getX(i + 2) : i + 2) * 3, ax = P[a], ay = P[a + 1], az = P[a + 2], ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az, vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az;
        const long = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) * (ux - vx) + (uy - vy) * (uy - vy) + (uz - vz) * (uz - vz)), n = Math.min(320, Math.ceil(Math.sqrt(long) / 0.2)); if (n < 2) { spot(ax + (ux + vx) / 3, ay + (uy + vy) / 3, az + (uz + vz) / 3); continue; }
        if (Math.min(ay, ay + uy, ay + vy) > HIGH || Math.max(ax, ax + ux, ax + vx) < -X || Math.min(ax, ax + ux, ax + vx) > X || Math.max(az, az + uz, az + vz) < -Z || Math.min(az, az + uz, az + vz) > Z) continue;
        for (let j = 0; j <= n; j++) for (let k = 0; k <= n - j; k++) { const s = j / n, q = k / n; spot(ax + ux * s + vx * q, ay + uy * s + vy * q, az + uz * s + vz * q); }
      }
    };
    const walk = function (part) {
      if (part.visible === false || loose.indexOf(part) >= 0 || skip.indexOf(part) >= 0) return; const g = part.geometry;
      if (part.isMesh && g && g.attributes.position && !g.isInstancedBufferGeometry && ![].concat(part.material).every(function (l) { return l && (l.isShaderMaterial || l.isMeshBasicMaterial && l.transparent); })) {
        if (!g.boundingSphere) g.computeBoundingSphere();
        for (let n = 0; n < (part.isInstancedMesh ? part.count : 1); n++) { m.copy(part.matrixWorld); if (part.isInstancedMesh) { part.getMatrixAt(n, own); m.multiply(own); } ball.copy(g.boundingSphere).applyMatrix4(m); if (over()) shape(g); }
      }
      part.children.forEach(walk);
    };
    if (things.length) { site.root.updateMatrixWorld(true); walk(site.root); yield [0.80, "dust"]; }
    things.forEach(function (t) {
      const floors = columns(t, ground), col = floors[0], n = t.nu * t.nv; let whole = 0, full = 0; for (let c = 0; c < n; c++) if (col.land[c] < 98) { whole++; if (col.hi[c]) full++; }
      if (full < whole * 0.12) { told.kept++; if (t.late) bodies.still(t.round ? new C.Cylinder(t.hx, t.hx, 3, 14) : new C.Box(new C.Vec3(t.hx, 3, t.hz)), t.x, t.round ? 1.5 : 3, t.z, [0, t.round ? 0 : t.of.turn, 0]); return; } told.looked++;
      const tops = Array.from(col.hi).filter(function (h) { return h; }).sort(function (a, b) { return a - b; }), mid = tops[Math.floor(tops.length / 2)], posts = tops.filter(function (h) { return h > mid + 0.7; }).length; let even = 0, foot = 99; for (let c = 0; c < n; c++) if (col.land[c] < 98 && col.hi[c]) { if (Math.abs(col.hi[c] - mid) <= 0.35 && (t.y0 !== undefined || col.lo[c] < col.land[c])) even++; foot = Math.min(foot, col.lo[c]); }
      const parts = [], single = function () { const h = Math.max(0.1, mid - foot); put(t.round ? new C.Cylinder(t.hx, t.hx, h, 14) : new C.Box(new C.Vec3(t.hx, h / 2, t.hz)), 0, foot + h / 2, 0); }, put = function (shape, x, y, z) { parts.push([shape, new C.Vec3(x, y, z)]); };
      if (floors.length === 1 && even > whole * 0.85 && posts < 2) single();      // the same height everywhere, and nothing sticks out of it (the posts of a jetty): it stays in one piece
      else { floors.forEach(function (f) { boxes(t, f).forEach(function (b) { const w = t.hx / t.nu, d = t.hz / t.nv, h = Math.max(0.1, b.hi - b.lo); put(new C.Box(new C.Vec3((b.u1 - b.u0) * w, h / 2, (b.v1 - b.v0) * d)), (b.u0 + b.u1) * w - t.hx, b.hi - h / 2, (b.v0 + b.v1) * d - t.hz); }); }); if (!parts.length) single(); }
      if (HOME.firm.look) HOME.firm.look(t, floors, parts);      // for tests/home_firm.mjs
      if (t.body) bodies.space.removeBody(t.body); bodies.still(parts, t.x, 0, t.z, [0, t.round ? 0 : t.of.turn, 0]);
    });
    // Now what is loose finds its place: slowly and without a sound, where it would otherwise be thrown out of whatever it was put too close to as soon as the round begins.
    const s = place.start || { x: 0, z: 0, heading: 0 }, rests = { x: s.x, z: s.z, heading: s.heading, vx: 0, vz: 0, speed: 0 }, mute = function () {}, slow = function (v, most) { const fast = v.length(); if (fast > most) v.scale(most / fast, v); };
    const roll = function (v, most) { const fast = Math.hypot(v.x, v.z); if (fast > most) { v.x *= most / fast; v.z *= most / fast; } };      // on a slope a ball would roll for ever: what rolls gets slower and slower and stays there, what falls goes on falling
    bodies.loose.forEach(function (one) { one.body.dispatchEvent = mute; });
    yield [0.81, "dust"];
    if (bodies.loose.length) for (let n = 0, busy = true; n < 110 || busy && n < 420; n++) {
      bodies.step(1 / 120, rests); busy = false; const most = Math.max(0.1, Math.min(2.2, 2.2 - (n - 60) * 0.024)); if (n % 20 === 19) yield [0.81 + Math.min(0.04, n * 0.0002), "dust"];
      bodies.loose.forEach(function (one) { const v = one.body.velocity; if (one.body.sleepState !== C.Body.SLEEPING && v.length() > 0.25) busy = true; slow(v, 2.2); roll(v, most); slow(one.body.angularVelocity, 3); });
    }
    bodies.loose.forEach(function (one) { const b = one.body, lies = Math.abs(b.velocity.y) < 0.4; delete b.dispatchEvent; b.velocity.setZero(); b.angularVelocity.setZero(); if (lies && b.allowSleep) b.sleep(); });      // and there it stays, also on a slope, until something touches it
    told.ms = performance.now() - start; return told;
  };
})();
