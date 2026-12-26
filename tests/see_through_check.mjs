/* Nothing that should be solid may be see-through: node tests/see_through_check.mjs [names].
   A can without a lid whose material is drawn from one side only (FrontSide) has no inside: whoever looks into it from above looks through its wall at the floor
   behind it. This check builds every place of VacuumAdventure and every deck of Station Shine the way the game does, without a picture, and looks at it on a fine
   grid: from straight above, and downwards at an angle from four sides. In every cell the nearest surface counts, whichever way it faces. If that surface shows
   its back and is drawn from its front only, the game leaves it out there: a hole. What rolls about, what gifts bring and what the robot wears is looked at by itself.

   What is no hole, by rule and not by name:
     where nobody can look from: the camera stays within the place (HOME.eye holds it 0.7 from the walls), about five metres above the ground, a metre away from
       everything, and never in the middle of something that is solid, that it looks around (site.low), or that is as narrow as a barrel; from straight above it stands
       as high as the place says (above, or high; clip is where it is cut open). So the walls and the roof of a room, which are open towards the outside, are never
       seen from behind; and what is fixed to a wall higher up than the camera behind the robot (ledges, ribs of a vault, beams) has its open back to that wall
     what is meant to let light through: glass, water, beams, veils, anything drawn additively, leaves cut out of a picture
     what has something else right behind it (less than DEEP), and a patch smaller than about four by four centimetres
     what is drawn from its back on purpose (BackSide: a sky, a black outline); hair, feathers and stalks: thin blades by the hundred
     a body that is turned inside out and stands beyond the wall: a niche, a fireplace, a window one looks into

   names: only these places; "free": only what is not sold; "shine": all decks, "shine:cargo": one of them; "robot": the robot in everything it wears
   -v: how long each took and how fine the grid was; -a: every spot, not only the largest of each thing
   A hole is named with the place, the spot (x, height, z), its size, the material, and the lines in which its shape was made, the innermost first. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as C from "cannon-es";
import * as tools from "three/addons/utils/BufferGeometryUtils.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), read = (file) => fs.readFileSync(path.join(root, file), "utf8"), said = process.argv.slice(2), words = said.filter((word) => !word.startsWith("-")), loud = said.includes("-v"), every = said.includes("-a");
const wordy = console.warn; console.warn = (...given) => { if (!/already non-indexed/.test(given[0])) wordy(...given); };      // three.js says that of some places, and it is nothing
const CELL = 0.02, MOST = 9e6, LEAST = 0.045, DEEP = 0.04, EYE = 5, CLOSE = 1, ROOM = 0.7, SHELL = 1.5, BLADE = 8, NARROW = 4, NEXT = 0.5, LOW = 0.5, INWARD = "is turned inside out", TAU = Math.PI * 2;      // CELL: the grid, coarser in a place with more than MOST cells; LEAST: how wide a hole has to be both ways; CLOSE: nearer than that nothing comes to the camera; SHELL: how far ledges, ribs and beams stand out from a wall; BLADE: how many faces a feather has at most; NARROW: no camera gets into anything narrower than that, nor nearer to its side than NEXT; LOW: how near to the ground it comes
let clock = 1000, seed = 1, failed = 0;
performance.now = () => clock;
Math.random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };      // the same dice in every run

// ── Where a shape was made ───────────────────────────────────────────────────────────────────────────────────────────────────
/* Every shape and every material of three.js passes through here when it is constructed, and the way there is written down. A copy keeps the way of what it was copied
   from; a shape that was put together from others knows of each of its faces which one it came from: [[how many faces, { shape, way }], ...]. */
Error.stackTraceLimit = 24;
const BORN = Symbol("born"), FACES = Symbol("faces"), PLAIN = Symbol("plain");      // kept on the shape itself: a WeakMap with this many entries keeps the garbage collector busy for minutes
class Written extends THREE.EventDispatcher { constructor() { super(); const way = {}; Error.captureStackTrace(way, Written); this[BORN] = { shape: this, way }; } }
Object.setPrototypeOf(THREE.BufferGeometry, Written); Object.setPrototypeOf(THREE.Material, Written);
const many = (g) => Math.floor((g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3), from = (g) => g[FACES] || [[Infinity, g[BORN]]];
for (const name of ["copy", "toNonIndexed"]) { const was = THREE.BufferGeometry.prototype[name]; THREE.BufferGeometry.prototype[name] = function (...given) { const out = was.apply(this, given); if (name === "copy") this[FACES] = from(given[0]); else out[FACES] = from(this); return out; }; }
const geometry = { ...tools, mergeGeometries: (list, groups) => { const out = tools.mergeGeometries(list, groups); if (out) out[FACES] = list.flatMap((g) => { let left = many(g); return from(g).map(([n, one]) => { const take = Math.min(n, left); left -= take; return [take, one]; }).filter(([n]) => n); }); return out; } };
/** The lines of the project a way led through, the innermost first. */
const lines = (one, most = 5) => one.file ? [one.file] : [...String(one.way.stack).matchAll(/((?:static|paid)\/[^\s():]+):(\d+):(\d+)/g)].map((m) => m[1] + ":" + m[2] + ":" + m[3]).slice(0, most);
/** What is wrong with a shape: its faces look inwards, it is flat and has only one side, or it is a skin that is open somewhere. (By the room it takes up, counted from its middle.) */
const flaw = (one) => {
  const p = one.shape.attributes.position, ix = one.shape.index, all = p ? many(one.shape) : 0, [a, b, c, mid, sum] = Array.from({ length: 5 }, () => new THREE.Vector3()); let size = 0, room = 0; if (!all) return "is seen from behind";
  for (let i = 0; i < all * 3; i++) { sum.add(a.fromBufferAttribute(p, ix ? ix.getX(i) : i)); } mid.copy(sum).divideScalar(all * 3);
  for (let i = 0; i < all * 3; i += 3) { [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).sub(mid)); const n = b.clone().sub(a).cross(c.clone().sub(a)); size += n.length() / 2; room += a.dot(n) / 6; }
  const share = room / Math.pow(size || 1, 1.5); return share < -0.002 ? INWARD : share < 0.002 ? "has no back" : "is open";
};
const kind = (one) => { const g = one.shape, p = g.parameters || {}; return (g.type || "BufferGeometry").replace("BufferGeometry", "a shape of its own").replace("Geometry", "") + (p.openEnded ? " (openEnded)" : ""); };

// ── The grid ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const GONE = 0, FRONT = 1, BOTH = 2, BACK = 3, VEIL = 4;      // how a material is drawn; VEIL: a picture that may have clear parts, it hides what is behind it but is no hole itself
const sort = (m) => {
  if (!m || m.visible === false || m.colorWrite === false || m.blending !== THREE.NormalBlending && m.blending !== THREE.NoBlending || m.alphaTest > 0 || m.alphaHash || m.wireframe || m.transmission > 0.2) return GONE;
  if (m.transparent) return m.isShaderMaterial || m.opacity < 0.75 || m.alphaMap ? GONE : m.map ? VEIL : m.side === THREE.DoubleSide ? BOTH : m.side === THREE.BackSide ? BACK : FRONT;
  return m.side === THREE.DoubleSide ? BOTH : m.side === THREE.BackSide ? BACK : FRONT;
};
/** A shape as plain numbers: its corners, its faces, and which of the shapes it was made from each face belongs to. */
const plain = (mesh) => {
  const g = mesh.geometry, p = g.attributes.position, had = g[PLAIN]; if (had && !mesh.isSkinnedMesh) return had;
  const at = new Float32Array(p.count * 3), v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v); else v.fromBufferAttribute(p, i); at[i * 3] = v.x; at[i * 3 + 1] = v.y; at[i * 3 + 2] = v.z; }
  const ix = g.index, all = many(g), index = new Uint32Array(all * 3), whose = new Uint32Array(all), makers = []; for (let i = 0; i < all * 3; i++) index[i] = ix ? ix.getX(i) : i;
  let n = 0; const seen = new Map(); for (const [count, one] of from(g)) { if (!seen.has(one)) { seen.set(one, makers.length); makers.push(one); } const last = Math.min(all, n + count); whose.fill(seen.get(one), n, last); n = last; }
  let far = 0; const mid = new THREE.Vector3(); new THREE.Box3().setFromArray(at).getCenter(mid); for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(at[i * 3] - mid.x, at[i * 3 + 1] - mid.y, at[i * 3 + 2] - mid.z));
  const made = { at, index, whose, makers, mid, far, x: new Float64Array(p.count), y: new Float64Array(p.count), z: new Float64Array(p.count) }; if (!mesh.isSkinnedMesh) g[PLAIN] = made; return made;
};
/** Everything one sees of a scene, as [mesh, its shape, [[first face, last face, material, sort], ...]]. leave: what is looked at by itself. */
const gather = (scene, leave = new Set()) => {
  const out = []; scene.updateMatrixWorld(true);
  const walk = (part) => {
    if (part.visible === false || leave.has(part)) return;
    if (part.isMesh && part.geometry.attributes.position && !part.geometry.isInstancedBufferGeometry && !(part.isInstancedMesh && !part.count)) {
      const g = part.geometry, looks = Array.isArray(part.material) ? part.material : null, all = many(g), first = Math.floor(g.drawRange.start / 3), last = Math.min(all, first + Math.floor(g.drawRange.count / 3)), runs = (looks ? g.groups.map((r) => [Math.max(first, r.start / 3), Math.min(last, (r.start + r.count) / 3), looks[r.materialIndex]]) : [[first, last, part.material]]).map((r) => [...r, sort(r[2])]).filter((r) => r[1] > r[0] && r[3] !== GONE);
      if (runs.length) out.push([part, plain(part), runs]);
    }
    part.children.forEach(walk);
  };
  walk(scene); return out;
};
let room = 0, near, gap, by, which, start, inside, within;      // for each cell: how far the nearest surface that is drawn is, how far the nearest one that is left out, whose that is and which of its faces, from where on one looks, how often a body is entered before that, and whether the eye is in the middle of something solid
const grow = (n) => { if (n <= room) return; room = n; near = new Float32Array(n); gap = new Float32Array(n); by = new Int32Array(n); which = new Uint32Array(n); start = new Float32Array(n); inside = new Int16Array(n); within = new Uint8Array(n); };
/** What one body leaves out, before it is known whether the eye is inside it: which cells, how far, which of its faces; and the cells in which it reaches behind the eye. */
const left = { many: 0, cell: new Uint32Array(1 << 16), far: new Float32Array(1 << 16), face: new Uint32Array(1 << 16), whom: new Uint32Array(1 << 16), behind: 0, back: new Uint32Array(1 << 16) };
const longer = (name) => { const was = left[name]; left[name] = new was.constructor(was.length * 2); left[name].set(was); };
/** The corners of a shape as the grid has them. m: twelve numbers, a row each for right, up and away. */
const seat = (at, X, Y, Z, m) => { for (let i = 0, k = 0; i < X.length; i++, k += 3) { const x = at[k], y = at[k + 1], z = at[k + 2]; X[i] = m[0] * x + m[1] * y + m[2] * z + m[3]; Y[i] = m[4] * x + m[5] * y + m[6] * z + m[7]; Z[i] = m[8] * x + m[9] * y + m[10] * z + m[11]; } };
/** One row of cells of one face. how: 0 it is drawn, 1 it is left out; into: +1 its front, -1 its back, 0 it says nothing about being inside. */
const row = (q, end, z, step, how, into, f, near, gap, start, inside) => {
  for (; q < end; q++, z += step) {
    if (z < start[q]) { if (into) { if (!inside[q]) { if (left.behind === left.back.length) longer("back"); left.back[left.behind++] = q; } inside[q] += into; } continue; }
    if (!how) { if (z < near[q]) near[q] = z; continue; }
    if (z >= gap[q]) continue;
    if (left.many === left.cell.length) { longer("cell"); longer("far"); longer("face"); longer("whom"); } left.cell[left.many] = q; left.far[left.many] = z; left.face[left.many++] = f;
  }
};
/** All faces of one body with one material. sort: how that is drawn; flip: its faces are turned round. */
const cover = (index, X, Y, Z, first, last, sort, flip, nx, ny, near, gap, start, inside) => {
  for (let f = first; f < last; f++) {
    let a = index[f * 3], b = index[f * 3 + 1], c = index[f * 3 + 2]; const area = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]); if (!(area > 1e-9 || area < -1e-9)) continue;
    const front = area > 0 !== flip, seen = sort === BOTH || sort === VEIL || (sort === FRONT ? front : !front); if (!seen && sort === BACK) continue;
    if (Y[a] > Y[b]) { const t = a; a = b; b = t; } if (Y[b] > Y[c]) { const t = b; b = c; c = t; } if (Y[a] > Y[b]) { const t = a; a = b; b = t; }
    const j0 = Math.max(0, Math.ceil(Y[a] - 0.5)), j1 = Math.min(ny, Math.ceil(Y[c] - 0.5)); if (j0 >= j1) continue;
    const xa = X[a], ya = Y[a], za = Z[a], xb = X[b], yb = Y[b], xc = X[c], yc = Y[c], det = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya), dx = ((Z[b] - za) * (yc - ya) - (Z[c] - za) * (yb - ya)) / det, dy = ((Z[c] - za) * (xb - xa) - (Z[b] - za) * (xc - xa)) / det;
    for (let j = j0; j < j1; j++) {
      const y = j + 0.5, long = xa + (xc - xa) * (y - ya) / (yc - ya), short = y < yb ? xa + (xb - xa) * (y - ya) / (yb - ya) : xb + (xc - xb) * (y - yb) / (yc - yb);
      const i0 = Math.max(0, Math.ceil(Math.min(long, short) - 0.5)), i1 = Math.min(nx, Math.ceil(Math.max(long, short) - 0.5)); if (i0 < i1) row(j * nx + i0, j * nx + i1, za + dx * (i0 + 0.5 - xa) + dy * (y - ya), dx, seen ? 0 : 1, sort === VEIL ? 0 : front ? 1 : -1, f, near, gap, start, inside);
    }
  }
};
/** The cells that hold together with cell q and belong to the same shape, taken out of the grid. */
const patch = (q, id, nx, ny, by) => {
  const todo = [q], out = [], next = (o, there) => { if (there && by[o] === id) { by[o] = -2; todo.push(o); } }; by[q] = -2;
  while (todo.length) { const q = todo.pop(), a = q % nx; out.push(q); next(q - 1, a > 0); next(q + 1, a + 1 < nx); next(q - nx, q >= nx); next(q + nx, q + nx < nx * ny); }
  return out;
};
/** Of those cells the largest part whose faces hang together, corner to corner: hairs, blades and stalks that only lie side by side are no wall that is missing. */
const piece = (cells, s) => {
  const faces = new Map(), at = new Map(), up = (f) => { let top = f; while (faces.get(top) !== top) top = faces.get(top); while (f !== top) { const next = faces.get(f); faces.set(f, top); f = next; } return top; }; for (const q of cells) faces.set(which[q], which[q]);
  for (const f of faces.keys()) for (let c = 0; c < 3; c++) { const i = s.index[f * 3 + c] * 3, key = Math.round(s.at[i] * 2000) + "," + Math.round(s.at[i + 1] * 2000) + "," + Math.round(s.at[i + 2] * 2000), had = at.get(key); if (had === undefined) at.set(key, f); else { const a = up(had), b = up(f); if (a !== b) faces.set(a, b); } }
  const parts = new Map(); for (const q of cells) { const f = up(which[q]); if (!parts.has(f)) parts.set(f, []); parts.get(f).push(q); } return [...parts.values()].sort((a, b) => b.length - a.length)[0];
};
/** Is that one feather, leaf or blade of hundreds: a few faces that hang together with nothing else? */
const blade = (cells, s) => {
  const mine = new Set(), corners = []; for (const q of cells) mine.add(which[q]); if (mine.size > BLADE || s.index.length < 3000) return false;
  const near_ = (i) => { for (let k = 0; k < corners.length; k += 3) if (Math.abs(corners[k] - s.at[i]) < 1e-4 && Math.abs(corners[k + 1] - s.at[i + 1]) < 1e-4 && Math.abs(corners[k + 2] - s.at[i + 2]) < 1e-4) return true; return false; }, add = (f) => { for (let c = 0; c < 3; c++) { const i = s.index[f * 3 + c] * 3; if (!near_(i)) corners.push(s.at[i], s.at[i + 1], s.at[i + 2]); } };
  mine.forEach(add); for (let more = true; more;) { more = false; for (let k = 0; k < s.index.length; k++) { const f = Math.floor(k / 3); if (!mine.has(f) && near_(s.index[k] * 3)) { mine.add(f); add(f); more = true; if (mine.size > BLADE) return false; } } }
  return true;
};
/** Is the eye in the middle of something as narrow as a barrel, or right at its side, and only therefore sees its wall from inside? m: where the body stands; what was made in the same lines counts as one thing. */
const amid = (s, maker, m, eye, at) => {
  const box = new THREE.Box3(), v = new THREE.Vector3(), way = lines(maker).join(), same = s.makers.map((one) => one === maker || lines(one).join() === way); if (eye.distanceTo(at) > NARROW) return false;
  for (let k = 0; k < s.index.length; k++) if (same[s.whose[Math.floor(k / 3)]] && Math.hypot(v.fromArray(s.at, s.index[k] * 3).applyMatrix4(m).x - at.x, v.z - at.z) < NARROW) box.expandByPoint(v);
  return box.expandByScalar(NEXT).containsPoint(eye);
};
const square = (q, id, k, nx, by) => { for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) if (by[q + b * nx + a] !== id) return false; return true; };
/** One look at what was gathered: way, the direction one looks in; box: [least, most] of what can be seen; begin(x, y, z of a point on the ray, the ray) → how far along the ray the eye is;
    land: how high the ground is that hides what is below it, where the scene has none of its own. → the holes */
const look = (all, way, box, begin, finest, name, land) => {
  const d = new THREE.Vector3(...way).normalize(), r = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(r, d);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const x of [box[0].x, box[1].x]) for (const y of [box[0].y, box[1].y]) for (const z of [box[0].z, box[1].z]) { const a = r.x * x + r.y * y + r.z * z, b = u.x * x + u.y * y + u.z * z; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
  const cell = Math.max(finest, Math.sqrt((x1 - x0) * (y1 - y0) / MOST)); x0 -= cell * 2; y0 -= cell * 2; const nx = Math.ceil((x1 - x0) / cell) + 2, ny = Math.ceil((y1 - y0) / cell) + 2, cells = nx * ny, T = 8; grow(cells);
  near.fill(Infinity, 0, cells); gap.fill(Infinity, 0, cells); by.fill(-1, 0, cells); within.fill(0, 0, cells); if (!begin) start.fill(-Infinity, 0, cells);
  if (land !== undefined && d.y < 0) for (let j = 0; j < ny; j++) near.fill((land - u.y * (y0 + (j + 0.5) * cell)) / d.y, j * nx, j * nx + nx);
  if (begin) for (let j = 0; j < ny; j += T) for (let i = 0; i < nx; i += T) { const a = x0 + Math.min(nx, i + T / 2) * cell, b = y0 + Math.min(ny, j + T / 2) * cell, s = begin(r.x * a + u.x * b, r.y * a + u.y * b, r.z * a + u.z * b, d); for (let k = j; k < Math.min(ny, j + T); k++) start.fill(s, k * nx + i, k * nx + Math.min(nx, i + T)); }
  const owners = [], m = new THREE.Matrix4(), one = new THREE.Matrix4(), mid = new THREE.Vector3(), to = new Float64Array(12);
  for (const [mesh, s, runs] of all) for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
    m.copy(mesh.matrixWorld); if (mesh.isInstancedMesh) { mesh.getMatrixAt(n, one); m.multiply(one); }
    const e = m.elements, big = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10])) * s.far; if (!(big * 2 > LEAST * 0.7)) continue;      // too small to hide anything, or gone
    mid.copy(s.mid).applyMatrix4(m); const mx = (mid.dot(r) - x0) / cell, my = (mid.dot(u) - y0) / cell, wide = big / cell; if (mx + wide < 0 || my + wide < 0 || mx - wide > nx || my - wide > ny) continue;
    [[r, 1 / cell, x0], [u, 1 / cell, y0], [d, 1, 0]].forEach(([q, by_, off], k) => { for (let c = 0; c < 3; c++) to[k * 4 + c] = (q.x * e[c * 4] + q.y * e[c * 4 + 1] + q.z * e[c * 4 + 2]) * by_; to[k * 4 + 3] = (q.x * e[12] + q.y * e[13] + q.z * e[14] - off) * by_; }); seat(s.at, s.x, s.y, s.z, to);
    const flip = mesh.matrixWorld.determinant() < 0, mine = new Map(); left.many = left.behind = 0;      // three.js turns the faces round for a mirrored mesh, but not for a mirrored copy within an InstancedMesh
    for (const [first, last, material, sort] of runs) {
      const was = left.many; cover(s.index, s.x, s.y, s.z, first, last, sort, flip, nx, ny, near, gap, start, inside);
      for (let k = was; k < left.many; k++) { const maker = s.makers[s.whose[left.face[k]]]; let id = mine.get(maker); if (id === undefined) { mine.set(maker, id = owners.length); owners.push({ mesh, n, maker, material, s, m: m.clone() }); } left.whom[k] = id; }
    }
    for (let k = 0; k < left.many; k++) { const q = left.cell[k]; if (inside[q] > 0) within[q] = 1; else if (left.far[k] < gap[q] && left.far[k] >= start[q] + CLOSE) { gap[q] = left.far[k]; by[q] = left.whom[k]; which[q] = left.face[k]; } }      // entered before, and left only now: the eye would be in the middle of it, and no camera stands in there
    for (let k = 0; k < left.behind; k++) inside[left.back[k]] = 0;
  }
  // What is left out counts where nothing drawn lies before it or right behind it. A hole is what holds together and has room for a square of LEAST.
  for (let q = 0; q < cells; q++) if (by[q] >= 0 && (within[q] || !(gap[q] < near[q] - DEEP))) by[q] = -1;
  const k = Math.max(2, Math.ceil(LEAST / cell)), holes = [];
  for (let j = 0; j + k <= ny; j++) for (let i = 0; i + k <= nx; i++) {
    const id = by[j * nx + i]; if (id < 0 || !square(j * nx + i, id, k, nx, by)) continue;
    const cells_ = piece(patch(j * nx + i, id, nx, ny, by), owners[id].s), mine = new Set(cells_); if (!cells_.some((q) => { for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) if (!mine.has(q + b * nx + a)) return false; return true; }) || blade(cells_, owners[id].s)) continue;
    let sx = 0, sy = 0, sz = 0, a0 = nx, a1 = 0, b0 = ny, b1 = 0; for (const q of cells_) { const a = q % nx, b = (q - a) / nx; sx += a; sy += b; sz += gap[q]; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const count = cells_.length, a = x0 + (sx / count + 0.5) * cell, b = y0 + (sy / count + 0.5) * cell, z = sz / count, { s, m, ...who } = owners[id], at = new THREE.Vector3().addScaledVector(r, a).addScaledVector(u, b).addScaledVector(d, z), from = start[cells_[count >> 1]]; if (begin && amid(s, who.maker, m, at.clone().addScaledVector(d, from - z), at)) continue;
    holes.push({ ...who, from: name, wide: (a1 - a0 + 1) * cell, high: (b1 - b0 + 1) * cell, area: count * cell * cell, at });
  }
  return { holes, cell, cells };
};
const DOWN = 35 * Math.PI / 180, ASIDE = 0.44;      // the four sides are turned a little, so that one looks along no wall
const FOUR = [0, 1, 2, 3].map((n) => { const a = ASIDE + n * TAU / 4; return ["from the side", [Math.sin(a) * Math.cos(DOWN), -Math.sin(DOWN), Math.cos(a) * Math.cos(DOWN)]]; }), VIEWS = [["from above", [0, -1, 0]], ...FOUR];
const ROUND = [...VIEWS, ["from below", [0, 1, 0]], ...FOUR.map(([, w]) => ["from below", [w[0], -w[1], w[2]]]), ...[0, 1, 2, 3].map((n) => { const a = ASIDE / 2 + n * TAU / 4; return ["from the side", [Math.sin(a), 0, Math.cos(a)]]; })];
/** A whole place, from where its camera can be. place: { width, depth, ground?, edge?, above?, high?, clip?, low?: what the camera looks around, as HOME.eye has it } */
const survey = (scene, place, leave) => {
  const all = gather(scene, leave), W = place.width / 2 - ROOM, D = place.depth / 2 - ROOM, ground = place.ground || (() => 0), edge = place.edge, tall = (place.low || []).filter((b) => b.y1 > EYE - 2), found = [], land = (x, z) => { const y = ground(Math.max(-W, Math.min(W, x)), Math.max(-D, Math.min(D, z))); return Number.isFinite(y) ? y : 0; };
  const mid = new THREE.Vector3(), outside = (mesh) => !mesh.isInstancedMesh && (mid.copy(plain(mesh).mid).applyMatrix4(mesh.matrixWorld), wall(mid.x, mid.z) < 0);
  const wall = (x, z) => Math.min(W + ROOM - Math.abs(x), D + ROOM - Math.abs(z), edge ? edge(x, z) : 99), top = Math.min(place.above || place.high || 15, 15, place.clip || 99); let cell = 0;
  const begin = (x, y, z, d) => {
    if (d.y < -0.99) return Math.abs(x) > W + ROOM || Math.abs(z) > D + ROOM || edge && edge(x, z) < 0 ? Infinity : (top - y) / d.y;
    const flat = -y / d.y, low = land(x + d.x * flat, z + d.z * flat); let s = (low + EYE - y) / d.y, e = (low - 1 - y) / d.y;
    for (const [p, v, far] of [[x, d.x, W], [z, d.z, D]]) { if (Math.abs(v) < 1e-6) { if (Math.abs(p) > far) return Infinity; continue; } const a = (-far - p) / v, b = (far - p) / v; s = Math.max(s, Math.min(a, b)); e = Math.min(e, Math.max(a, b)); }
    while (s < e && (edge && edge(x + d.x * s, z + d.z * s) < ROOM || tall.some((b) => { const a = x + d.x * s - b.x, c = z + d.z * s - b.z, h = y + d.y * s; return h > b.y0 && h < b.y1 + 0.2 && Math.abs(a * b.cos - c * b.sin) < b.hx + 0.25 && Math.abs(a * b.sin + c * b.cos) < b.hz + 0.25; }))) s += 0.2;
    return s < e && y + d.y * s > land(x + d.x * s, z + d.z * s) + LOW ? s : Infinity;      // and never under the ground
  };
  const box = [new THREE.Vector3(-W - ROOM, 0, -D - ROOM), new THREE.Vector3(W + ROOM, 0, D + ROOM)];
  for (const [name, way] of VIEWS) { const got = look(all, way, box, begin, CELL, name, place.land); found.push(...got.holes.filter((hole) => !(hole.at.y > land(hole.at.x, hole.at.z) + EYE && wall(hole.at.x, hole.at.z) < SHELL) && !(outside(hole.mesh) && flaw(hole.maker) === INWARD))); cell = Math.max(cell, got.cell); }
  return { found, cell, parts: all.length };
};
/** One thing by itself: from the five directions, or from all round if it can roll about. */
const turn = (item, all_round, finest = CELL / 2) => {
  const all = gather(item), found = [], box = new THREE.Box3(), v = new THREE.Vector3(), m = new THREE.Matrix4(); if (!all.length) return found;
  for (const [mesh, s] of all) for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) { m.copy(mesh.matrixWorld); if (mesh.isInstancedMesh) { const one = new THREE.Matrix4(); mesh.getMatrixAt(n, one); m.multiply(one); } for (let i = 0; i < s.at.length; i += 3) box.expandByPoint(v.fromArray(s.at, i).applyMatrix4(m)); }
  for (const [name, way] of all_round ? ROUND : VIEWS) found.push(...look(all, way, [box.min, box.max], null, finest, name).holes);
  return found;
};
/** What was found, one line for every thing that was made in the same way. */
const told = (what, found) => {
  const things = new Map();
  for (const hole of found) { const way = lines(hole.maker), key = way.join(" < ") + "|" + (hole.material.name || "") + (hole.what || ""), one = things.get(key) || { way, spots: new Set(), views: new Map(), best: hole, all: [] }; things.set(key, one); one.spots.add(hole.mesh.uuid + ":" + hole.n + ":" + Math.round(hole.at.x / 0.6) + "," + Math.round(hole.at.y / 0.6) + "," + Math.round(hole.at.z / 0.6)); one.all.push(hole); one.views.set(hole.from, (one.views.get(hole.from) || 0) + hole.area); if (hole.area > one.best.area) one.best = hole; }
  const n = (v) => v.toFixed(2);
  return [...things.values()].sort((a, b) => b.best.area - a.best.area).map((one) => {
    const h = one.best, colour = h.material.color ? " #" + h.material.color.getHexString() : "", spot = (o) => o.at.toArray().map((v) => v.toFixed(1)).join(" ");
    return what + (h.what ? ", " + h.what : "") + ": " + kind(h.maker) + " " + flaw(h.maker) + " at " + spot(h) + ", " + n(h.wide) + " x " + n(h.high) + " " + [...one.views.keys()].join(" and ") + " (" + one.spots.size + " of them), and " + h.material.type + colour + (h.material.name ? " " + h.material.name : "") + " is drawn from its front only; made in " + one.way.join(" < ") + "; material in " + (h.maker.file ? h.maker.file : lines(h.material[BORN], 1)[0] || "static/js/games/shine.js (look)") + (every ? "\n       " + one.all.map((o) => spot(o) + " (" + n(o.wide) + " x " + n(o.high) + " " + o.from + ")").join("; ") : "");
  });
};
const report = (what, found, more) => { const list = told(what, found); failed += list.length; for (const line of list) console.log("FAIL " + line); if (!list.length || loud) console.log((list.length ? "     " : "ok   ") + what + (list.length ? "" : ": nothing is see-through") + (loud && more ? "  (" + more + ")" : "")); return list; };

// ── The check itself: is it one? ─────────────────────────────────────────────────────────────────────────────────────────────
{
  const scene = new THREE.Group(), one = (material) => new THREE.MeshStandardMaterial(material), can = (open) => new THREE.CylinderGeometry(0.18, 0.18, 0.6, 24, 1, open), wrong = [];
  const put = (g, material, x, z, name) => { const m = new THREE.Mesh(g, material); m.position.set(x, 0.3, z); m.name = name; scene.add(m); return m; };
  put(can(true), one(), -3, 0, "open"); put(can(false), one(), -1, 0, "closed"); put(can(true), one({ side: THREE.DoubleSide }), 1, 0, "both sides"); put(can(true), one({ transparent: true, opacity: 0.3 }), 3, 0, "glass");
  put(can(true), one(), 0, 3, "with a lid"); put(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 24), one(), 0, 3, "the lid").position.y = 0.6; put(can(true), one({ side: THREE.BackSide }), 0, -3, "an outline");
  put(geometry.mergeGeometries([can(false).translate(-3, 0, 3), can(true).toNonIndexed().clone().translate(3, 0, 3)].map((g) => g.index ? g.toNonIndexed() : g)), one(), 0, 0, "welded");      // two in one: only the second is open
  put(new THREE.PlaneGeometry(12, 8).rotateX(-Math.PI / 2), one(), 0, 0, "floor").position.y = 0;
  for (const [w, x, z, a] of [[12, 0, -4, 0], [12, 0, 4, Math.PI], [8, -6, 0, Math.PI / 2], [8, 6, 0, -Math.PI / 2]]) { const wall = put(new THREE.PlaneGeometry(w, 6), one(), x, z, "wall"); wall.position.y = 3; wall.rotation.y = a; } put(new THREE.PlaneGeometry(12, 8).rotateX(Math.PI / 2), one(), 0, 0, "ceiling").position.y = 6;      // a room that is open to the outside
  put(new THREE.CylinderGeometry(0.8, 0.8, 5.8, 24), one(), 4.6, -1, "a pillar the eye may be in").position.y = 2.9; put(new THREE.BoxGeometry(1.4, 5.8, 1.4), one(), -4.6, 2, "a cupboard the eye may be in").position.y = 2.9; put(new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2), one(), -3.88, 2, "its front").position.y = 2; put(new THREE.CylinderGeometry(1.2, 1.2, 3, 24, 1, true), one(), 1.5, -2.2, "a tub on a post").position.y = 4; put(new THREE.CylinderGeometry(1.2, 1.2, 0.1, 24), one(), 1.5, -2.2, "its lid").position.y = 5.45;
  const { found } = survey(scene, { width: 12, depth: 8, high: 5.5 }), names = [...new Set(found.map((hole) => hole.mesh.name))].sort().join(", "), open = found.filter((hole) => hole.mesh.name === "open"), welded = found.filter((hole) => hole.mesh.name === "welded");
  if (names !== "open, welded") wrong.push("it found " + (names || "nothing") + " instead of the open can and the welded one");
  if (!open.some((hole) => hole.from === "from above" === false && Math.abs(hole.at.x + 3) < 0.4 && hole.wide > 0.25)) wrong.push("the open can is not where it stands");
  if (!welded.length || welded.some((hole) => hole.at.x < 2 || !hole.maker.shape.parameters.openEnded || !/see_through_check\.mjs/.test(hole.maker.way.stack))) wrong.push("it does not know which part of a welded shape is open, and where that was made");
  const loose = turn(new THREE.Mesh(can(true), one()), true); if (!loose.length || turn(new THREE.Mesh(can(false), one()), true).length) wrong.push("a single thing is judged wrongly");
  failed += wrong.length; for (const line of wrong) console.log("FAIL the check itself: " + line); if (!wrong.length) console.log("ok   the check itself: an open can is found, also as a part of a welded shape; a closed one, one with both sides drawn, one of glass, one with a lid, a room and a pillar are not");
}

// ── VacuumAdventure ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const pen = () => new Proxy({}, { get: (own, name) => name in own ? own[name] : name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" || name === "getImageData" ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => ({ addColorStop() {} }), set: (own, name, value) => { own[name] = value; return true; } });
const document = { hasFocus: () => true, activeElement: null, createElement: () => { const g = pen(); return { width: 1, height: 1, style: {}, getContext: () => g, addEventListener() {} }; }, body: {} };
globalThis.document = document; globalThis.getComputedStyle = () => ({ fontFamily: "sans-serif" });
const window = globalThis.window = { P3: null, HOME: {}, SFX: { sample() {} }, devicePixelRatio: 1, addEventListener() {} };
const script = (file, names, given) => vm.compileFunction(read(file), names, { filename: path.join(root, file) })(...given), load = (file) => script(file, ["window", "document"], [window, document]);      // under its own name, so that a line is the line in the file
load("static/js/play3d.js"); window.P3.geometry = geometry;
const P3 = window.P3, parts = [...read("templates/overlays/home.html").match(/for part in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]), sold = fs.existsSync(path.join(root, "paid/home/levels.json")) ? JSON.parse(read("paid/home/levels.json")).levels : {};
let HOME, own = [];
const open = (key) => { HOME = window.HOME = {}; own = sold[key] || []; for (const part of parts) load("static/js/games/home_" + part + ".js"); for (const file of own) if (file.startsWith("js/")) load("paid/home/" + file.replace(".kit.js", ".js")); };
const lies = (name) => { const free = "static/models/home/" + name; if (fs.existsSync(path.join(root, free))) return free; if (own.includes(name)) return "paid/home/" + name; throw new Error("missing: " + name); };
const NUMBERS = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
/** A packed model with its real shape, and with what its materials say about their sides, as the loader of three.js reads it. */
const model = (file) => {
  const data = fs.readFileSync(path.join(root, file)), words = data.readUInt32LE(12), g = JSON.parse(data.subarray(20, 20 + words).toString("utf8")), body = data.subarray(28 + words), top = new THREE.Group();
  const numbers = (index) => {
    const a = g.accessors[index], view = g.bufferViews[a.bufferView], [Kind, by] = NUMBERS[a.componentType], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], size = Kind.BYTES_PER_ELEMENT, step = (view.byteStride || size * n) / size, at = body.byteOffset + (view.byteOffset || 0) + (a.byteOffset || 0), all = new Kind(body.buffer.slice(at, at + ((a.count - 1) * step + n) * size)), out = new (n === 1 ? Uint32Array : Float32Array)(a.count * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.normalized ? all[i * step + k] / by : all[i * step + k]; return new THREE.BufferAttribute(out, n);
  };
  const build = (index) => {
    const node = g.nodes[index], item = new THREE.Object3D(); item.name = node.name || ""; if (node.matrix) item.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix)); if (node.translation) item.position.fromArray(node.translation); if (node.rotation) item.quaternion.fromArray(node.rotation); if (node.scale) item.scale.fromArray(node.scale);
    if (node.mesh !== undefined) for (const part of g.meshes[node.mesh].primitives) {
      const shape = new THREE.BufferGeometry(), m = (g.materials || [])[part.material] || {}, colour = (m.pbrMetallicRoughness || {}).baseColorFactor, clear = m.alphaMode === "BLEND"; shape.setAttribute("position", numbers(part.attributes.POSITION)); if (part.indices !== undefined) shape.setIndex(numbers(part.indices));
      shape.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(shape.attributes.position.count * 2), 2)); shape.computeVertexNormals(); shape[FACES] = [[Infinity, { shape, file: file + " (" + (m.name || "a material without a name") + ")" }]];
      item.add(new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ name: m.name || "", side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide, transparent: clear, opacity: clear && colour ? colour[3] : 1, alphaTest: m.alphaMode === "MASK" ? m.alphaCutoff === undefined ? 0.5 : m.alphaCutoff : 0 })));
    }
    (node.children || []).forEach((child) => item.add(build(child))); return item;
  };
  g.scenes[g.scene || 0].nodes.forEach((index) => top.add(build(index))); return top;
};
const library = { models: { loadAsync: async (file) => ({ scene: model(lies("things/" + path.basename(file))) }) }, pictures: { loadAsync: async (file) => { lies(file.replace(/^\/static\/models\/home\//, "")); return new THREE.Texture(); } } };
const uniform = (value) => ({ value }), sky = { light: new THREE.DirectionalLight(), sun: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), shine: uniform(new THREE.Vector3(1, 1, 1)), around: uniform(new THREE.Vector3(1, 1, 1)), night: 0, dusk: 0.4, hour: 18 }, quiet = { run() {}, hit() {}, liquid() {}, ear() {}, stop() {} };
const run = async (steps) => { let step = steps.next(); while (!step.done) step = steps.next(step.value && step.value.then ? await step.value : undefined); return step.value; };
const paint = () => new Proxy({}, { get: (all, name) => all[name] || (all[name] = new THREE.MeshPhysicalMaterial()) });
/** Several things that are looked at one by one; the same one is looked at once. */
const single = (list) => { const found = [], seen = new Set(); for (const [what, item, round, finest] of list) { const holes = turn(typeof item === "function" ? item() : item, round, finest), key = holes.map((h) => lines(h.maker).join()).join("|"); if (seen.has(key)) continue; seen.add(key); found.push(...holes.map((h) => ({ ...h, what }))); } return found; };
const wanted = (key, free) => !words.length || words.includes(key) || (free && words.includes("free"));
for (const key of ["living", "garden", ...Object.keys(sold)]) {
  if (!wanted(key, !sold[key])) continue; const began = Date.now(); seed = 1; open(key); if (!HOME.PLACES[key]) continue;
  const kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900), fine: true, tall: false, over: { x: 1, y: 1 }, lead: 0, renderer: { domElement: { height: 720 }, toneMappingExposure: 1, shadowMap: {}, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, render() {} } };
  const site = HOME.site(THREE, { kit, C, sky, extras: null, sound: quiet, library, seed: 4711, much: 0.6, taken() {} }), place = await run(HOME.PLACES[key](site)); site.again(20261222); place.dirty(); if (place.ready) place.ready();
  for (let n = 0; n < 3; n++) place.step(1 / 30, 1 + n / 30, { cut: 0, party: 0, wild: 0, storm: 0, share: 0, rider: { x: place.start.x, z: place.start.z, heading: 0, vx: 0, vz: 0, speed: 0 }, up: 0, moves: 0, work: 0, fast: 0, ride: null, steer: 0 });
  const built = Date.now(), seen = survey(site.root, { width: place.width, depth: place.depth, ground: place.ground, edge: place.world.edge, above: place.above, high: place.high, clip: place.clip, low: site.low }, new Set([place.litter.group, ...place.bodies.loose.map((one) => one.item)])), stood = Date.now();
  // By itself: what lies about, what rolls, and what gifts bring here
  const gifts = Object.assign({}, HOME.GIFTS, place.gifts || {}), list = [], KINDS = place.litter.KINDS, tries = (what, make, round) => { const item = make(); if (item) { item.visible = true; list.push([what, item, round]); } };
  const pieces = new Set(); place.litter.group.children.forEach((mesh) => { if (!mesh.count && !pieces.size) return; const one = new THREE.Mesh(mesh.geometry, mesh.material); let size = 0; for (const e = new THREE.Matrix4(), v = new THREE.Vector3(), n = { i: 0 }; n.i < Math.min(mesh.count, 200); n.i++) { mesh.getMatrixAt(n.i, e); size = Math.max(size, v.setFromMatrixScale(e).x); } if (!size) return; pieces.add(mesh); one.scale.setScalar(size); list.push(["a piece of its dirt", one, true, 0.005]); });
  for (const one of place.bodies.loose) if (one.item) list.push(["something loose", one.item, true]);
  if (gifts.toss !== "cushion") tries("thrown by a gift (" + gifts.toss + ")", () => HOME.TOSS[gifts.toss](THREE, Math.random).item, true);
  tries("the drink that falls over (" + gifts.drink + ")", () => HOME.DRINKS[gifts.drink](THREE).item, true); tries("what gets into the brushes (" + gifts.jam + ")", () => HOME.jam(THREE, gifts.jam).group, false);
  if (gifts.crew) tries("what the helpers wear (" + gifts.crew + ")", () => { const mini = HOME.mini(THREE, new THREE.Color(0x3377ff)), hat = HOME.CREW[gifts.crew](THREE, mini, new THREE.Color(0x3377ff)); if (hat) mini.body.add(hat); return mini.group; }, false);
  tries("the robot (" + place.mode + (place.costume ? ", " + place.costume : "") + ")", () => { const robot = HOME.robot(THREE, { mode: "vacuum" }); robot.mode(place.mode, true); robot.dress(place.costume); robot.step(0.02, { speed: 1 }); return robot.group; }, false);
  report(key, seen.found.concat(single(list)), ((Date.now() - began) / 1000).toFixed(1) + " s, of it " + ((built - began) / 1000).toFixed(1) + " to build and " + ((stood - built) / 1000).toFixed(1) + " to look at " + seen.parts + " parts on a grid of " + (seen.cell * 100).toFixed(1) + " cm, then " + list.length + " single things");
  site.away();
}
if (wanted("robot", true)) {
  open(""); let robot = HOME.robot(THREE, { mode: "vacuum" }); const list = [], later = [], mini = HOME.mini(THREE, new THREE.Color(0x3377ff)), whole = (what, change) => list.push([what, () => { try { change(); } catch { later.push(what); robot = HOME.robot(THREE, { mode: "vacuum" }); } robot.step(0.02, { speed: 1 }); return robot.group; }, false]);      // whatever it wears, it is looked at as a whole: the inside of a hat is on its lid
  whole("the robot", () => {}); for (const name of Object.keys(HOME.SKINS || {})) if (HOME.SKINS[name].extra) whole("the robot as " + name, () => robot.wear(name, "", "")); whole("the robot", () => robot.wear("classic", "", ""));
  for (const name of Object.keys(HOME.COSTUMES || {})) whole("the robot dressed as " + name, () => robot.dress(name)); whole("the robot", () => robot.dress(""));
  for (const name of Object.keys(HOME.RIDES || {})) whole("the robot as a " + name, () => robot.mode(name, true));
  const tries = (what, make) => { try { list.push([what, make(), true]); } catch { later.push(what); } };
  for (const name of Object.keys(HOME.TOSS || {})) tries("thrown by a gift (" + name + ")", () => HOME.TOSS[name](THREE, Math.random).item); for (const name of Object.keys(HOME.DRINKS || {})) tries("the drink that falls over (" + name + ")", () => HOME.DRINKS[name](THREE).item);
  list.push(["a helper", mini.group, false]); const seen = single(list); report("robot", seen, list.length + " things" + (later.length ? "; only a level that brings what they need can make " + later.join(", ") : ""));
}

// ── Station Shine ────────────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const game = read("static/js/games/shine.js"), cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); if (i < 0 || j < 0) throw new Error("shine.js was rebuilt, find this again: " + (i < 0 ? a : b)); return game.slice(i, j); }, R = new Function("return " + game.match(/RADII = (\{.*?\})/)[1])().medium;
  for (const file of ["shine_decks_more", "shine_decks"]) script("static/js/games/" + file + ".js", ["window", "P3", "SFX"], [window, P3, { sample() {} }]);
  const kit = new Function("THREE", "TAU", cut("    const solid = function", "    // ── The materials") + cut("    const look = {", "    const still = new") + "return { solid, put, look, block, turned };")(THREE, TAU), place = new THREE.Group(), loose = [], made = new Map();
  // The makers live in shine.js, and so do the materials: what is made with them is known by the line in the deck.
  const dice = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const decks = window.SHINE_DECKS({ THREE, R, HEART: 2.45, ...kit, place, dice, planet: { x: 400, y: 70, z: -560 }, texture: () => null, paint: () => null, firmly() {}, wall() {}, corner() {}, loose: (mesh) => { loose.push(mesh); return { mesh, body: null }; } });
  for (const key of decks.order) {
    if (!wanted("shine", true) && !words.includes("shine:" + key)) continue; const began = Date.now(); seed = 1; place.clear(); loose.length = 0; kit.look.colours = decks.looks[key]; const deck = decks.build(key);
    for (let n = 0; n < 16; n++) deck.slice(n, true); const now = { rider: { x: R * 0.15, z: R * 0.26, vx: 0, vz: 0, jolt: 0 }, waves: [], wind: { x: 0, z: 0 }, loose: [], podOver: () => false, felt() {}, camera: { position: new THREE.Vector3(0, 5, 9) }, wild: 0, share: 0.5, beat: 0 }; for (let n = 0; n < 3; n++) deck.step(1000 + n * 16, 0.016, 1 + n * 0.016, now);
    const seen = survey(place, { width: R * 2, depth: R * 2, edge: (x, z) => R - Math.hypot(x, z), high: Math.min(15, R - 1.6), land: 0 }, new Set(loose)), list = loose.map((mesh) => ["something loose", mesh, true]);
    report("Station Shine, " + key, seen.found.concat(single(list)), ((Date.now() - began) / 1000).toFixed(1) + " s, " + seen.parts + " parts on a grid of " + (seen.cell * 100).toFixed(1) + " cm, then " + list.length + " single things");
  }
}
console.log(failed ? failed + " things are see-through: close them, or have both sides of the material drawn (side: THREE.DoubleSide)" : "all checks passed");
process.exit(failed ? 1 : 0);
