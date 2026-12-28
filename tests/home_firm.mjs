/* What stands firm in a place of VacuumAdventure, as the physics have it (HOME.bodies) and as one sees it. Used by tests/home_places_check.mjs.
   The place is put together with the real shapes of its models, and everything one sees of it is entered into small cells. Then things are dropped onto whatever is firm. */
import fs from "node:fs";
import * as THREE from "three";

const CELL = 0.2, HIGH = 14, KIND = { 5120: [Int8Array, 1, 127], 5121: [Uint8Array, 1, 255], 5122: [Int16Array, 2, 32767], 5123: [Uint16Array, 2, 65535], 5125: [Uint32Array, 4, 1], 5126: [Float32Array, 4, 1] };

/** A packed model with its real shape: the corners and faces, without its looks. */
export const model = (path) => {
  const file = fs.readFileSync(path), words = file.readUInt32LE(12), g = JSON.parse(file.subarray(20, 20 + words).toString("utf8")), data = file.subarray(28 + words), top = new THREE.Group();
  const read = (index) => {
    const a = g.accessors[index], view = g.bufferViews[a.bufferView], [Kind, bytes, by] = KIND[a.componentType], wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], step = view.byteStride || bytes * wide, from = (view.byteOffset || 0) + (a.byteOffset || 0), out = new (a.type === "SCALAR" ? Uint32Array : Float32Array)(a.count * wide);
    for (let i = 0; i < a.count; i++) { const one = new Kind(data.buffer.slice(data.byteOffset + from + i * step, data.byteOffset + from + i * step + bytes * wide)); for (let k = 0; k < wide; k++) out[i * wide + k] = a.normalized ? one[k] / by : one[k]; }
    return new THREE.BufferAttribute(out, wide);
  };
  const build = (index) => {
    const node = g.nodes[index], item = new THREE.Object3D(); item.name = node.name || "";
    if (node.matrix) item.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
    if (node.translation) item.position.fromArray(node.translation); if (node.rotation) item.quaternion.fromArray(node.rotation); if (node.scale) item.scale.fromArray(node.scale);
    if (node.mesh !== undefined) for (const part of g.meshes[node.mesh].primitives) { const shape = new THREE.BufferGeometry(); shape.setAttribute("position", read(part.attributes.POSITION)); if (part.indices !== undefined) shape.setIndex(read(part.indices)); shape.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(shape.attributes.position.count * 2), 2)); shape.computeVertexNormals(); item.add(new THREE.Mesh(shape, new THREE.MeshStandardMaterial())); }
    (node.children || []).forEach((child) => item.add(build(child)));
    return item;
  };
  g.scenes[g.scene || 0].nodes.forEach((index) => top.add(build(index)));
  return top;
};

/** Everything one sees of a place but its ground, what lies on it and what is loose, in cells. */
export const seen = (place, scene) => {
  const nx = Math.ceil(place.width / CELL) + 2, nz = Math.ceil(place.depth / CELL) + 2, ny = Math.ceil(HIGH / CELL), cells = new Uint8Array(nx * ny * nz), x0 = -place.width / 2 - CELL, z0 = -place.depth / 2 - CELL, left = [], spots = (process.env.GRID || "").split(";").filter(Boolean).map((s) => s.trim().split(" ").map(Number)), who = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Matrix4(), one = new THREE.Matrix4();
  let now = ""; const put = (x, y, z) => { const i = Math.floor((x - x0) / CELL), j = Math.floor(y / CELL), k = Math.floor((z - z0) / CELL); if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && y > place.ground(x, z) + 0.16) { cells[(k * nx + i) * ny + j] = 1; for (const s of spots) if (Math.abs(x - s[0]) < 0.3 && Math.abs(z - s[1]) < 0.3) { const w = who.get(now) || [99, 0]; who.set(now, [Math.min(w[0], y), Math.max(w[1], y)]); } } };
  const face = () => {
    const long = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)), n = Math.min(400, Math.max(1, Math.ceil(long / (CELL * 0.7)))); if (Math.min(a.y, b.y, c.y) > HIGH || Math.max(a.y, b.y, c.y) < 0) return;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v; put(a.x * u + b.x * v + c.x * w, a.y * u + b.y * v + c.y * w, a.z * u + b.z * v + c.z * w); }
  };
  const loose = new Set(place.bodies.loose.map((o) => o.item)), skip = new Set([place.litter && place.litter.group, place.lawn && place.lawn.group].filter(Boolean)); scene.updateMatrixWorld(true);
  const walk = (part) => {
    if (loose.has(part) || skip.has(part) || part.visible === false) return;
    if (part.isMesh && part.geometry.attributes.position) {
      const g = part.geometry, looks = [part.material].flat(); now = (part.name || g.type) + " of " + (part.parent && part.parent.name || "?") + " " + looks.map((l) => l.type + (l.transparent ? " clear" : "")).join("+"); const p = g.attributes.position, ix = g.index, many = Math.min(g.drawRange.count, ix ? ix.count : p.count);
      if (g.isInstancedBufferGeometry || looks.every((l) => l && (l.isShaderMaterial || (l.isMeshBasicMaterial && l.transparent)))) left.push(part.name || g.type);
      else for (let n = 0; n < (part.isInstancedMesh ? part.count : 1); n++) {
        m.copy(part.matrixWorld); if (part.isInstancedMesh) { part.getMatrixAt(n, one); m.multiply(one); }
        for (let i = 0; i + 2 < many; i += 3) { const at = (k) => ix ? ix.getX(i + k) : i + k; a.fromBufferAttribute(p, at(0)).applyMatrix4(m); b.fromBufferAttribute(p, at(1)).applyMatrix4(m); c.fromBufferAttribute(p, at(2)).applyMatrix4(m); face(); }
      }
    }
    part.children.forEach(walk);
  };
  walk(scene);
  /** What stands on the floor within the outline of a thing (or, for a table one drives below, from where it begins): looked up here once more, so that HOME.firm is not asked whether HOME.firm is right. */
  const stood = new Uint8Array(cells.length), outline = (t, x, z, more) => t.r ? Math.hypot(x - t.x, z - t.z) < t.r + more : Math.abs((x - t.x) * t.cos - (z - t.z) * t.sin) < t.hx + more && Math.abs((x - t.x) * t.sin + (z - t.z) * t.cos) < t.hz + more;
  const stand = (t, y0) => {
    const far = (t.r || Math.hypot(t.hx, t.hz)) + 0.2, mine = new Set(), todo = [], here = []; let lowest = 99;
    for (let i = Math.max(0, Math.floor((t.x - far - x0) / CELL)); i <= Math.min(nx - 1, Math.floor((t.x + far - x0) / CELL)); i++) for (let k = Math.max(0, Math.floor((t.z - far - z0) / CELL)); k <= Math.min(nz - 1, Math.floor((t.z + far - z0) / CELL)); k++) {
      const x = x0 + (i + 0.5) * CELL, z = z0 + (k + 0.5) * CELL; if (!outline(t, x, z, 0)) continue; const at = (k * nx + i) * ny, land = place.ground(x, z); here.push([at, land]);
      for (let j = 0; j < ny; j++) if (cells[at + j]) { mine.add(at + j); lowest = Math.min(lowest, (j + 1) * CELL - land); }
    }
    for (const [at, land] of here) for (let j = 0; j < ny; j++) { const y = (j + 0.5) * CELL; if (mine.has(at + j) && (y0 === undefined ? y < land + Math.max(0.8, lowest + 0.5) : y > y0 - 0.45 && y < Math.max(y0 + 0.9, t.y1 + 0.2))) todo.push(at + j); }
    while (todo.length) { const q = todo.pop(); if (!mine.delete(q)) continue; stood[q] = 1; const j = q % ny; for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (let h = -1; h <= 1; h++) if (j + h >= 0 && j + h < ny && mine.has(q + (k * nx + i) * ny + h) && (y0 === undefined || (j + h + 0.5) * CELL > y0 - 0.45)) todo.push(q + (k * nx + i) * ny + h); }
  };
  const column = (x, z) => { const i = Math.floor((x - x0) / CELL), k = Math.floor((z - z0) / CELL); return i < 0 || k < 0 || i >= nx || k >= nz ? -1 : (k * nx + i) * ny; };
  if (spots.length) for (const [name, [lo, hi]] of who) console.log("  seen there: " + name + " " + lo.toFixed(1) + ".." + hi.toFixed(1));
  return { left, stand,
    /** How high what stands there reaches at a spot (0: nothing does; what begins higher than nine metres nothing ever gets to), and is the surface at this height part of it? */
    high: (x, z) => { const at = column(x, z); if (at < 0) return 0; let top = 0; for (let j = 0, run = false; j < ny; j++) { if (stood[at + j] && (run || j * CELL < 8.8)) { run = true; top = (j + 1) * CELL; } else run = false; } return top; },
    highest: (x, z) => { const at = column(x, z); if (at < 0) return 0; for (let j = ny - 1; j >= 0; j--) if (cells[at + j]) return (j + 1) * CELL; return 0; },
    stands: (x, y, z) => { const at = column(x, z), j = Math.round(y / CELL) - 1; return at >= 0 && [j - 1, j, j + 1].some((h) => h >= 0 && h < ny && stood[at + h]); },
    filled: (x, y, z) => { const at = column(x, z), j = Math.floor(y / CELL); return at >= 0 && j >= 0 && j < ny && !!stood[at + j]; },
    /** The surfaces over a spot, from below: how high the upper side of each lies. */
    tops: (x, z) => { const at = column(x, z), out = []; if (at < 0) return out; for (let j = 0; j < ny; j++) if (cells[at + j] && !(j + 1 < ny && cells[at + j + 1])) out.push((j + 1) * CELL); return out; },
    /** Is there anything to be seen within r of a point? */
    near: (x, y, z, r) => { const n = Math.ceil(r / CELL); for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) { const at = column(x + i * CELL, z + k * CELL); if (at < 0) return true; for (let j = -n; j <= n; j++) { const h = Math.floor(y / CELL) + j; if (h >= 0 && h < ny && cells[at + h] && Math.hypot(i, j, k) * CELL <= r) return true; } } return false; } };
};

/** Is what stands firm sorted by where it is? (cannon-es measures a body once at the origin, and looks for contacts with that.) → the bodies that are not */
export const misplaced = (C, place) => place.bodies.space.bodies.filter((b) => { if (b.type !== C.Body.STATIC || b.shapes[0] instanceof C.Plane) return false; const was = [b.aabb.lowerBound.clone(), b.aabb.upperBound.clone()]; b.updateAABB(); return was[0].distanceTo(b.aabb.lowerBound) + was[1].distanceTo(b.aabb.upperBound) > 0.01; });

/** Everything firm in a place: what the robot cannot drive through, and what hangs over the floor. */
export const things = (place, low) => [...place.world.boxes.map((t) => [t]), ...place.world.rounds.map((t) => [t]), ...low.filter((b) => b.y0 >= 1 && b.y0 < 7 && !place.world.boxes.includes(b)).map((t) => [t, t.y0])].filter(([t]) => Math.abs(t.x) < place.width / 2 && Math.abs(t.z) < place.depth / 2);

/** Is what the physics have as high as what one sees, spot by spot, and are its sides closed? A lamp over it, a roof or the crown of a tree does not count: nothing would lie up there.
    → { many, high: [spots where something invisible is], short: [spots where something is missing], open: [sides one gets in through] }, each spot two metres wide, so that one missing board counts as much in a hedge as on its own */
export const compare = (C, place, sight, all) => {
  const space = place.bodies.space, still = space.bodies.filter((b) => b.type === C.Body.STATIC && !(b.shapes[0] instanceof C.Plane) && !(b.shapes[0] instanceof C.Heightfield)), hit = new C.RaycastResult(), tiles = new Map(), out = { many: 0, rays: 0, high: [], short: [], open: [] };
  const ray = (from, to) => { let best = Infinity; const one = new C.Ray(from, to); one.mode = C.Ray.CLOSEST; hit.reset(); one.intersectBodies(still, hit); if (hit.hasHit) best = hit.distance; return best; };
  const top = (x, z) => { const d = ray(new C.Vec3(x, 14, z), new C.Vec3(x, -3, z)); return d === Infinity ? -9 : 14 - d; };
  const seen = new Set(); for (const [t] of all) {
    const w = t.r || t.hx, d = t.r || t.hz, long = Math.max(w, d), step = Math.max(CELL, long / 14);
    for (let a = -Math.floor(w / step) * step; a <= w; a += step) for (let b = -Math.floor(d / step) * step; b <= d; b += step) {
      if (t.r && Math.hypot(a, b) > t.r) continue; const x = t.x + (t.r ? a : a * t.cos + b * t.sin), z = t.z + (t.r ? b : -a * t.sin + b * t.cos), id = Math.round(x / CELL) + "," + Math.round(z / CELL); if (seen.has(id) || Math.abs(x) > place.width / 2 - 0.3 || Math.abs(z) > place.depth / 2 - 0.3 || place.world.edge && place.world.edge(x, z) < 0.4) continue; seen.add(id);
      const land = place.ground(x, z), about = [[0, 0], [CELL, 0], [-CELL, 0], [0, CELL], [0, -CELL]], s = about.map(([i, k]) => Math.min(6.6, sight.high(x + i, z + k))), over = Math.max(land, ...about.map(([i, k]) => sight.highest(x + i, z + k))), p = about.map(([i, k]) => top(x + i, z + k)), tile = Math.floor(x / 2) + "," + Math.floor(z / 2);
      if (!tiles.has(tile)) tiles.set(tile, { x, z, thin: false, many: 0, high: 0, short: 0, up: 0, down: 0 }); const o = tiles.get(tile); o.many++; o.thin = o.thin || long < 0.4; out.many++;
      if (Math.min(...p) > over + 0.7) { o.high++; o.up = Math.max(o.up, Math.min(...p) - over); } if (s[0] > land + 0.5 && Math.max(...p) < s[0] - 0.7) { o.short++; o.down = Math.max(o.down, s[0] - Math.max(land, ...p)); }
    }
  }
  for (const o of tiles.values()) { if (o.many < 3 && !o.thin) continue;      // the corner of something, with its middle in the next one
    const say = (n, d) => o.x.toFixed(1) + " " + o.z.toFixed(1) + " (" + n + " of " + o.many + ", " + d.toFixed(1) + ")"; if (o.high >= Math.max(1, o.many * 0.5)) out.high.push(say(o.high, o.up)); if (o.short >= Math.max(1, o.many * 0.5)) out.short.push(say(o.short, o.down)); }
  for (const [t, y0] of all) { if (t.r || y0 !== undefined) continue; for (const [ax, az, half, deep] of [[1, 0, t.hz, t.hx], [-1, 0, t.hz, t.hx], [0, 1, t.hx, t.hz], [0, -1, t.hx, t.hz]]) {
    let many = 0, wrong = 0, worst = 0, where = ""; const got = []; for (let s = -half + 0.25; s < half - 0.2; s += Math.max(0.4, half / 6)) for (const y of [0.5, 1, 1.6]) {
      const point = (f, by = 0) => { const a = ax ? ax * f : s + by, b = az ? az * f : s + by; return [t.x + a * t.cos + b * t.sin, t.z - a * t.sin + b * t.cos]; }, [x, z] = point(deep + 0.5), land = place.ground(x, z); if (Math.abs(x) > place.width / 2 - 0.3 || Math.abs(z) > place.depth / 2 - 0.3 || place.world.edge && place.world.edge(x, z) < 0.2) continue;      // from out there nothing comes
      let at = -1; for (let f = deep + 0.5; f > Math.max(-deep, deep - 1); f -= CELL / 2) { const [i, k] = point(f); if (sight.filled(i, land + y, k) && sight.filled(i, land + y + CELL, k)) { at = deep + 0.5 - f; break; } } if (at < 0) continue;      // (a surface of its own height above it: not the upper edge of a step)
      const long = deep * 2 + 1, d = Math.min(long, ...[-CELL, 0, CELL].map((by) => { const [i, k] = point(deep + 0.5, by), [ex, ez] = point(-deep - 0.5, by); return ray(new C.Vec3(i, land + y, k), new C.Vec3(ex, land + y, ez)); }));      // a thin stone may lie a hand's breadth beside where the cells say
      many++; out.rays++; if (d > at + 0.8) { wrong++; worst = Math.max(worst, d - at); where = x.toFixed(1) + " " + z.toFixed(1); got.push([x, y, z, at, d].map((v) => v.toFixed(1)).join(" ")); }
    }
    if (many > 2 && wrong > many * 0.4) out.open.push(where + " (" + wrong + " of " + many + ", " + worst.toFixed(1) + " deep)" + (process.env.POINTS ? " into the one at " + [t.x, t.z, t.hx, t.hz].map((v) => v.toFixed(1)).join(" ") + " [" + got.join("; ") + "]" : ""));
  } }
  return out;
};

/** Hollows that lie below the plane the physics stand on: what rolls in there floats over the ground. → how deep the deepest is */
export const hollow = (C, place) => {
  const plane = Math.max(...place.bodies.space.bodies.filter((b) => b.shapes[0] instanceof C.Plane && Math.abs(b.quaternion.x + Math.SQRT1_2) < 0.01).map((b) => b.position.y)), X = place.width / 2 - 1, Z = place.depth / 2 - 1; let deep = 0, at = "";
  for (let x = -X; x <= X; x += 0.5) for (let z = -Z; z <= Z; z += 0.5) if ((!place.world.edge || place.world.edge(x, z) > 0.8) && plane - place.ground(x, z) > deep) { deep = plane - place.ground(x, z); at = x.toFixed(1) + " " + z.toFixed(1); }
  return { deep, at };
};

/** A ball as the game would have it: kept inside the place like everything loose, but the balls do not push each other. */
const ball = (C, place, r, x, y, z, damp) => { const b = place.bodies.loosen({ position: new C.Vec3(x, y, z), quaternion: new C.Quaternion(), userData: {} }, new C.Sphere(r), 0.3, damp); b.collisionFilterGroup = 2; b.collisionFilterMask = 1; b.allowSleep = false; return b; };
const REST = (place) => ({ x: place.start?.x || 0, z: place.start?.z || 0, heading: 0, vx: 0, vz: 0, speed: 0 });

/** Balls thrown the way gifts are (DO.cushion in home.js), at a robot that stands here and there: → { many, air: [those that bounced off nothing one sees], out: [those that are gone] } */
export const toss = (C, P3, place, sight, many = 90) => {
  let seed = 5; const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, space = place.bodies.space, W = place.width / 2 - 1.5, D = place.depth / 2 - 1.5, out = { many: 0, air: [], out: [] }, balls = [], text = (p) => [p.x, p.y, p.z].map((v) => v.toFixed(1)).join(" ");
  for (let n = 0; n < many; n++) {
    let rx = 0, rz = 0; for (let k = 0; k < 60; k++) { rx = (random() * 2 - 1) * W; rz = (random() * 2 - 1) * D; if (P3.gap(place.world, rx, rz) > 1.2) break; }
    const a = random() * Math.PI * 2, far = 7 + random() * 3; let x = 0, z = 0, free = false; for (let k = 0; k < 12 && !free; k++) { const b = a + k * 2.4; x = Math.max(-W, Math.min(W, rx + Math.cos(b) * far)); z = Math.max(-D, Math.min(D, rz + Math.sin(b) * far)); free = P3.gap(place.world, x, z) > 1.1; } if (!free) continue;
    const r = 0.5 + random() * 0.4, b = ball(C, place, r, x, 6 + random() * 2.5, z, 0.22), fly = 0.75 + random() * 0.25, o = { b, r, hit: null };
    b.velocity.set((rx + (random() - 0.5) * 4 - x) / fly, 2.5 + random() * 2, (rz + (random() - 0.5) * 4 - z) / fly); balls.push(o); out.many++;
    b.addEventListener("collide", (e) => { const p = b.position; if (e.body.type === C.Body.STATIC && !(e.body.shapes[0] instanceof C.Plane) && !(e.body.shapes[0] instanceof C.Heightfield) && Math.abs(p.x) < W && Math.abs(p.z) < D && p.y > place.ground(p.x, p.z) + r + 0.3 && !(place.world.edge && place.world.edge(p.x, p.z) < r + 0.4) && !sight.near(p.x, p.y, p.z, r + 0.5)) o.hit = o.hit || text(p) + " off " + e.body.shapes[0].constructor.name + " at " + text(e.body.position); });
  }
  const rest = REST(place); for (let n = 0; n < 480; n++) place.bodies.step(1 / 120, rest);
  for (const o of balls) { const p = o.b.position; if (o.hit) out.air.push(o.hit); if (p.y < Math.min(...[[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].map(([i, k]) => place.ground(p.x + i, p.z + k))) - 0.4 || Math.abs(p.x) > W + 3.5 || Math.abs(p.z) > D + 3.5) out.out.push(text(p)); place.bodies.remove(o.b); }
  return out;
};

/** Balls dropped onto everything firm, one for every spot of it: → { many, hang: [those that lie on nothing one sees], through: [those that fell through something one sees], jump: [those that were moved at once] } */
export const drop = (C, place, sight, low, r = 0.45) => {
  const space = place.bodies.space, spots = [], X = place.width / 2 - 0.6, Z = place.depth / 2 - 0.6, over = low.filter((b) => b.y0 >= 1 && b.y0 < 7 && !place.world.boxes.includes(b));
  const within = (t, x, z, more) => t.r ? Math.hypot(x - t.x, z - t.z) < t.r + more : Math.abs((x - t.x) * t.cos - (z - t.z) * t.sin) < t.hx + more && Math.abs((x - t.x) * t.sin + (z - t.z) * t.cos) < t.hz + more, all = [...place.world.boxes, ...place.world.rounds, ...over];
  for (let x = -X; x < X; x += 0.7) for (let z = -Z; z < Z; z += 0.7) if ((!place.world.edge || place.world.edge(x, z) > 0.6) && all.some((t) => within(t, x, z, -0.15))) spots.push([x, z]);
  const step = Math.max(1, spots.length / 260), balls = [];
  for (let n = 0; n < spots.length; n += step) {
    const [x, z] = spots[Math.floor(n)], from = 7.6 + place.ground(x, z); if ([[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([i, k]) => sight.tops(x + i, z + k).some((y) => y > from - 1 && y < from + 4))) continue;      // it would begin inside something
    const b = ball(C, place, r, x, from, z, 0.3); balls.push({ b, x, z, from, at: from, jump: 0, crossed: 0 });
  }
  const broad = (x, y, z) => [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].filter(([i, k]) => sight.tops(x + i, z + k).some((top) => Math.abs(top - y) < 0.45)).length > 1;      // not the ear of a toy or the frame of a window, which a ball may slip past
  const rest = REST(place); for (let n = 0; n < 420; n++) {
    place.bodies.step(1 / 120, rest); if (n === 380) for (const o of balls) o.late = o.b.position.y;
    for (const o of balls) { const p = o.b.position; for (const y of sight.tops(p.x, p.z)) if (o.at > y - 0.3 && p.y <= y - 0.3 && all.some((t) => within(t, p.x, p.z, -0.3)) && sight.stands(p.x, y, p.z) && broad(p.x, y, p.z)) o.crossed = Math.max(o.crossed, y); o.at = p.y; const d = Math.hypot(p.x - o.x, p.z - o.z); o.jump = Math.max(o.jump, d); o.x = p.x; o.z = p.z; }
  }
  const where = (o) => { const p = o.b.position; return [p.x, p.y, p.z].map((v) => v.toFixed(1)).join(" "); }, out = { many: balls.length, hang: [], through: [], jump: [] };
  for (const o of balls) { const p = o.b.position; const land = Math.max(...[[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([i, k]) => place.ground(p.x + i, p.z + k))); if (p.y > land + r + 0.35 && Math.abs(p.y - o.late) < 0.08 && !sight.near(p.x, p.y - r * 0.5, p.z, r + 0.4)) out.hang.push(where(o) + " on " + space.contacts.filter((c) => c.bi === o.b || c.bj === o.b).map((c) => { const q = c.bi === o.b ? c.bj : c.bi, e = c.bi === o.b ? c.ri : c.rj; return q.shapes[0].constructor.name + "@" + [q.position.x, q.position.y, q.position.z].map((v) => v.toFixed(1)).join(",") + (c.bi === o.b ? "" : "") + " touched " + [e.x, e.y, e.z].map((v) => v.toFixed(1)).join(","); }).slice(0, 2).join(" ")); if (o.crossed > 0.6) out.through.push(where(o) + " below " + o.crossed.toFixed(1)); if (o.jump > 0.5) out.jump.push(where(o)); place.bodies.remove(o.b); }
  return out;
};

/** What the physics know of a spot, in words: for finding out why something hangs there. */
export const why = (place, sight, shaped, line) => {
  const [x, , z] = line.split(" ").map(Number), tops = "seen " + sight.tops(x, z).map((y) => y.toFixed(1)).join(",");
  return tops + shaped.map(({ t, floors, parts }) => {
    const u = Math.floor((((x - t.x) * t.cos - (z - t.z) * t.sin) / t.hx + 1) / 2 * t.nu), v = Math.floor((((x - t.x) * t.sin + (z - t.z) * t.cos) / t.hz + 1) / 2 * t.nv); if (u < 0 || v < 0 || u >= t.nu || v >= t.nv) return "";
    const c = v * t.nu + u, a = (x - t.x) * t.cos - (z - t.z) * t.sin, b = (x - t.x) * t.sin + (z - t.z) * t.cos, over = parts.filter(([s, o]) => s.halfExtents ? Math.abs(a - o.x) <= s.halfExtents.x && Math.abs(b - o.z) <= s.halfExtents.z : Math.hypot(a, b) <= s.radiusTop).map(([s, o]) => (o.y - (s.halfExtents ? s.halfExtents.y : s.height / 2)).toFixed(1) + ".." + (o.y + (s.halfExtents ? s.halfExtents.y : s.height / 2)).toFixed(1));
    return " | " + (t.round ? "round r " + t.hx.toFixed(1) : "box " + t.hx.toFixed(1) + "x" + t.hz.toFixed(1)) + (t.y0 === undefined ? "" : " over " + t.y0.toFixed(1)) + " column " + floors.filter((f) => f.hi[c]).map((f) => f.lo[c].toFixed(1) + ".." + f.hi[c].toFixed(1)).join(",") + " parts(" + parts.length + ") " + over.join(" ");
  }).join("");
};

/** For looking into one spot (GRID="x z;x z" in the environment): what the place says is firm there, what of it was shaped, how high each column over it is (in tenths), storey by storey, and what the physics have. */
export const grid = (C, place, sight, all, shaped, x, z) => {
  const over = (t, more) => t.r ? Math.hypot(x - t.x, z - t.z) < t.r + more : Math.abs((x - t.x) * t.cos - (z - t.z) * t.sin) < t.hx + more && Math.abs((x - t.x) * t.sin + (z - t.z) * t.cos) < t.hz + more, n = (...w) => w.map((v) => v.toFixed(2)).join(" "), out = ["spot " + n(x, z) + ", land " + n(place.ground(x, z)) + ", seen " + sight.tops(x, z).map((y) => y.toFixed(1)).join(",") + ", standing " + n(sight.high(x, z))];
  for (const [t, y0] of all) if (over(t, 0.2)) out.push("told: " + (t.r ? "round " + n(t.x, t.z, t.r) : "box " + n(t.x, t.z, t.hx, t.hz) + " turned " + n(Math.atan2(t.sin, t.cos))) + (y0 === undefined ? "" : " over " + n(y0)) + (t.y1 === undefined ? "" : " up to " + n(t.y1)));
  for (const { t, floors, parts } of shaped) if (over(t.round ? { x: t.x, z: t.z, r: t.hx } : t, 0.2)) out.push("shaped " + n(t.x, t.z, t.hx, t.hz), ...floors.map((f) => { let rows = "--"; for (let v = 0; v < t.nv; v++) { rows += "\n"; for (let u = 0; u < t.nu; u++) rows += (f.hi[v * t.nu + u] ? Math.round(f.hi[v * t.nu + u] * 10) : ".").toString().padStart(4); } return rows; }), "  parts " + parts.map((p) => n(p[1].x, p[1].y, p[1].z) + " | " + (p[0].halfExtents ? n(p[0].halfExtents.x, p[0].halfExtents.y, p[0].halfExtents.z) : n(p[0].radiusTop, p[0].height))).join("; "));
  for (const b of place.bodies.space.bodies) if (b.type === C.Body.STATIC && !(b.shapes[0] instanceof C.Plane) && !(b.shapes[0] instanceof C.Heightfield) && b.aabb.lowerBound.x < x + 0.2 && b.aabb.upperBound.x > x - 0.2 && b.aabb.lowerBound.z < z + 0.2 && b.aabb.upperBound.z > z - 0.2) out.push("body " + b.shapes.length + " from " + n(b.aabb.lowerBound.x, b.aabb.lowerBound.y, b.aabb.lowerBound.z) + " to " + n(b.aabb.upperBound.x, b.aabb.upperBound.y, b.aabb.upperBound.z));
  return out.join("\n");
};
