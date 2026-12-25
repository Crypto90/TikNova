/* What nobody sees costs nothing. A place is made of millions of little faces (every blade of straw, every leaf, every apple on a shelf), and a small graphics card cannot draw all of
   them sixty times a second. So whatever lies about in large numbers is cut into plots: a plot behind the camera is left out, and one that is far away is drawn with fewer pieces,
   or with pieces of fewer faces. It changes piece by piece with the distance, so nobody sees it happen.

   HOME.spare(THREE, root) → { step(camera, simple) before every picture, count }        everything in a finished place: many copies of one thing (InstancedMesh) that do not move, and large single
                       meshes. A mesh tells more about itself in its userData:
                         thin: the distance from which on it may be drawn with fewer copies (leaves, petals), least: the smallest share of them (0.22);
                         looks: [[distance, geometry], ...] its own simpler shapes, where merging corners would spoil it;
                         reach: how much further than its corners it can stand (wind, a relief that is only made while it is drawn); whole: true leaves it alone
   HOME.coarser(THREE, geometry, parts)            the same shape with fewer faces: corners that lie within one of `parts` steps across it become one; null where that saves little
   HOME.plots(THREE, { width, depth, count, at(n) → [x, z], first(n) }) → { order, list: [{ from, many, x, z, r }] }
                       an order in which what lies in one plot follows on itself; first: the lower, the earlier within its plot (what is left out far away comes last)
   HOME.sown(THREE, { plots, looks: [geometry near, further away, ...], from: [distances], look, has: { name: [array, how many numbers, changes?] }, high, thin, least, shadow })
                       → { group, changed(n, x, y, z) one of them was changed (and lies there now, if it can leave its plot), send() what was changed goes to the graphics card, all() everything has changed }: many pieces that a shader puts in their places
   HOME.SPARE          a piece of shader: float spareSize(vec3 where, float thin, float least): how much larger a piece has to be there, where others are missing
   HOME.SHOWN          another one, for what HOME.sown draws: float spareShown(where, thin, least): 0 to 1, how much of this piece is there at this distance: each of them grows
                       and shrinks by itself, or one would see them pop up while driving */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};
  HOME.SPARE = "\nfloat spareSize(vec3 where, float thin, float least) { return isOrthographic ? 1.0 : inversesqrt(clamp(thin / max(0.01, distance(cameraPosition, where)), least, 1.0)); }\n";
  const BAND = 0.25; HOME.SHOWN = "\nattribute float rank;\nfloat spareShown(vec3 where, float thin, float least) { return isOrthographic ? 1.0 : smoothstep(0.0, 1.0, (clamp(thin / max(0.01, distance(cameraPosition, where)), least, 1.0) * " + (1 + BAND).toFixed(3) + " - rank) / " + BAND.toFixed(3) + "); }\n";
  const share = function (far, thin, least) { return Math.max(least, Math.min(1, thin / Math.max(0.01, far))); };

  const made = new WeakMap();
  HOME.coarser = function (THREE, g, parts) {
    let own = made.get(g); if (!own) made.set(g, own = {}); if (own[parts] !== undefined) return own[parts]; own[parts] = null;
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, index = g.index, faces = index ? index.count : p ? p.count : 0; if (!p || g.groups.length > 1 || g.morphAttributes.position || faces < 60) return null;
    g.computeBoundingBox(); const lo = g.boundingBox.min, size = g.boundingBox.getSize(new THREE.Vector3()), step = Math.max(size.x, size.y, size.z) / parts || 1, cells = new Map(), kinds = new Map(), into = new Int32Array(p.count), first = [], cellOf = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = Math.floor((x - lo.x) / step + 0.5) + 97 * (Math.floor((y - lo.y) / step + 0.5) + 97 * Math.floor((z - lo.z) / step + 0.5)); let c = cells.get(key); if (!c) cells.set(key, c = { id: cells.size, x: 0, y: 0, z: 0, n: 0 }); c.x += x; c.y += y; c.z += z; c.n += 1;
      const side = n ? (n.getX(i) > 0.35 ? 1 : n.getX(i) < -0.35 ? 2 : 0) + 3 * (n.getY(i) > 0.35 ? 1 : n.getY(i) < -0.35 ? 2 : 0) + 9 * (n.getZ(i) > 0.35 ? 1 : n.getZ(i) < -0.35 ? 2 : 0) : 0, kind = c.id * 27 * 1024 + side * 1024 + (uv ? (Math.floor(uv.getX(i) * 8) & 31) * 32 + (Math.floor(uv.getY(i) * 8) & 31) : 0); let k = kinds.get(kind); if (k === undefined) { kinds.set(kind, k = first.length); first.push(i); cellOf.push(c); } into[i] = k;      // where a picture or an edge runs across the shape its corners stay apart
    }
    const faces_ = [], seen = new Set(); for (let i = 0; i < faces; i += 3) { const a = into[index ? index.getX(i) : i], b = into[index ? index.getX(i + 1) : i + 1], c = into[index ? index.getX(i + 2) : i + 2], x = cellOf[a].id, y = cellOf[b].id, z = cellOf[c].id; if (x === y || y === z || x === z) continue; const m = Math.min(x, y, z), key = (m === x ? [x, y, z] : m === y ? [y, z, x] : [z, x, y]).join(); if (seen.has(key)) continue; seen.add(key); faces_.push(a, b, c); }
    if (faces_.length > faces * 0.72 || faces_.length < 12) return null;
    const out = new THREE.BufferGeometry(); Object.keys(g.attributes).forEach(function (name) { const a = g.attributes[name]; if (a.isInstancedBufferAttribute) { out.setAttribute(name, a); return; } const s = a.itemSize, list = new Float32Array(first.length * s), get = ["getX", "getY", "getZ", "getW"]; first.forEach(function (i, k) { if (name === "position") { const c = cellOf[k]; list[k * 3] = c.x / c.n; list[k * 3 + 1] = c.y / c.n; list[k * 3 + 2] = c.z / c.n; } else for (let j = 0; j < s; j++) list[k * s + j] = a[get[j]](i); }); out.setAttribute(name, new THREE.BufferAttribute(list, s)); });
    out.setIndex(faces_); out.boundingSphere = g.boundingSphere ? g.boundingSphere.clone() : null; own[parts] = out; return out;
  };

  // ── Copies that do not move ──
  const PLAIN = [[16, 24], [42, 10], [95, 5]];                    // from so many times its own size away, so many parts across are enough
  const copies = function (THREE, mesh, tiles) {
    const g = mesh.geometry, faces = (g.index ? g.index.count : g.attributes.position.count) / 3, many = mesh.count, all = faces * many, about = mesh.userData, m = new THREE.Matrix4(), at = new THREE.Vector3(), world = mesh.matrixWorld.getMaxScaleOnAxis(); if (!many || all < 9000 || g.groups.length > 1) return false;
    const place = []; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, size = 0; for (let i = 0; i < many; i++) { mesh.getMatrixAt(i, m); at.setFromMatrixPosition(m).applyMatrix4(mesh.matrixWorld); place.push([at.x, at.z]); size += m.getMaxScaleOnAxis() * world / many; x0 = Math.min(x0, at.x); x1 = Math.max(x1, at.x); z0 = Math.min(z0, at.z); z1 = Math.max(z1, at.z); }
    if (!g.boundingSphere) g.computeBoundingSphere(); const r = (g.boundingSphere.radius + g.boundingSphere.center.length() * 0.5) * size, wide = x1 - x0, deep = z1 - z0, want = Math.max(1, Math.min(36, all / 5000)), side = Math.max(5, r * 2.5, Math.sqrt(Math.max(1, wide) * Math.max(1, deep) / want)), nx = Math.max(1, Math.round(wide / side)), nz = Math.max(1, Math.round(deep / side)), lists = {};
    place.forEach(function (q, i) { const c = Math.min(nx - 1, Math.floor((q[0] - x0) / (wide || 1) * nx)) + nx * Math.min(nz - 1, Math.floor((q[1] - z0) / (deep || 1) * nz)); (lists[c] = lists[c] || []).push(i); });
    const looks = [g], from = [0]; if (about.looks) about.looks.forEach(function (l) { from.push(l[0]); looks.push(l[1]); }); else if (faces > 70 && !about.thin) PLAIN.forEach(function (p) { const c = HOME.coarser(THREE, g, p[1]); if (!c) return; if (c.index.count > looks[looks.length - 1].index?.count * 0.8) return; looks.push(c); from.push(p[0] * r); });
    if (Object.keys(lists).length < 2 && looks.length < 2 && !about.thin) return false;
    const instanced = Object.keys(g.attributes).filter(function (name) { return g.attributes[name].isInstancedBufferAttribute; }); let seed = 77; const dice = function () { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    Object.keys(lists).forEach(function (c) {
      const list = lists[c]; if (about.thin) for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(dice() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
      const own = looks.map(function (look) { if (!instanced.length) return look; const o = new THREE.BufferGeometry(); o.setIndex(look.index); Object.keys(look.attributes).forEach(function (name) { const a = look.attributes[name]; if (instanced.indexOf(name) < 0) { o.setAttribute(name, a); return; } const s = a.itemSize, part = new a.array.constructor(list.length * s); list.forEach(function (i, k) { for (let j = 0; j < s; j++) part[k * s + j] = a.array[i * s + j]; }); o.setAttribute(name, new THREE.InstancedBufferAttribute(part, s, a.normalized)); }); o.boundingSphere = look.boundingSphere; return o; });
      const tile = new THREE.InstancedMesh(own[0], mesh.material, list.length), to = tile.instanceMatrix.array, was = mesh.instanceMatrix.array; list.forEach(function (i, k) { for (let j = 0; j < 16; j++) to[k * 16 + j] = was[i * 16 + j]; }); if (mesh.instanceColor) { const s = mesh.instanceColor.itemSize, part = new Float32Array(list.length * s); list.forEach(function (i, k) { for (let j = 0; j < s; j++) part[k * s + j] = mesh.instanceColor.array[i * s + j]; }); tile.instanceColor = new THREE.InstancedBufferAttribute(part, s); }
      tile.computeBoundingSphere(); tile.boundingSphere.radius += about.reach || 0.25; dress(mesh, tile); if (tile.castShadow && about.thin) { tile.onBeforeShadow = function () { tile.userData.drawn = tile.count; tile.count = list.length; }; tile.onAfterShadow = function () { tile.count = tile.userData.drawn; }; } tile.userData.keeps = own;
      const mid = tile.boundingSphere.center.clone().applyMatrix4(mesh.matrixWorld); tiles.push({ mesh: tile, looks: own, from: from, x: mid.x, y: mid.y, z: mid.z, r: tile.boundingSphere.radius * world, many: list.length, thin: about.thin || 0, least: about.least || 0.22, on: 0 });
    });
    return true;
  };
  const dress = function (mesh, tile) { tile.name = mesh.name; tile.castShadow = mesh.castShadow; tile.receiveShadow = mesh.receiveShadow; tile.renderOrder = mesh.renderOrder; if (mesh.customDepthMaterial) tile.customDepthMaterial = mesh.customDepthMaterial; tile.matrixAutoUpdate = false; tile.userData.whole = tile.userData.tile = true; tile.userData.moves = mesh.userData.moves; mesh.add(tile); tile.updateMatrixWorld(true); };

  // ── One large mesh ──
  const parts = function (THREE, mesh) {
    const g = mesh.geometry, p = g.attributes.position, index = g.index, faces = (index ? index.count : p.count) / 3; if (faces < 24000 || g.groups.length > 1 || g.drawRange.count !== Infinity || Array.isArray(mesh.material)) return false; g.computeBoundingBox();
    const b = g.boundingBox, size = b.getSize(new THREE.Vector3()), k = mesh.matrixWorld.getMaxScaleOnAxis(), side = Math.max(6 / k, Math.sqrt(size.x * size.z / Math.min(24, faces / 7000))), nx = Math.max(1, Math.round(size.x / side)), nz = Math.max(1, Math.round(size.z / side)); if (nx * nz < 2) return false;
    const lists = {}, corner = function (i) { return index ? index.getX(i) : i; }; for (let i = 0; i < faces * 3; i += 3) { const a = corner(i), b_ = corner(i + 1), c = corner(i + 2), x = (p.getX(a) + p.getX(b_) + p.getX(c)) / 3, z = (p.getZ(a) + p.getZ(b_) + p.getZ(c)) / 3, q = Math.min(nx - 1, Math.floor((x - b.min.x) / size.x * nx)) + nx * Math.min(nz - 1, Math.floor((z - b.min.z) / size.z * nz)); (lists[q] = lists[q] || []).push(a, b_, c); }
    Object.keys(lists).forEach(function (q) {
      const list = lists[q], o = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3(), few = p.count > 65535 ? Uint32Array : Uint16Array; Object.keys(g.attributes).forEach(function (name) { o.setAttribute(name, g.attributes[name]); }); o.setIndex(new THREE.BufferAttribute(new few(list), 1)); list.forEach(function (i) { box.expandByPoint(v.fromBufferAttribute(p, i)); });
      o.boundingBox = box; o.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); o.boundingSphere.radius += (mesh.userData.reach || 0.1) / k; dress(mesh, new THREE.Mesh(o, mesh.material));
    });
    return true;
  };

  // ── Copies that are moved about ──
  const PLAINER = [[26, 14], [70, 6]];
  /** Loose things: the mesh keeps the books of where each one is, and for every picture those in view are gathered from it, near ones as they are and far ones with fewer faces. */
  const follow = function (THREE, mesh) {
    const g = mesh.geometry, faces = (g.index ? g.index.count : g.attributes.position.count) / 3; if (faces * mesh.instanceMatrix.count < 6000 || g.groups.length > 1 || Array.isArray(mesh.material) || Object.keys(g.attributes).some(function (name) { return g.attributes[name].isInstancedBufferAttribute; })) return null;
    if (!g.boundingSphere) g.computeBoundingSphere(); const r = g.boundingSphere.radius + g.boundingSphere.center.length() * 0.5, looks = [g], from = [0], most = mesh.instanceMatrix.count, spot = new THREE.Vector3(); PLAINER.forEach(function (p) { const c = HOME.coarser(THREE, g, p[1]); if (c && c.index.count / 3 < (looks[looks.length - 1] === g ? faces : looks[looks.length - 1].index.count / 3) * 0.75) { looks.push(c); from.push(p[0]); } });
    const sets = looks.map(function (look) { const m = new THREE.InstancedMesh(look, mesh.material, most); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.visible = false; m.frustumCulled = false; dress(mesh, m); m.userData.moves = true; return m; }), mask = mesh.layers.mask; mesh.layers.mask = 0;
    return { mesh: mesh, sets: sets, end: function () { mesh.layers.mask = mask; sets.forEach(function (m) { mesh.remove(m); m.dispose(); }); }, step: function (eye, planes, times) {
      const from_ = mesh.instanceMatrix.array, tones = mesh.instanceColor, w = mesh.matrixWorld, flat = w.elements[0] === 1 && w.elements[5] === 1 && w.elements[10] === 1 && !w.elements[12] && !w.elements[13] && !w.elements[14], many = mesh.count; sets.forEach(function (m) { m.count = 0; if (m.material !== mesh.material) m.material = mesh.material; });
      for (let i = 0; i < many; i++) {
        const k = i * 16, a = from_[k], b = from_[k + 1], c = from_[k + 2], size = Math.sqrt(a * a + b * b + c * c), own = size * r; if (size < 0.003) continue; let x = from_[k + 12], y = from_[k + 13], z = from_[k + 14]; if (!flat) { spot.set(x, y, z).applyMatrix4(w); x = spot.x; y = spot.y; z = spot.z; }
        let out = false; for (let p = 0; p < 5; p++) { const q = planes[p]; if (q.normal.x * x + q.normal.y * y + q.normal.z * z + q.constant < -own - 0.7) { out = true; break; } } if (out) continue;
        const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, far = Math.sqrt(dx * dx + dy * dy + dz * dz) * times / own; let n = looks.length - 1; while (n > 0 && far < from[n]) n--; const m = sets[n], to = m.instanceMatrix.array, at = m.count * 16; for (let j = 0; j < 16; j++) to[at + j] = from_[k + j];
        if (tones) { if (!m.instanceColor) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.material.needsUpdate = true; } const t = m.instanceColor.array, u = m.count * 3; t[u] = tones.array[i * 3]; t[u + 1] = tones.array[i * 3 + 1]; t[u + 2] = tones.array[i * 3 + 2]; } m.count += 1;
      }
      sets.forEach(function (m) { m.visible = m.count > 0; if (!m.count) return; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; if (m.instanceColor) { m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, m.count * 3); m.instanceColor.needsUpdate = true; } });
    } };
  };

  HOME.spare = function (THREE, root, loose) {
    const tiles = [], cut = [], moving = [], view = new THREE.Frustum(), m4 = new THREE.Matrix4(), own = [], eye = new THREE.Vector3(), plain = THREE.Object3D.prototype.onBeforeRender, found = []; root.updateMatrixWorld(true);
    root.traverse(function (m) { if (m.userData.spare) own.push(m.userData.spare); if (!m.isMesh || m.isSkinnedMesh || m.isReflector || m.userData.whole || m.onBeforeRender !== plain || m.geometry.isInstancedBufferGeometry || !m.frustumCulled && m.userData.reach === undefined && !(m.isInstancedMesh && m.instanceMatrix.usage === THREE.DynamicDrawUsage)) return; found.push(m); });
    found.forEach(function (m) {
      if (m.isInstancedMesh && m.instanceMatrix.usage === THREE.DynamicDrawUsage) { const f = follow(THREE, m); if (f) moving.push(f); return; }
      const before = m.children.length; if (m.isInstancedMesh ? m.instanceMatrix.usage === THREE.DynamicDrawUsage || !copies(THREE, m, tiles) : !parts(THREE, m)) return;
      cut.push({ mesh: m, tiles: m.children.slice(before), version: m.isInstancedMesh ? m.instanceMatrix.version : 0, many: m.count, tones: m.instanceColor ? m.instanceColor.version : 0, look: m.material, mask: m.layers.mask }); m.layers.mask = 0;      // it draws itself no more, only its plots
    });
    (loose || []).forEach(function (group) { group.updateMatrixWorld(true); group.children.slice().forEach(function (m) { if (m.isInstancedMesh && !m.userData.whole) { const f = follow(THREE, m); if (f) moving.push(f); } }); });
    return { count: cut.length, tiles: tiles, cut: cut, moving: moving, step: function (camera, simple) {
      const times = simple || 1;                                  // simple: as if all were so many times further away (what is only seen in a floor that shines)
      camera.updateMatrixWorld(); eye.setFromMatrixPosition(camera.matrixWorld);
      for (let n = 0; n < tiles.length; n++) {
        const t = tiles[n], dx = t.x - eye.x, dy = t.y - eye.y, dz = t.z - eye.z, far = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - t.r * 0.8) * times;
        if (t.thin) t.mesh.count = Math.max(1, Math.ceil(t.many * share(far, t.thin, t.least)));
        if (t.looks.length > 1) { let k = t.looks.length - 1; while (k > 0 && far < t.from[k] * (t.on >= k ? 0.93 : 1)) k--; if (k !== t.on) { t.on = k; t.mesh.geometry = t.looks[k]; } }
      }
      for (let n = 0; n < own.length; n++) own[n](eye, times);
      if (!simple) { view.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); for (let n = 0; n < moving.length; n++) moving[n].step(eye, view.planes, times); }
      for (let n = cut.length - 1; n >= 0; n--) {                 // something was moved after all, or got another look
        const c = cut[n], m = c.mesh; if (m.isInstancedMesh && (m.instanceMatrix.version !== c.version || m.count !== c.many || m.instanceColor && m.instanceColor.version !== c.tones)) { m.layers.mask = c.mask; c.tiles.forEach(function (t) { m.remove(t); t.dispose(); t.userData.keeps.forEach(function (look) { look.dispose(); }); }); cut.splice(n, 1); for (let k = tiles.length - 1; k >= 0; k--) if (c.tiles.indexOf(tiles[k].mesh) >= 0) tiles.splice(k, 1); const f = follow(THREE, m); if (f) moving.push(f); console.debug("[TikNova] moves after all, so it is drawn as a whole:", m.name || m.geometry.type, m.count); continue; }
        if (m.material !== c.look) { c.look = m.material; c.tiles.forEach(function (t) { t.material = m.material; }); }
      }
    } };
  };

  // ── Pieces that a shader puts in their places ──
  HOME.plots = function (THREE, o) {
    const side = o.side || 6.5, nx = Math.max(1, Math.round(o.width / side)), nz = Math.max(1, Math.round(o.depth / side)), lists = [], order = new Int32Array(o.count), list = []; let k = 0;
    for (let n = 0; n < o.count; n++) { const p = o.at(n), c = Math.max(0, Math.min(nx - 1, Math.floor((p[0] / o.width + 0.5) * nx))) + nx * Math.max(0, Math.min(nz - 1, Math.floor((p[1] / o.depth + 0.5) * nz))); (lists[c] = lists[c] || []).push(n); }
    lists.forEach(function (mine) { if (o.first) mine.sort(function (a, b) { return o.first(a) - o.first(b); }); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const from = k; mine.forEach(function (n) { const p = o.at(n); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); order[k++] = n; }); list.push({ from: from, many: mine.length, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 }); });
    return { order: order, list: list };
  };
  HOME.sown = function (THREE, o) {
    const group = new THREE.Group(), names = Object.keys(o.has), stores = {}, moving = names.filter(function (name) { return o.has[name][2]; }), list = o.plots.list, plotOf = moving.length ? new Uint16Array(o.plots.order.length) : null, lo = new Int32Array(list.length).fill(1e9), hi = new Int32Array(list.length).fill(-1), touched = [], high = o.high || 1, low = o.low || 0;
    names.forEach(function (name) { const h = o.has[name], store = new THREE.InstancedInterleavedBuffer(h[0], h[1], 1); if (h[2]) store.setUsage(THREE.DynamicDrawUsage); stores[name] = store; });
    if (o.thin) { const rank = new Float32Array(o.plots.order.length); list.forEach(function (p) { for (let i = 0; i < p.many; i++) rank[p.from + i] = i / p.many; }); stores.rank = new THREE.InstancedInterleavedBuffer(rank, 1, 1); }      // the how many-th of its plot it is
    const tiles = list.map(function (p, n) {
      if (plotOf) plotOf.fill(n, p.from, p.from + p.many);
      const looks = o.looks.map(function (one) { const g = new THREE.InstancedBufferGeometry(); g.setIndex(one.index); Object.keys(one.attributes).forEach(function (name) { g.setAttribute(name, one.attributes[name]); }); names.forEach(function (name) { g.setAttribute(name, new THREE.InterleavedBufferAttribute(stores[name], o.has[name][1], p.from * o.has[name][1])); }); if (stores.rank) g.setAttribute("rank", new THREE.InterleavedBufferAttribute(stores.rank, 1, p.from)); g.instanceCount = p.many; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(p.x, (low + high) / 2, p.z), Math.hypot(p.r + (o.reach || 1.2), (high - low) / 2)); return g; });      // all plots look into the same store, each from its own place on
      const mesh = new THREE.Mesh(looks[0], o.look); mesh.receiveShadow = true; mesh.castShadow = !!o.shadow; if (o.depth) mesh.customDepthMaterial = o.depth; mesh.userData.whole = true; mesh.userData.keeps = looks; mesh.matrixAutoUpdate = false; group.add(mesh); return { mesh: mesh, looks: looks, p: p, on: 0, wide: p.r, top: 0 };      // wide, top: how far what belongs to this plot lies from its middle, and how high: the robot pushes things out of it
    });
    group.userData.spare = function (eye, times) {
      for (let n = 0; n < tiles.length; n++) {
        const t = tiles[n], dx = t.p.x - eye.x, dz = t.p.z - eye.z, flat = Math.sqrt(dx * dx + dz * dz), far = Math.max(0, Math.sqrt(dx * dx + dz * dz + eye.y * eye.y) - t.p.r * 0.8) * times; let k = t.looks.length - 1; while (k > 0 && far < o.from[k] * (t.on >= k ? 0.93 : 1)) k--; if (k !== t.on) { t.on = k; t.mesh.geometry = t.looks[k]; }
        t.looks[k].instanceCount = o.thin ? Math.max(1, Math.min(t.p.many, Math.ceil(t.p.many * (1 + BAND) * share(Math.hypot(Math.max(0, flat - t.wide), Math.max(0, eye.y - t.top)) * times, o.thin, o.least || 0.3)))) : t.p.many;
      }
    };
    return { group: group, tiles: tiles, count: o.plots.order.length,
      changed: function (n, x, y, z) {
        const p = plotOf[n]; if (hi[p] < 0) touched.push(p); if (n < lo[p]) lo[p] = n; if (n > hi[p]) hi[p] = n; if (x === undefined) return;
        const t = tiles[p], dx = x - t.p.x, dz = z - t.p.z, d = dx * dx + dz * dz; if (d <= t.wide * t.wide && y <= t.top) return; t.wide = Math.max(t.wide, Math.sqrt(d)); t.top = Math.max(t.top, y);
        const round = Math.hypot(t.wide + (o.reach || 1.2), Math.max((high - low) / 2, t.top + 0.3 - (low + high) / 2)); t.looks.forEach(function (g) { if (round > g.boundingSphere.radius) g.boundingSphere.radius = round; });
      },
      send: function () { if (!touched.length) return; moving.forEach(function (name) { const s = stores[name], w = o.has[name][1]; s.clearUpdateRanges(); touched.forEach(function (p) { s.addUpdateRange(lo[p] * w, (hi[p] - lo[p] + 1) * w); }); s.needsUpdate = true; }); touched.forEach(function (p) { lo[p] = 1e9; hi[p] = -1; }); touched.length = 0; },
      all: function () { moving.forEach(function (name) { stores[name].clearUpdateRanges(); stores[name].needsUpdate = true; }); touched.forEach(function (p) { lo[p] = 1e9; hi[p] = -1; }); touched.length = 0; } };
  };
})();
