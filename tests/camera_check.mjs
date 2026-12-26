/* Does the camera of the 3D games fly through anything? node tests/camera_check.mjs [words] [options]
   A camera that passes through a wall, a shelf or the crown of a tree makes people sick (the owner, 26 Dec 2026), and no other check sees it. This one builds every
   place of VacuumAdventure the way tests/home_places_check.mjs does, without a picture and without the graphics card, and every deck of Station Shine. Then the robot
   drives and the camera follows, sixty times a second, with the very lines of static/js/games/home.js and shine.js: they are cut out of the files and run here, so a
   change there is measured here, and a check that no longer finds them says so.

   Who drives:  auto   auto mode, from the first picture of the round on (the camera comes down from the view of the tour to the robot meanwhile)
                hand   made-up hands on a controller and a mouse, the same ones in every run: into corners, up to walls, trees and edges, and there the view is turned
                       all the way round, slowly and fast, nearer and further, up and down; then out of the corner again in reverse, while the view still turns; along
                       walls and round their ends, turning on the spot before them, through narrow gaps, straight on, sharp turns, circles, and all of it nearer (key C)
                tour   the round of the camera through the place (after the end of a round, and key C)
                front  the streamer chooses how the robot looks: the camera is in front of it, and comes down from the tour once more after that. Only VacuumAdventure
                above  the view from above (key C), over the robot in auto mode. Not where a place says at what height it is cut open for that view (clip)
   In each of the two shapes of the picture: wide (16:9) and tall (9:16).

   What counts as something one flies through:
     every visible surface of the place, with its real triangles: walls, shelves, pillars, trunks, roofs, beams, hanging lamps, furniture, what stands and lies about, what moves
     leaves, petals, twigs, paper: one alone is nothing, but where at least half a square metre of them hangs or stands within a metre and a half they are one body, as
       the crown of a tree, a bush or a hedge is (in cells of half a metre; at the rim of it only where a leaf
       is nearer than 0.3); what such a body encloses belongs to it. A swarm that flies about is none
     not: anything shorter than 0.3 (the robot is 2 wide, so that is five centimetres of a real room), blades of the lawn, the dirt itself, glass, water, light, steam and mist
       (clear or additive materials), what is drawn from its back only (a sky, a black outline), and what only the graphics card knows the place of (a crust or a surface of
       water whose corners are set in its shader)

   What is measured, for every step of a sixtieth of a second:
     through   how often the way from the last place of the camera to this one leads through such a surface, or into such a body. All within half a second count once
     inside    how much of the time the camera is in something: in most directions the first thing it sees is the back of a surface, or it is in a body of leaves, or in the robot
     cut       how much of the time a surface is so near that the near plane of the picture (camera.near) cuts it open: one looks into it
     hidden    how much of the time at least three of five points of the robot are behind something
     turning   degrees a second by which the picture turns (95 of 100 steps are below the first number, the second is the most). Steps in which the hands turn the view are left out
     speed     metres a second the camera moves as seen from the robot, the same way; jump: the longest single step in metres

   words:    names of places; "free": the places that are not sold; "shine": all decks, "shine:cargo": one of them; "room": the made-up room of this check;
             auto, hand, tour, front, above: only these; wide, tall: only this shape. Without names: everything
   options:  -v           every time it goes through something: when, in which situation, how the camera was moving most (turned by hand; swinging round behind the robot, or back
                          after the hand has let go; nearer or further; up or down; carried along as the robot drives), where, what, and the lines that made that thing
             -s60         seconds of auto mode (75 without it)
             -r3          how often the hands go through all they do, each time at other spots (once without it, 90 seconds)
             -from=DIR    the scripts as they lie in another folder, to compare: mkdir old; git archive v2.4.1 static/js templates | tar -x -C old; then -from=old. What is
                          missing there comes from here
             -json=FILE   one line of JSON for each place is added to this file
             -look        only measures: nothing is a failure
   It fails if the camera goes through something, is inside something, or cuts something open. A place takes 15 to 75 seconds, so give it a few names at a time. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as C from "cannon-es";
import * as geometry from "three/addons/utils/BufferGeometryUtils.js";
import * as Firm from "./home_firm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), said = process.argv.slice(2), words = said.filter((word) => !word.startsWith("-")), option = (name) => { const found = said.find((word) => word.startsWith("-" + name + "=")); return found ? path.resolve(found.slice(name.length + 2)) : null; };
const other = option("from"), book = option("json"), loud = said.includes("-v"), lenient = said.includes("-look");
const read = (file) => fs.readFileSync(other && fs.existsSync(path.join(other, file)) ? path.join(other, file) : path.join(root, file), "utf8");
const HOWS = ["auto", "hand", "tour", "front", "above"].filter((how, n, all) => !words.some((word) => all.includes(word)) || words.includes(how)), SHAPES = ["wide", "tall"].filter((shape) => !words.some((word) => word === "wide" || word === "tall") || words.includes(shape));
const DT = 1 / 60, SECONDS = Number((said.find((word) => /^-s\d/.test(word)) || "-s75").slice(2)), ROUNDS = Number((said.find((word) => /^-r\d/.test(word)) || "-r1").slice(2)), TAU = Math.PI * 2, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let clock = 1000, failed = 0, seed = 1;
performance.now = () => clock;                                    // the game goes by the clock: here it runs as fast as it can be counted
const dice = (n) => () => { n = n + 0x6D2B79F5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
Math.random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };      // the same dice in every run
const check = (name, ok, detail) => { if (!ok) failed += 1; if (!ok || loud) console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };

// Where a thing was made: every mesh notes the way that led to it, and what is found names the line.
Error.stackTraceLimit = 16;
const born = new WeakMap();
class Written extends THREE.EventDispatcher { constructor() { super(); const way = {}; Error.captureStackTrace(way, Written); born.set(this, way); } }
Object.setPrototypeOf(THREE.Object3D, Written);
const made = (mesh) => { const way = born.get(mesh); return way ? [...String(way.stack).matchAll(/((?:static|paid)\/[^\s():]+):(\d+)/g)].map((m) => path.basename(m[1]) + ":" + m[2]).filter((line, n, all) => all.indexOf(line) === n).slice(0, 3).join(" < ") : ""; };

// ── What stands in the way: the real triangles ───────────────────────────────────────────────────────────────────────────────
const LEAST = 0.3, SHEET = 1.3, CELL = 0.5, DENSE = 0.5, NOTHING = 0, FIRM = 1, LEAVES = 2;      // LEAST: what is shorter is nothing; SHEET: a sheet drawn from both sides that is shorter than this is a leaf; DENSE: square metres of leaves in a cube of three cells that make it a body
const SORTS = { MeshBasicMaterial: "basic", MeshLambertMaterial: "lambert", MeshPhongMaterial: "phong", MeshToonMaterial: "toon", MeshMatcapMaterial: "matcap", MeshNormalMaterial: "normal", MeshStandardMaterial: "physical", MeshPhysicalMaterial: "physical" }, elsewhere = new WeakMap();
/** Does the graphics card put the corners somewhere else than the shape says (a crust of earth whose corners only carry numbers)? Then nobody here knows where it is, and it does not count.
    What starts from the corner and bends it a little (cloth, grass in the wind) counts where it was made. */
const away = (m) => {
  if (!elsewhere.has(m)) {
    let gone = false; const sort = SORTS[m.type]; if (sort && Object.prototype.hasOwnProperty.call(m, "onBeforeCompile")) {
      const lib = THREE.ShaderLib[sort], shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
      try { m.onBeforeCompile(shader, {}); const text = shader.vertexShader; if (!text.includes("#include <begin_vertex>")) { const from = /vec3 transformed\s*=\s*([^;]*);/.exec(text); gone = !from || !/\bposition\b(?!\s*\.)/.test(from[1]) || /transformed\.(y|xyz)\s*=[^=]/.test(text); } } catch { gone = false; }
    } elsewhere.set(m, gone);
  } return elsewhere.get(m);
};
const kind = (m) => {
  if (!m || m.visible === false || m.colorWrite === false || m.blending !== THREE.NormalBlending && m.blending !== THREE.NoBlending || m.wireframe || m.transmission > 0.2 || m.side === THREE.BackSide || m.isShadowMaterial) return NOTHING;
  if (away(m)) return NOTHING;
  if (m.alphaTest > 0 || m.alphaHash || m.alphaMap) return LEAVES;      // cut out of a picture
  if (m.transparent) return m.isShaderMaterial || m.opacity < 0.75 || m.map ? NOTHING : FIRM;
  return FIRM;
};
const plains = new WeakMap(), shapes = new WeakMap();
/** A shape as plain numbers: corners, triangles, and for every triangle how long the piece is that it belongs to (what hangs together at its corners is one piece). */
const plain = (mesh) => {
  const g = mesh.geometry, had = plains.get(g); if (had && !mesh.isSkinnedMesh) return had;
  const p = g.attributes.position, many = p.count, at = new Float32Array(many * 3), v = new THREE.Vector3(), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < many; i++) { if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v); else v.fromBufferAttribute(p, i); at[i * 3] = v.x; at[i * 3 + 1] = v.y; at[i * 3 + 2] = v.z; for (let k = 0; k < 3; k++) { const n = at[i * 3 + k]; if (n < low[k]) low[k] = n; if (n > high[k]) high[k] = n; } }
  const ix = g.index, all = Math.floor((ix ? ix.count : many) / 3), index = new Uint32Array(all * 3); for (let i = 0; i < all * 3; i++) index[i] = ix ? ix.getX(i) : i;
  const fine = 1 / (Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2], 1e-3) * 2e-5), room = 1 << Math.ceil(Math.log2(many * 2 + 2)), slots = new Int32Array(room).fill(-1), one = new Int32Array(many), up = new Int32Array(many);
  for (let i = 0; i < many; i++) {                                 // corners that lie on each other are one
    const a = Math.round((at[i * 3] - low[0]) * fine), b = Math.round((at[i * 3 + 1] - low[1]) * fine), c = Math.round((at[i * 3 + 2] - low[2]) * fine); let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & (room - 1);
    for (;;) { const j = slots[h]; if (j < 0) { slots[h] = i; one[i] = i; break; } if (Math.round((at[j * 3] - low[0]) * fine) === a && Math.round((at[j * 3 + 1] - low[1]) * fine) === b && Math.round((at[j * 3 + 2] - low[2]) * fine) === c) { one[i] = j; break; } h = h + 1 & room - 1; }
    up[i] = i;
  }
  const top = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let f = 0; f < all; f++) { const a = top(one[index[f * 3]]), b = top(one[index[f * 3 + 1]]); up[b] = a; up[top(one[index[f * 3 + 2]])] = top(a); }
  const box = new Float32Array(many * 6); for (let i = 0; i < many * 6; i += 6) { box[i] = box[i + 1] = box[i + 2] = Infinity; box[i + 3] = box[i + 4] = box[i + 5] = -Infinity; }
  for (let f = 0; f < all; f++) { const t = top(one[index[f * 3]]) * 6; for (let k = 0; k < 3; k++) { const i = index[f * 3 + k] * 3; for (let a = 0; a < 3; a++) { const n = at[i + a]; if (n < box[t + a]) box[t + a] = n; if (n > box[t + 3 + a]) box[t + 3 + a] = n; } } }
  const long = new Float32Array(all), piece = new Uint32Array(all); for (let f = 0; f < all; f++) { const t = top(one[index[f * 3]]) * 6; piece[f] = t; long[f] = Math.max(box[t + 3] - box[t], box[t + 4] - box[t + 1], box[t + 5] - box[t + 2]); }
  const out = { at, index, all, long, piece, box, low, high }; if (!mesh.isSkinnedMesh) plains.set(g, out); return out;
};
/** What of a mesh is seen: [[first triangle, last triangle, its material, its kind], ...] */
const runsOf = (mesh, all) => { const g = mesh.geometry, first = Math.floor(g.drawRange.start / 3), last = Math.min(all, first + (g.drawRange.count === Infinity ? all : Math.floor(g.drawRange.count / 3))); return (Array.isArray(mesh.material) ? g.groups.map((r) => [Math.max(first, r.start / 3), Math.min(last, (r.start + r.count) / 3), mesh.material[r.materialIndex]]) : [[first, last, mesh.material]]).map((r) => [...r, kind(r[2])]).filter((r) => r[1] > r[0] && r[3] !== NOTHING); };
/** The firm triangles of a mesh in a tree of boxes, so that a line finds the few it may meet. */
const tree = (mesh, runs) => {
  const key = runs.map((r) => r[0] + "-" + r[1] + (r[2].side === THREE.DoubleSide ? "b" : "f")).join(); let mine = shapes.get(mesh.geometry); if (!mine) shapes.set(mesh.geometry, mine = new Map()); if (mine.has(key) && !mesh.isSkinnedMesh) return mine.get(key);
  const s = plain(mesh), list = [], both = []; for (const [first, last, m, how] of runs) if (how === FIRM) for (let f = first; f < last; f++) { list.push(f); both.push(m.side === THREE.DoubleSide ? 1 : 0); }
  const n = list.length, mid = new Float32Array(n * 3), order = new Uint32Array(n); for (let i = 0; i < n; i++) { order[i] = i; const f = list[i] * 3; for (let k = 0; k < 3; k++) mid[i * 3 + k] = (s.at[s.index[f] * 3 + k] + s.at[s.index[f + 1] * 3 + k] + s.at[s.index[f + 2] * 3 + k]) / 3; }
  const boxes = [], links = [], todo = n ? [[0, n, -1]] : [];
  while (todo.length) {
    const [from, to, parent] = todo.pop(), me = links.length / 2; if (parent >= 0) links[parent * 2 + 1] = me; const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c = b.slice();
    for (let i = from; i < to; i++) { const o = order[i], f = list[o] * 3; for (let q = 0; q < 3; q++) { const v = s.index[f + q] * 3; for (let k = 0; k < 3; k++) { const w = s.at[v + k]; if (w < b[k]) b[k] = w; if (w > b[k + 3]) b[k + 3] = w; } } for (let k = 0; k < 3; k++) { const w = mid[o * 3 + k]; if (w < c[k]) c[k] = w; if (w > c[k + 3]) c[k + 3] = w; } }
    boxes.push(...b); if (to - from <= 6) { links.push(-(to - from), from); continue; }
    let axis = 0; for (let k = 1; k < 3; k++) if (c[k + 3] - c[k] > c[axis + 3] - c[axis]) axis = k; const split = (c[axis] + c[axis + 3]) / 2; let i = from, j = to - 1; while (i <= j) { if (mid[order[i] * 3 + axis] < split) i++; else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; } }
    if (i === from || i === to) i = from + to >> 1; links.push(1, 0); todo.push([i, to, me], [from, i, -1]);      // the left one follows at once, the right one is noted when it is made
  }
  const out = { boxes: Float32Array.from(boxes), links: Int32Array.from(links), tri: new Float32Array(n * 9), long: new Float32Array(n), both: new Uint8Array(n), piece: new Uint32Array(n), box: s.box, n };
  for (let i = 0; i < n; i++) { const f = list[order[i]]; out.long[i] = s.long[f]; out.piece[i] = s.piece[f]; out.both[i] = both[order[i]]; for (let q = 0; q < 3; q++) for (let k = 0; k < 3; k++) out.tri[i * 9 + q * 3 + k] = s.at[s.index[f * 3 + q] * 3 + k]; }
  mine.set(key, out); return out;
};
const stack = new Int32Array(256), met = { t: 1, front: true, both: false, tri: -1 };
/** The first surface of a shape on the way o + d t, t from 0 to most. least: how long a piece has to be there, sheet: how long a sheet. → met, or null */
const strike = (s, ox, oy, oz, dx, dy, dz, most, least, sheet) => {
  if (!s.n) return null; const { boxes, links, tri, long, both } = s, ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12); let deep = 0, found = false; stack[deep++] = 0;
  while (deep) {
    const n = stack[--deep], b = n * 6; let a = (boxes[b] - ox) * ix, e = (boxes[b + 3] - ox) * ix, near = Math.min(a, e), far = Math.max(a, e); a = (boxes[b + 1] - oy) * iy; e = (boxes[b + 4] - oy) * iy; near = Math.max(near, Math.min(a, e)); far = Math.min(far, Math.max(a, e)); a = (boxes[b + 2] - oz) * iz; e = (boxes[b + 5] - oz) * iz; near = Math.max(near, Math.min(a, e)); far = Math.min(far, Math.max(a, e));
    if (far < 0 || near > far + 1e-7 || near > most) continue; const l = links[n * 2]; if (l > 0) { stack[deep++] = links[n * 2 + 1]; stack[deep++] = n + 1; continue; }
    for (let i = links[n * 2 + 1], last = i - l; i < last; i++) {
      if (long[i] < (both[i] ? sheet : least)) continue; const k = i * 9, x0 = tri[k], y0 = tri[k + 1], z0 = tri[k + 2], e1 = tri[k + 3] - x0, e2 = tri[k + 4] - y0, e3 = tri[k + 5] - z0, f1 = tri[k + 6] - x0, f2 = tri[k + 7] - y0, f3 = tri[k + 8] - z0;
      const p1 = dy * f3 - dz * f2, p2 = dz * f1 - dx * f3, p3 = dx * f2 - dy * f1, det = e1 * p1 + e2 * p2 + e3 * p3; if (Math.abs(det) < 1e-14) continue; const inv = 1 / det, t1 = ox - x0, t2 = oy - y0, t3 = oz - z0, u = (t1 * p1 + t2 * p2 + t3 * p3) * inv; if (u < 0 || u > 1) continue;
      const q1 = t2 * e3 - t3 * e2, q2 = t3 * e1 - t1 * e3, q3 = t1 * e2 - t2 * e1, v = (dx * q1 + dy * q2 + dz * q3) * inv; if (v < 0 || u + v > 1) continue; const t = (f1 * q1 + f2 * q2 + f3 * q3) * inv; if (t < 0 || t > most) continue; most = t; found = true; met.t = t; met.front = det > 0; met.both = !!both[i]; met.tri = i;
    }
  }
  return found ? met : null;
};

/** Everything firm of a scene. skip: what does not count; loose: what is pushed about; size: { width, depth }. */
const Solid = (scene, size, skip, loose) => {
  const G = 2, W = size.width / 2 + 12, D = size.depth / 2 + 12, nx = Math.ceil(2 * W / G), nz = Math.ceil(2 * D / G), grid = Array.from({ length: nx * nz }, () => []), wide = [], moving = [], meshes = [];
  const cx = Math.ceil(2 * W / CELL), cz = Math.ceil(2 * D / CELL), Y0 = -3, cy = Math.ceil(24 / CELL), green = new Float32Array(cx * cy * cz), one = new THREE.Matrix4(), m4 = new THREE.Matrix4(), back = new THREE.Matrix4(), v = new THREE.Vector3(); let stamp = 0;
  const cell = (x, y, z) => { const i = Math.floor((x + W) / CELL), j = Math.floor((y - Y0) / CELL), k = Math.floor((z + D) / CELL); return i < 0 || j < 0 || k < 0 || i >= cx || j >= cy || k >= cz ? -1 : (k * cx + i) * cy + j; };
  const put = (r) => {                                            // where it is now
    const e = r.m, b = r.box; b[0] = b[1] = b[2] = Infinity; b[3] = b[4] = b[5] = -Infinity; for (let n = 0; n < 8; n++) { const x = n & 1 ? r.high[0] : r.low[0], y = n & 2 ? r.high[1] : r.low[1], z = n & 4 ? r.high[2] : r.low[2]; for (let k = 0; k < 3; k++) { const w = e[k] * x + e[k + 4] * y + e[k + 8] * z + e[k + 12]; if (w < b[k]) b[k] = w; if (w > b[k + 3]) b[k + 3] = w; } }
  };
  const turnBack = (m) => Float64Array.from(back.fromArray(m).invert().elements), biggest = (e) => Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
  const crowns = [], leafy = (s, runs, e, scale, by = 1) => {      // leaves are laid into the cells, or taken out of them (by: -1); → were there any
    let any = false;
    for (const [first, last, look, how] of runs) for (let f = first; f < last; f++) {
      const long = s.long[f] * scale, sheet = look.side === THREE.DoubleSide; if (how === FIRM && long >= (sheet ? SHEET : LEAST)) continue; any = true; const q = [0, 1, 2].map((n) => { const i = s.index[f * 3 + n] * 3, x = s.at[i], y = s.at[i + 1], z = s.at[i + 2]; return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; });
      const a = [0, 1, 2].map((k) => q[1][k] - q[0][k]), b = [0, 1, 2].map((k) => q[2][k] - q[0][k]), area = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2 * (how === LEAVES ? 0.5 : sheet ? 1 : 0.5), n = Math.max(1, Math.min(60, Math.ceil(Math.max(Math.hypot(...a), Math.hypot(...b)) / (CELL * 0.8))));      // cut out of a picture: about half of it is there; something closed shows half of its skin
      for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) { const s1 = (i + 1 / 3) / n, s2 = (j + 1 / 3) / n, at = cell(q[0][0] + a[0] * s1 + b[0] * s2, q[0][1] + a[1] * s1 + b[1] * s2, q[0][2] + a[2] * s1 + b[2] * s2); if (at >= 0) green[at] += by * area / (n * (n + 1) / 2); }
    } return any;
  };
  scene.updateMatrixWorld(true);
  const walk = (part, pushed) => {
    if (part.visible === false || skip.has(part)) return; pushed = pushed || loose.has(part);
    if (part.isMesh && part.geometry.attributes.position && !part.geometry.isInstancedBufferGeometry && part.geometry.attributes.position.count > 2 && part.layers.mask) {
      const s = plain(part), runs = runsOf(part, s.all); if (runs.length) {
        let firm = 0, sheet = 0; for (const [first, last, look, how] of runs) for (let f = first; f < last; f++) { if (how === LEAVES) continue; if (look.side === THREE.DoubleSide) sheet = Math.max(sheet, s.long[f]); else firm = Math.max(firm, s.long[f]); }
        const own = { part, runs, all: [], version: part.isInstancedMesh ? part.instanceMatrix.version : 0, last: Float64Array.from(part.matrixWorld.elements), seen: true }, many = part.isInstancedMesh ? part.instanceMatrix.count : 1, restless = part.isInstancedMesh && part.instanceMatrix.usage === THREE.DynamicDrawUsage; let any = false, green_ = false;
        for (let n = 0; n < many; n++) {
          m4.copy(part.matrixWorld); if (part.isInstancedMesh) { part.getMatrixAt(n, one); m4.multiply(one); } const scale = biggest(m4.elements); if (!(scale > 1e-4) || !m4.elements.every(Number.isFinite)) { if (!restless) continue; }
          if (!pushed && !restless && n < (part.isInstancedMesh ? part.count : 1)) green_ = leafy(s, runs, m4.elements, scale) || green_;
          if (firm * scale < LEAST && sheet * scale < SHEET && !(restless && Math.max(firm, sheet) >= LEAST)) continue; any = true;
          const r = { own, n, s: null, m: Float64Array.from(m4.elements), inv: null, was: null, low: s.low, high: s.high, box: new Float64Array(6), scale, flip: !!part.isInstancedMesh && one.determinant() < 0, moves: false, fresh: false, stamp: 0 }; put(r); own.all.push(r);
          const i0 = Math.max(0, Math.floor((r.box[0] + W) / G)), i1 = Math.min(nx - 1, Math.floor((r.box[3] + W) / G)), k0 = Math.max(0, Math.floor((r.box[2] + D) / G)), k1 = Math.min(nz - 1, Math.floor((r.box[5] + D) / G)); if ((i1 - i0 + 1) * (k1 - k0 + 1) > 260) wide.push(r); else for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) grid[k * nx + i].push(r);
        }
        if (any) meshes.push(own); if (green_) crowns.push({ part, s, runs, at: Float64Array.from(part.matrixWorld.elements), last: Float64Array.from(part.matrixWorld.elements), there: true, rest: 0, many: part.isInstancedMesh ? part.instanceMatrix.array.slice(0, part.count * 16) : null, version: part.isInstancedMesh ? part.instanceMatrix.version : 0 });
      }
    }
    part.children.forEach((child) => walk(child, pushed));
  };
  walk(scene, false);

  // Where leaves stand dense they are a body, and what they enclose is part of it
  const body = new Uint8Array(green.length); let leaves = 0; const beside = (at, tell) => { const j = at % cy, i = Math.floor(at / cy) % cx, k = Math.floor(at / cy / cx); if (j) tell(at - 1); if (j < cy - 1) tell(at + 1); if (i) tell(at - cy); if (i < cx - 1) tell(at + cy); if (k) tell(at - cy * cx); if (k < cz - 1) tell(at + cy * cx); };
  const grow = () => {
  body.fill(0); leaves = 0; { let any = false; for (let at = 0; at < green.length && !any; at++) any = green[at] > 1e-4; if (any) { let sums = green; for (const by of [1, cy, cy * cx]) { const next = new Float32Array(green.length); for (let at = by; at < green.length - by; at++) next[at] = sums[at - by] + sums[at] + sums[at + by]; sums = next; } for (let at = 0; at < green.length; at++) if (sums[at] >= DENSE) { let near = green[at] > 0.02 ? 2 : 0; if (!near) beside(at, (q) => { if (green[q] > 0.02) near += 1; }); if (near > 1) body[at] = 1; } } }      // the cell has some itself, or lies between some
  { const seen = new Uint8Array(body.length); for (let at = 0; at < body.length; at++) if (body[at] && !seen[at]) { const mine = [at]; seen[at] = 1; for (let n = 0; n < mine.length; n++) beside(mine[n], (q) => { if (body[q] && !seen[q]) { seen[q] = 1; mine.push(q); } }); if (mine.length < 6) mine.forEach((q) => { body[q] = 0; }); else leaves += mine.length; } }      // a single pot of flowers is none
  if (leaves) { const open = new Uint8Array(body.length), todo = []; for (let k = 0; k < cz; k++) for (let i = 0; i < cx; i++) for (const j of i && k && i < cx - 1 && k < cz - 1 ? [cy - 1] : Array.from({ length: cy }, (_, n) => n)) { const at = (k * cx + i) * cy + j; if (!body[at] && !open[at]) { open[at] = 1; todo.push(at); } } while (todo.length) beside(todo.pop(), (q) => { if (!body[q] && !open[q]) { open[q] = 1; todo.push(q); } }); for (let at = 0; at < body.length; at++) if (!open[at]) body[at] = 1; }
  }; grow();
  /** Leaves whose tree or hedge moves away: they are taken out of the cells, and laid into them where it comes to rest. */
  const each = (c, tell) => { const m = new THREE.Matrix4(), world = new THREE.Matrix4().fromArray(c.at); for (let n = 0; n < (c.many ? c.many.length / 16 : 1); n++) { m.copy(world); if (c.many) m.multiply(one.fromArray(c.many, n * 16)); const scale = biggest(m.elements); if (scale > 1e-4 && m.elements.every(Number.isFinite)) tell(m, scale); } };
  const crown = (c, by) => { each(c, (m, scale) => leafy(c.s, c.runs, m.elements, scale, by)); c.there = by > 0; c.balls = null; };
  const under = (part) => { while (part && part !== scene) part = part.parent; return !!part; };      // what was taken away is no longer there
  const flown = (c) => { const now = c.part.instanceMatrix; if (!c.many || now.version === c.version) return false; c.version = now.version; for (let n = 0; n < c.many.length; n += 16) if (strayed(now.array.subarray(n, n + 16), c.many.subarray(n, n + 16)) > 0.5) return true; return false; };      // birds, a swarm: their wings are leaves to it, but they do not stay
  /** Is a real leaf nearer than that? The cells are half a metre wide, so at the rim of a body the next leaf can be further away than anybody sees. */
  const leaf = (x, y, z, far) => {
    const p = new THREE.Vector3(x, y, z), t = new THREE.Triangle(), q = new THREE.Vector3();
    for (const c of crowns) if (c.there) {
      if (!c.balls) { c.balls = []; const mid = c.s.low.map((v, k) => (v + c.s.high[k]) / 2), half = Math.hypot(...c.s.low.map((v, k) => c.s.high[k] - v)) / 2; each(c, (m, scale) => { q.set(...mid).applyMatrix4(m); c.balls.push([q.x, q.y, q.z, half * scale, m.clone()]); }); }
      for (const ball of c.balls) if (Math.abs(ball[0] - x) < ball[3] + far && Math.abs(ball[1] - y) < ball[3] + far && Math.abs(ball[2] - z) < ball[3] + far) for (const [first, last] of c.runs) for (let f = first; f < last; f++) { [t.a, t.b, t.c].forEach((v, k) => { const i = c.s.index[f * 3 + k] * 3; v.set(c.s.at[i], c.s.at[i + 1], c.s.at[i + 2]).applyMatrix4(ball[4]); }); t.closestPointToPoint(p, q); if (q.distanceTo(p) < far) return true; }
    }
    return false;
  };
  const strayed = (a, b) => { let far = 0; for (let k = 0; k < 12; k++) far = Math.max(far, Math.abs(a[k] - b[k]) * 12); for (let k = 12; k < 15; k++) far = Math.max(far, Math.abs(a[k] - b[k])); return far; };      // roughly, in metres

  const need = (r) => { if (!r.s) { r.s = tree(r.own.part, r.own.runs); r.inv = r.was = turnBack(r.m); } return r.s; }, gone = (r) => !r.own.seen || r.own.part.isInstancedMesh && r.n >= r.own.part.count;
  const test = (r, ax, ay, az, bx, by, bz, most, then) => {       // from a to b: a is seen from where the thing was, b from where it is, so what sweeps over the camera is met as well
    need(r); const p = then ? r.was : r.inv, q = r.inv, x = p[0] * ax + p[4] * ay + p[8] * az + p[12], y = p[1] * ax + p[5] * ay + p[9] * az + p[13], z = p[2] * ax + p[6] * ay + p[10] * az + p[14];
    return strike(r.s, x, y, z, q[0] * bx + q[4] * by + q[8] * bz + q[12] - x, q[1] * bx + q[5] * by + q[9] * bz + q[13] - y, q[2] * bx + q[6] * by + q[10] * bz + q[14] - z, most, LEAST / r.scale, SHEET / r.scale);
  };
  const about = (x0, y0, z0, x1, y1, z1, tell) => {               // everything whose box touches this one
    stamp += 1; const ask = (r) => { if (r.stamp === stamp || gone(r)) return; r.stamp = stamp; const b = r.box; if (b[0] <= x1 && b[3] >= x0 && b[1] <= y1 && b[4] >= y0 && b[2] <= z1 && b[5] >= z0) tell(r); };
    const i0 = Math.max(0, Math.floor((x0 + W) / G)), i1 = Math.min(nx - 1, Math.floor((x1 + W) / G)), k0 = Math.max(0, Math.floor((z0 + D) / G)), k1 = Math.min(nz - 1, Math.floor((z1 + D) / G)); for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) for (const r of grid[k * nx + i]) if (!r.moves) ask(r);
    for (const r of wide) if (!r.moves) ask(r); for (const r of moving) ask(r);
  };
  const ray = (ox, oy, oz, dx, dy, dz, far) => {                  // d has the length 1. → { t, front, both, r } or null
    stamp += 1; let best = null, most = far; const ex = ox + dx * far, ey = oy + dy * far, ez = oz + dz * far;
    const ask = (r) => { if (r.stamp === stamp || gone(r)) return; r.stamp = stamp; const b = r.box; let near = 0, last = most; for (let k = 0; k < 3; k++) { const o = k ? k > 1 ? oz : oy : ox, d = k ? k > 1 ? dz : dy : dx; if (Math.abs(d) < 1e-9) { if (o < b[k] || o > b[k + 3]) return; continue; } const s = (b[k] - o) / d, t = (b[k + 3] - o) / d; near = Math.max(near, Math.min(s, t)); last = Math.min(last, Math.max(s, t)); if (near > last + 1e-6) return; } const hit = test(r, ox, oy, oz, ex, ey, ez, most / far, false); if (hit) { most = hit.t * far; best = { t: most, front: hit.front !== r.flip, both: hit.both, r }; } };
    for (const r of wide) if (!r.moves) ask(r); for (const r of moving) ask(r);
    let i = Math.floor((ox + W) / G), k = Math.floor((oz + D) / G); const si = dx > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1, ti = Math.abs(dx) < 1e-9 ? Infinity : G / Math.abs(dx), tk = Math.abs(dz) < 1e-9 ? Infinity : G / Math.abs(dz); let ni = ti === Infinity ? Infinity : ((i + (si > 0 ? 1 : 0)) * G - W - ox) / dx, nk = tk === Infinity ? Infinity : ((k + (sk > 0 ? 1 : 0)) * G - D - oz) / dz, at = 0;
    while (at <= most) { if (i >= 0 && k >= 0 && i < nx && k < nz) for (const r of grid[k * nx + i]) if (!r.moves) ask(r); if (ni < nk) { at = ni; ni += ti; i += si; } else { at = nk; nk += tk; k += sk; } if (at === Infinity) break; }
    return best;
  };
  const AROUND = []; for (let n = 0; n < 14; n++) { const y = 0.95 - 1.15 * n / 13, a = n * 2.399963, r = Math.sqrt(1 - y * y); AROUND.push([Math.cos(a) * r, y, Math.sin(a) * r]); }      // not steeply down: a wall has no foot of its own, there one sees the floor
  const it = { meshes, moving, leaves, ray,
    wood: (x, y, z) => { const at = cell(x, y, z); if (at < 0 || !body[at]) return false; let rim = false; beside(at, (q) => { if (!body[q]) rim = true; }); return !rim || leaf(x, y, z, 0.3); },
    /** The way of the camera from a to b in one step: what it goes through. */
    way: (a, b) => { const out = []; about(Math.min(a.x, b.x) - 1e-3, Math.min(a.y, b.y) - 1e-3, Math.min(a.z, b.z) - 1e-3, Math.max(a.x, b.x) + 1e-3, Math.max(a.y, b.y) + 1e-3, Math.max(a.z, b.z) + 1e-3, (r) => { const hit = test(r, a.x, a.y, a.z, b.x, b.y, b.z, 1, r.moves); if (hit) out.push([r, hit.tri]); }); return out; },
    /** Is the first thing one sees from here, in most directions, the back of a surface? */
    within: (p) => { let backs = 0; for (let n = 0; n < 14; n++) { if (backs + 14 - n < 9) return null; const d = AROUND[n], hit = ray(p.x, p.y, p.z, d[0], d[1], d[2], 14); if (hit && !hit.front && !hit.both) { backs += 1; if (backs >= 9) return hit.r; } } return null; },
    /** Does a surface lie between the eye and its near plane, within the picture? → the thing, or null */
    slices: (camera) => {
      const near = camera.near, th = Math.tan(camera.fov * Math.PI / 360), tw = th * camera.aspect, far = near * Math.sqrt(1 + th * th + tw * tw), p = camera.position; let found = null; m4.compose(p, camera.quaternion, v.set(1, 1, 1)); const eye = back.copy(m4).invert().elements.slice();
      about(p.x - far, p.y - far, p.z - far, p.x + far, p.y + far, p.z + far, (r) => {
        if (found) return; const s = need(r); if (!s.n) return; const q = r.inv, x = q[0] * p.x + q[4] * p.y + q[8] * p.z + q[12], y = q[1] * p.x + q[5] * p.y + q[9] * p.z + q[13], z = q[2] * p.x + q[6] * p.y + q[10] * p.z + q[14], big = far * biggest(q) + 1e-6, least = LEAST / r.scale, sheet = SHEET / r.scale; let deep = 0; stack[deep++] = 0;
        while (deep && !found) {
          const n = stack[--deep], b = n * 6, B = s.boxes; if (B[b] > x + big || B[b + 3] < x - big || B[b + 1] > y + big || B[b + 4] < y - big || B[b + 2] > z + big || B[b + 5] < z - big) continue; const l = s.links[n * 2]; if (l > 0) { stack[deep++] = s.links[n * 2 + 1]; stack[deep++] = n + 1; continue; }
          for (let i = s.links[n * 2 + 1], last = i - l; i < last && !found; i++) {
            if (s.long[i] < (s.both[i] ? sheet : least)) continue; let poly = [0, 1, 2].map((c) => { const k = i * 9 + c * 3, e = r.m, tx = s.tri[k], ty = s.tri[k + 1], tz = s.tri[k + 2], wx = e[0] * tx + e[4] * ty + e[8] * tz + e[12], wy = e[1] * tx + e[5] * ty + e[9] * tz + e[13], wz = e[2] * tx + e[6] * ty + e[10] * tz + e[14]; return [eye[0] * wx + eye[4] * wy + eye[8] * wz + eye[12], eye[1] * wx + eye[5] * wy + eye[9] * wz + eye[13], -(eye[2] * wx + eye[6] * wy + eye[10] * wz + eye[14])]; });
            for (const side of [(c) => near - c[2], (c) => c[2] * tw - c[0], (c) => c[2] * tw + c[0], (c) => c[2] * th - c[1], (c) => c[2] * th + c[1]]) { const kept = []; for (let c = 0; c < poly.length; c++) { const a = poly[c], d = poly[(c + 1) % poly.length], sa = side(a), sd = side(d); if (sa >= 0) kept.push(a); if (sa >= 0 !== sd >= 0) { const t = sa / (sa - sd); kept.push([0, 1, 2].map((h) => a[h] + (d[h] - a[h]) * t)); } } poly = kept; if (!poly.length) break; }
            if (poly.length) found = [r, i];
          }
        }
      });
      return found;
    },
    /** Is something firm, or a body of leaves, between two points? */
    between: (ax, ay, az, bx, by, bz) => { const long = Math.hypot(bx - ax, by - ay, bz - az) || 1e-6, dx = (bx - ax) / long, dy = (by - ay) / long, dz = (bz - az) / long; const hit = ray(ax, ay, az, dx, dy, dz, long); if (hit) return hit.r; if (leaves) { let much = 0; for (let t = 0.12; t < long; t += 0.25) { const at = cell(ax + dx * t, ay + dy * t, az + dz * t); if (at >= 0) much += green[at]; } if (much > 1.2) return "leaves"; } return null; },      // so much of them that seven tenths are covered
    /** What moves by itself or was pushed is looked up anew; what has begun to move is taken out of the grid. */
    stir: () => {
      scene.updateMatrixWorld(true); let grown = false;
      for (const c of crowns) { const e = c.part.matrixWorld.elements; if (!under(c.part)) { if (c.there) { crown(c, -1); grown = true; } c.rest = 0; } else if (flown(c)) { if (c.there) { crown(c, -1); grown = true; } c.many.set(c.part.instanceMatrix.array.subarray(0, c.many.length)); c.rest = 0; } else if (c.there) { if (strayed(e, c.at) > 0.5) { crown(c, -1); grown = true; c.rest = 0; c.last.set(e); } } else if (strayed(e, c.last) > 0.05) { c.rest = 0; c.last.set(e); } else if (++c.rest > 15 && e.every(Number.isFinite)) { c.at.set(e); crown(c, 1); grown = true; } } if (grown) grow();
      for (const own of meshes) {
        const part = own.part; let seen = under(part); for (let p = part; p; p = p.parent) if (!p.visible) seen = false; own.seen = seen; if (!seen) continue; const e = part.matrixWorld.elements, moved = own.last.some((w, k) => Math.abs(w - e[k]) > 1e-5), version = part.isInstancedMesh ? part.instanceMatrix.version : 0; if (!moved && version === own.version) continue; own.last.set(e); own.version = version;
        for (const r of own.all) { m4.copy(part.matrixWorld); if (part.isInstancedMesh) { part.getMatrixAt(r.n, one); m4.multiply(one); } const q = m4.elements; let same = true; for (let k = 0; k < 16; k++) if (Math.abs(q[k] - r.m[k]) > 1e-5) { same = false; break; } if (same) continue; const scale = biggest(q); if (!(scale > 1e-4) || !Number.isFinite(q[12])) { r.box.fill(1e9); r.m.set(q); r.scale = 1e-4; continue; }
          need(r); r.m.set(q); r.scale = scale; r.was = r.inv; r.inv = turnBack(q); put(r); r.fresh = true; if (!r.moves) { r.moves = true; moving.push(r); } }
      }
    },
    still: () => { for (const r of moving) if (r.fresh) { r.was = r.inv; r.fresh = false; } },
    /** A thing in words: its shape, the size and the place of the piece that was met, and the lines that made it. */
    what: (r, tri) => {
      const p = r.s.piece[tri], q = r.s.box, e = r.m, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let n = 0; n < 8; n++) { const x = q[p + (n & 1 ? 3 : 0)], y = q[p + (n & 2 ? 4 : 1)], z = q[p + (n & 4 ? 5 : 2)]; for (let k = 0; k < 3; k++) { const w = e[k] * x + e[k + 4] * y + e[k + 8] * z + e[k + 12]; b[k] = Math.min(b[k], w); b[k + 3] = Math.max(b[k + 3], w); } }
      return (r.own.part.name || r.own.part.geometry.type.replace("BufferGeometry", "shape").replace("Geometry", "")) + " " + [b[3] - b[0], b[4] - b[1], b[5] - b[2]].map((n) => n.toFixed(1)).join("x") + " at " + [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2].map((n) => n.toFixed(1)).join(" ") + (r.moves ? ", moves" : "") + (made(r.own.part) ? ", " + made(r.own.part) : "");
    } };
  return it;
};

// ── What is measured ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const most = (list, share) => { if (!list.length) return 0; const s = Float64Array.from(list).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * share))]; };
const Meter = (solid, camera) => {
  const last = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), x: 0, z: 0, there: false, wood: false }, out = { steps: 0, looks: 0, inside: 0, cut: 0, hidden: 0, turns: [], speeds: [], wild: { turn: [0], speed: [0], jump: [0] }, through: [], cuts: new Map() }, q = new THREE.Quaternion(); let count = 0, before = -1e9, inwards = false;
  return { out, last, cut: () => { last.there = false; },
    /** After every picture. rider: what the camera follows, up: how high it stands there; act: the situation; own: do the hands turn the view just now? at: seconds */
    step: (rider, up, act, own, at) => {
      const c = camera.position; count += 1; const wood = solid.wood(c.x, c.y, c.z); if (![c.x, c.y, c.z].every(Number.isFinite)) throw new Error("the camera is nowhere, " + act);
      if (last.there) {
        out.steps += 1; const hits = solid.way(last.at, c).map((hit) => solid.what(...hit)); if (wood && !last.wood) hits.push("leaves"); if (hits.length) { const one = out.through[out.through.length - 1]; if (at - before < 0.5 && one) { for (const what of hits) if (!one.what.includes(what)) one.what.push(what); one.steps += 1; } else {
          const ax = last.at.x - last.x, az = last.at.z - last.z, bx = c.x - rider.x, bz = c.z - rider.z, r0 = Math.hypot(ax, az), r1 = Math.hypot(bx, bz), ways = { [own ? "turned by hand" : "swinging round"]: Math.abs(wrap(Math.atan2(bx, bz) - Math.atan2(ax, az))) * (r0 + r1) / 2, "nearer or further": Math.abs(r1 - r0), "up or down": Math.abs(c.y - last.at.y), "carried along": Math.hypot(rider.x - last.x, rider.z - last.z) };
          out.through.push({ at: Number(at.toFixed(2)), act, by: Object.keys(ways).reduce((a, b) => ways[b] > ways[a] ? b : a), spot: [c.x, c.y, c.z].map((n) => Number(n.toFixed(2))), robot: [rider.x, rider.z].map((n) => Number(n.toFixed(2))), what: hits, steps: 1 }); } before = at; }
        const cut = solid.slices(camera); if (cut) { out.cut += 1; const what = solid.what(...cut); out.cuts.set(what, (out.cuts.get(what) || 0) + 1); }
        const hopped = Math.hypot(rider.x - last.x, rider.z - last.z) > 1, dx = c.x - last.at.x - (rider.x - last.x), dy = c.y - last.at.y, dz = c.z - last.at.z - (rider.z - last.z), far = Math.hypot(dx, dy, dz); q.copy(last.turn).conjugate().multiply(camera.quaternion); const turn = 2 * Math.asin(Math.min(1, Math.hypot(q.x, q.y, q.z))) * 180 / Math.PI / DT;
        const top = (what, much) => { if (much > out.wild[what][0]) out.wild[what] = [much, at, act]; }; if (!hopped && !own) { out.turns.push(turn); out.speeds.push(far / DT); top("turn", turn); top("speed", far / DT); } if (!hopped) top("jump", far);
        if (count % 5 === 0) { inwards = wood || !!solid.within(c) || act !== "tour" && c.y < up + 0.75 && Math.hypot(c.x - rider.x, c.z - rider.z) < 1; out.looks += 1; if (inwards) out.inside += 1; if (act !== "tour") { const rx = Math.cos(Math.atan2(c.x - rider.x, c.z - rider.z)), rz = -Math.sin(Math.atan2(c.x - rider.x, c.z - rider.z)); let gone = 0; for (const [side, y] of [[0, 0.75], [0, 0.4], [0.75, 0.4], [-0.75, 0.4], [0.4, 0.65]]) if (solid.between(c.x, c.y, c.z, rider.x + rx * side, up + y, rider.z + rz * side)) gone += 1; if (gone >= 3) out.hidden += 1; } }
      }
      last.at.copy(c); last.turn.copy(camera.quaternion); last.x = rider.x; last.z = rider.z; last.wood = wood; last.there = true; solid.still();
    } };
};
const share = (n, of) => of ? n / of * 100 : 0;
const sum = (out) => ({ through: out.through.length, inside: share(out.inside, out.looks), cut: share(out.cut, out.steps), hidden: share(out.hidden, out.looks), turn: [most(out.turns, 0.95), most(out.turns, 1)], speed: [most(out.speeds, 0.95), most(out.speeds, 1)], jump: out.wild.jump[0], wild: out.wild, seconds: out.steps * DT, events: out.through, cuts: [...out.cuts].sort((a, b) => b[1] - a[1]).slice(0, 6) });

// ── The hands ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A canvas and a controller that do what the made-up hands want; P3.view and P3.input of the game listen to them. */
const Hands = () => {
  const ears = {}, canvas = { style: {}, addEventListener: (name, run) => { (ears[name] = ears[name] || []).push(run); } }, tell = (name, event) => (ears[name] || []).forEach((run) => run(event)); let looks = null, at = [600, 340], down = false;
  const pad = { pressed: {}, last: 0, turn: 0, push: 0, steer: () => pad.turn, throttle: () => pad.push, busy: () => Math.abs(pad.turn) + Math.abs(pad.push) > 0.02, looks: (run) => { looks = run; } };
  return { canvas, pad, let: () => { if (down) { down = false; tell("pointerup", { pointerId: 1 }); } pad.turn = pad.push = 0; },
    /** wish: { throttle, steer, x, y, near (the right stick), drag: [dx, dy] of the mouse in this picture } */
    step: (wish, dt) => {
      pad.push = wish.throttle || 0; pad.turn = wish.steer || 0; if (pad.busy()) pad.last = performance.now(); if (looks) looks(wish.x || 0, wish.y || 0, wish.near || 0, dt);
      if (wish.drag) { if (!down) { down = true; at = [600, 340]; tell("pointerdown", { pointerId: 1, clientX: at[0], clientY: at[1] }); } at[0] += wish.drag[0]; at[1] += wish.drag[1]; tell("pointermove", { pointerId: 1, pointerType: "mouse", buttons: 1, clientX: at[0], clientY: at[1] }); } else if (down) { down = false; tell("pointerup", { pointerId: 1 }); }
    } };
};
/** What a streamer does, each a piece of a few seconds at a spot that suits it. at(t): what the hands do t seconds after its beginning, from: how far away from the spot it begins. */
const ACTS = {
  "corner, view slowly round": { at: "corner", long: 9.6, run: (t) => t < 1.6 ? { throttle: 1 } : t < 6.8 ? { x: 0.45, y: 0.5 * Math.sin((t - 1.6) * 2.4), near: t < 3 ? -0.7 : t < 5.4 ? 0.8 : -0.4 } : t < 7.4 ? {} : { throttle: -1 } },
  "corner, view fast round, reversing": { at: "corner", long: 7.2, run: (t) => t < 1.6 ? { throttle: 1 } : t < 3.9 ? { x: -1 } : { throttle: -1, x: t < 6 ? 0.8 : 0, steer: t > 5 ? 0.6 : 0, near: 0.5 } },
  "tree or post, view round and up and down": { at: "post", long: 9.4, run: (t) => t < 1.5 ? { throttle: 1 } : t < 5.2 ? { x: 0.65, y: t < 2.4 ? -1 : t < 4 ? 0.9 : -0.6 } : t < 5.6 ? { drag: [-26, 6] } : t < 6.2 ? {} : t < 8 ? { throttle: -1, steer: -0.35 } : { throttle: 0.9, steer: 1 } },
  "wall, turning on the spot, then along it": { at: "wall", long: 8.4, run: (t) => t < 1.5 ? { throttle: 1 } : t < 4 ? { steer: 1 } : t < 4.9 ? { steer: -0.7 } : t < 7 ? { throttle: 1 } : { throttle: 1, steer: -1 } },
  "wall, along it and sharply away": { at: "wall", skew: 0.75, long: 7.4, run: (t) => t < 3.6 ? { throttle: 1, steer: 0.12 } : t < 4.8 ? { throttle: 1, steer: -1 } : t < 6 ? { throttle: 1 } : { throttle: 1, steer: 0.9 } },
  "wall, mouse all round, reversing": { at: "wall", long: 6.6, run: (t) => t < 1.5 ? { throttle: 1 } : t < 2.6 ? { drag: [21, t < 2 ? -7 : 7] } : t < 3 ? {} : { throttle: -1, x: t < 5 ? -0.55 : 0 } },
  "end of a wall, round it": { at: "end", long: 6.8, run: (t, near) => t < near ? { throttle: 1 } : t < near + 1.2 ? { throttle: 0.8, steer: 1 } : t < near + 2.4 ? { throttle: 1 } : t < near + 3.6 ? { throttle: 0.8, steer: 1 } : { throttle: 1 } },
  "narrow gap, through it and back": { at: "gap", long: 8.6, run: (t) => t < 3 ? { throttle: 1 } : t < 4.3 ? { steer: 1 } : t < 7 ? { throttle: 1 } : { throttle: 0.7, steer: -1 } },
  "edge, view round, reversing": { at: "edge", long: 7.2, run: (t) => t < 1.6 ? { throttle: 1 } : t < 4.4 ? { x: 0.85, y: Math.sin(t * 3) * 0.6 } : { throttle: -1, x: t < 5.6 ? -0.6 : 0 } },
  "straight on, sharp turn, circle": { at: "run", long: 9.4, run: (t) => t < 3.2 ? { throttle: 1 } : t < 3.9 ? { throttle: 1, steer: 1 } : t < 5.4 ? { throttle: 1 } : { throttle: 0.9, steer: -0.8 } },
  "nearer, corner, view round, reversing": { at: "corner", mode: 1, long: 6.6, run: (t) => t < 1.6 ? { throttle: 1 } : t < 4.2 ? { x: -0.9, y: 0.4 * Math.sin(t * 3) } : { throttle: -1, steer: 0.3 } },
};
/** Spots that suit each of them, found by what stands there: how far it is free in eight directions, and whether that is high enough to hide the robot. */
const Spots = (P3, world, solid, size, reach, chance) => {
  const free = (x, z) => P3.gap(world, x, z) >= 0.985, clear = (x, z, a, far) => { let s = 0; while (s < far && free(x + Math.sin(a) * (s + 0.25), z + Math.cos(a) * (s + 0.25))) s += 0.25; return s; }, tall = (x, z, a, far) => { for (const y of [1.6, 2.6]) { if (solid.ray(x, y, z, Math.sin(a), 0, Math.cos(a), far)) return true; for (let s = 0.5; s < far; s += 0.4) if (solid.wood(x + Math.sin(a) * s, y, z + Math.cos(a) * s)) return true; } return false; };
  const found = { corner: [], wall: [], post: [], edge: [], end: [], gap: [], run: [] };
  for (let x = -size.width / 2 + 1; x < size.width / 2; x += 0.5) for (let z = -size.depth / 2 + 1; z < size.depth / 2; z += 0.5) {
    if (!free(x, z) || reach && !reach(x, z)) continue; const go = []; for (let n = 0; n < 8; n++) go.push(clear(x, z, n * TAU / 8, 9));
    for (let n = 0; n < 8; n++) {
      const a = n * TAU / 8, back = go[(n + 4) % 8], left = go[(n + 2) % 8], right = go[(n + 6) % 8], spot = { x, z, a, back };
      if (go[n] >= 8.5 && back >= 1) found.run.push(spot); if (back < 2.5) continue;
      if (go[(n + 1) % 8] <= 0.5 && go[(n + 7) % 8] <= 0.5 && go[n] <= 0.75) { if (tall(x, z, a + TAU / 8, 2.4) || tall(x, z, a - TAU / 8, 2.4)) found.corner.push(spot); }
      else if (go[n] <= 0.25 && left >= 2.5 && right >= 2.5) { const near = size.width / 2 - Math.abs(x) < 1.8 || size.depth / 2 - Math.abs(z) < 1.8 || world.edge && world.edge(x, z) < 1.4; const past = (side) => { const px = x + Math.cos(a) * side, pz = z - Math.sin(a) * side; return free(px, pz) && clear(px, pz, a, 3) >= 2.5; }; (near ? found.edge : !tall(x, z, a, 2.4) ? [] : past(2.4) && past(-2.4) ? found.post : found.wall).push(spot); }
      else if (left <= 0.75 && right <= 0.75 && go[n] >= 3) { if (tall(x, z, a + TAU / 4, 2.4) || tall(x, z, a - TAU / 4, 2.4)) found.gap.push(spot); }
      else if (go[n] >= 5 && right <= 0.5 && go[(n + 7) % 8] >= 2 && tall(x, z, a - TAU / 4, 2.2)) { const s = Math.sin(a), c = Math.cos(a); for (let far = 1; far < 4; far += 0.5) if (clear(x + s * far, z + c * far, a - TAU / 4, 3) >= 3) { found.end.push({ ...spot, far }); break; } }      // what stands to its right ends ahead of it (steering to the right turns towards smaller angles)
    }
  }
  return { found, pick: (what) => { for (const name of [what, "corner", "wall", "edge", "post", "run"]) if (found[name].length) { const x = (chance() - 0.5) * size.width, z = (chance() - 0.5) * size.depth, a = chance() * TAU; let best = null, least = Infinity; for (const spot of found[name]) { const far = Math.hypot(spot.x - x, spot.z - z) + Math.abs(wrap(spot.a - a)); if (far < least) { least = far; best = spot; } } return { ...best, what: name }; } return null; } };      // the one nearest to a place drawn by lot: when a place is changed a little, nearly all of them stay where they were
};

// ── A round, whoever drives ──────────────────────────────────────────────────────────────────────────────────────────────────
/** stage: { name, solid, camera, rider, start, size, world, reach, P3, view, hands, up(), open() (the first picture), place(spot) (puts what drives somewhere, the camera behind it), look(), hold(on) (somebody drives), mode(n),
      drive(auto, wish) (one step of the robot, the bodies and what moves), tour(seconds) or null } → what was measured */
const play = (stage, how) => {
  const meter = Meter(stage.solid, stage.camera), { rider, hands, view } = stage; let t = 0;
  if (how === "auto") { stage.hold(false); stage.open(); meter.step(rider, stage.up(), "the first seconds", false, 0); while (t < SECONDS) { clock += DT * 1000; t += DT; stage.drive(true); stage.look(); meter.step(rider, stage.up(), t < 3.6 && stage.glides ? "the first seconds" : "auto mode", false, t); } }
  if (how === "tour") { for (; t < 60; t += DT) { clock += DT * 1000; if (!stage.tour(t)) break; meter.step(rider, 0, "tour", false, t); } }
  const go = (seconds, act, drives = true) => { for (const end = t + seconds; t < end; t += DT) { clock += DT * 1000; if (drives) stage.drive(true); stage.look(); if (act) { if (Math.hypot(...["x", "y", "z"].map((k) => stage.camera.position[k] - meter.last.at[k])) > 1.5) meter.cut(); meter.step(rider, stage.up(), act, false, t); } } };      // where it cannot fly to a new view it is there at once, and that is no flight
  if (how === "front") { stage.hold(false); stage.open(); go(6, ""); for (const seconds of [7, 2]) { meter.step(rider, stage.up(), "in front of the robot", false, t); stage.front(true); go(seconds, "in front of the robot", false); stage.front(false); go(5, "after that"); } }
  if (how === "above") { stage.hold(false); stage.open(); go(4, ""); meter.step(rider, stage.up(), "from above", false, t); stage.mode(2); go(Math.min(20, SECONDS), "from above"); stage.mode(0); }
  if (how === "hand") {
    const chance = dice(77), spots = Spots(stage.P3, stage.world, stage.solid, stage.size, stage.reach, chance); stage.hold(true);
    for (let round = 0; round < ROUNDS; round++) for (const [name, act] of Object.entries(ACTS)) {
      const spot = spots.pick(act.at); if (!spot) continue; const back = Math.min(spot.back, 3.4), a = spot.a; hands.let(); view.back(); stage.mode(act.mode || 0);
      stage.place({ x: spot.x - Math.sin(a) * back, z: spot.z - Math.cos(a) * back, heading: a + (act.skew || 0) * (chance() < 0.5 ? 1 : 0.6) }); for (let n = 0; n < 150; n++) { clock += DT * 1000; hands.step({}, DT); stage.look(); } meter.cut();      // it has stood there for a while: the camera is at rest behind it
      const near = (back + (spot.far || 0) + 0.4) / Math.max(2, stage.speed); let began = t; for (; t - began < act.long; t += DT) { clock += DT * 1000; const wish = act.run(t - began, near); hands.step(wish, DT); stage.drive(false, wish); stage.look(); meter.step(rider, stage.up(), name + (spot.what === act.at ? "" : " (" + spot.what + ")"), view.free(), t); }
    }
    hands.let(); view.back(); stage.mode(0); stage.hold(false);
  }
  return sum(meter.out);
};

// ── VacuumAdventure ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const pen = () => new Proxy({}, { get: (own, name) => name in own ? own[name] : name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" || name === "getImageData" ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : () => ({ addColorStop() {} }), set: (own, name, value) => { own[name] = value; return true; } });
const document = { createElement: () => { const g = pen(); return { width: 1, height: 1, style: {}, getContext: () => g, addEventListener() {} }; }, body: {} };
globalThis.document = document; globalThis.getComputedStyle = () => ({ fontFamily: "sans-serif" });
const window = globalThis.window = { P3: null, HOME: {}, SFX: null, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, addEventListener() {} };
const script = (file, ...names) => vm.compileFunction(read(file), names, { filename: file });
script("static/js/play3d.js", "window", "document")(window, document); window.P3.geometry = geometry;
const P3 = globalThis.P3 = window.P3, page = read("templates/overlays/home.html"), parts = [...page.match(/for part in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
const sold = fs.existsSync(path.join(root, "paid/home/levels.json")) ? JSON.parse(read("paid/home/levels.json")).levels : {};      // the levels that are sold lie on the owner's computer only
let HOME, own = [];
const load = (key) => { HOME = window.HOME = {}; own = sold[key] || []; for (const part of parts) script("static/js/games/home_" + part + ".js", "window", "document")(window, document); for (const file of own) if (file.startsWith("js/")) script("paid/home/" + file.replace(".kit.js", ".js"), "window", "document")(window, document); };
const lies = (name) => { const free = "static/models/home/" + name; if (fs.existsSync(path.join(root, free))) return free; if (own.includes(name)) return "paid/home/" + name; throw new Error("missing: " + name); };
load("");
const again = (file, what) => { throw new Error(file + " was rebuilt, find this again: " + what); }, line = (text, what, must = true) => { const found = text.match(what); if (!found && must) again("home.js", what); return found ? found[1] + "\n" : ""; };
const game = read("static/js/games/home.js"), number = (what) => new Function("return " + line(game, what))();
const MUCH = number(/MUCH = (\{.*?\})/), PACE = number(/PACE = (\{.*?\})/), BUDGET = number(/clean\(bx, bz, rider\.heading, r, (\d+) \* dt/);
const ride_ = new Function("P3", "HOME", "PACE", "place", "next", "return " + line(game, /rider = Object\.assign\((P3\.Rider\(.*?place\.drive \|\| \{\}\)\)), place\.start\)/)), lanes_ = new Function("P3", "HOME", "place", "floor", "nav", "return " + line(game, /lanes = (P3\.Lanes\(.*?\));\n/));
/* The camera of the game itself: the lines of home.js that keep what it knows (the angle it turns to, how far it has come down), glide() and look(), run here with the place and the robot of this check. */
const eyes = "with (env) { " + line(game, /\n    (let waiting = [^\n]*)/) + line(game, /\n    (const swing = [^\n]*)/, false) + line(game, /\n    (let guard = [^\n]*)/, false) + line(game, /\n    (let surveyed = [^\n]*)/) + line(game, /\n    (const seat = [^\n]*)/) + line(game, /\n    (const core = [^\n]*)/, false) + line(game, /\n    (function glide\(more\) \{[\s\S]*?\n    \})/) + line(game, /\n    (function look\(now, dt\) \{[\s\S]*?\n    \})/)
  + "return { look: look, open: function () { " + line(game, /(arrive = 0; place\.eye\.step\(.*?glide\(0\);)/) + " }, set: function () { " + line(game, /(swing\.set\(rider\.heading \+ Math\.PI\);|turn = rider\.heading \+ Math\.PI; swing = [^;]*;)/) + " }, room: function* () { " + line(game, /(guard = yield\* HOME\.guard\([^;]*;)/, false) + " }, here: function () { arrive = 1; if (typeof guard !== 'undefined' && guard) guard.begin(); " + line(game, /arrive = 0; (place\.eye\.step\([^;]*;)/) + " }, hold: function (now) { handled = now; }, mode: function (n) { mode = n; }, front: function (on) { garage = on; if (on) { " + line(game, /(let best = -1e9; for \(let n = 0; n < 24; n\+\+\) \{.*?corner = a; \} \})/) + " } arrive = 0; } }; }";
const library = { models: { loadAsync: async (file) => ({ scene: Firm.model(path.join(root, lies("things/" + path.basename(file)))) }) }, pictures: { loadAsync: async (file) => { lies(file.replace(/^\/static\/models\/home\//, "")); return new THREE.Texture(); } } };
const LOOKS = new Proxy({}, { get: (mine, name) => mine[name] || (mine[name] = new THREE.MeshPhysicalMaterial()) }), uniform = (value) => ({ value }), sun = new THREE.DirectionalLight(), quiet = { run() {}, hit() {}, liquid() {}, ear() {}, stop() {} };
const sky = { light: sun, sun: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), shine: uniform(new THREE.Vector3(1, 1, 1)), around: uniform(new THREE.Vector3(1, 1, 1)), night: 0, dusk: 0.4, hour: 18 };
const run = async (steps) => { let step = steps.next(); while (!step.done) step = steps.next(step.value && step.value.then ? await step.value : undefined); return step.value; };      // a generator, the way P3.build runs it
const ROOMS = {};                                                 // places of this check itself

const visit = async (key) => {
  if (!ROOMS[key]) load(key); const kit = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900), fine: true, tall: false, over: { x: 1, y: 1 }, lead: 0, renderer: { domElement: { height: 720 }, toneMappingExposure: 1, shadowMap: {}, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, render() {} } }, camera = kit.camera;
  const site = HOME.site(THREE, { kit, C, sky, extras: null, sound: quiet, library, seed: 4711, much: MUCH.small, taken() {} }), place = ROOMS[key] ? ROOMS[key](site) : await run(HOME.PLACES[key](site)); site.again(20261222); place.dirty(); if (place.ready) place.ready(); if (!ROOMS[key]) await run(HOME.firm(THREE, C, place, site));
  const { floor, litter, nav, start } = place, ride = HOME.RIDES && HOME.RIDES[place.mode] ? HOME.RIDES[place.mode](THREE, LOOKS) : null, results = {};
  const rider = Object.assign(ride_(P3, HOME, PACE, place, { size: "medium" }), start), told = { cut: 0, party: 0, wild: 0, storm: 0, share: 0.2, rider, ride, steer: 0, up: 0, moves: 0, work: 0, fast: 0 };
  for (let n = 0; n < 8; n++) place.shadows(n); place.step(0.01, 0, told);
  const skip = new Set([litter && litter.group, place.lawn && place.lawn.group, ...(floor && floor.meshes || [])].filter(Boolean)), loose = new Set(place.bodies.loose.map((one) => one.item)), solid = Solid(site.root, place, skip, loose);
  const hands = Hands(), view = P3.view(hands.canvas, hands.pad), input = P3.input(hands.pad), state = { autopilot: true, enabled: true, heat: 0, phase: "play" }, env = { THREE, P3, HOME, kit, told, camera, view, input, rider, place, site, state, wrap, garage: false, corner: 0, up: 0, hue: 0, TAU }, eye = new Function("env", eyes)(env); await run(eye.room());
  let lanes = null, frame = 0, held = false; const fresh = () => { lanes = lanes_(P3, HOME, place, floor, nav); };
  const settle = (spot) => { Object.assign(rider, { x: spot.x, z: spot.z, heading: spot.heading || 0, speed: 0, vx: 0, vz: 0 }); eye.set(); };
  const stage = { name: key, solid, camera, rider, start, size: place, world: place.world, reach: place.reach, P3, view, hands, speed: place.speed, glides: true, up: () => place.dip && place.dip.on ? place.dip.y : place.ground(rider.x, rider.z), look: () => eye.look(clock, DT), hold: (on) => { held = on; state.autopilot = !on; if (!on) eye.hold(-1e9); }, mode: eye.mode, front: eye.front,
    open: () => { settle(start); view.back(); eye.mode(0); eye.open(); }, place: (spot) => { settle(spot); eye.here(); },
    tour: () => { eye.mode(3); eye.look(clock, DT); eye.mode(0); if (frame++ % 3 === 0) { place.step(3 * DT, clock / 1000, told); solid.stir(); } return true; },
    drive: (auto) => {
      frame += 1; if (auto && frame % 24 === 1) nav.survey(); const way = auto ? place.layer && place.layer.out && place.layer.out(rider) || lanes.step(clock, DT, rider) : { throttle: input.throttle(), steer: input.steer() }, sin = Math.sin(rider.heading), cos = Math.cos(rider.heading); if (held && input.busy()) eye.hold(clock);
      if (!(place.takes && place.takes(DT, rider, way.throttle))) {
        if (auto && !(place.layer && place.layer.below)) { const bx = rider.x + sin * HOME.BRUSH.z, bz = rider.z + cos * HOME.BRUSH.z, took = floor.clean(bx, bz, HOME.BRUSH.r, BUDGET * DT * Math.max(1, (place.speed || 4.2) / 4.5)); if (took > 0) place.swept(bx, bz, rider.heading, HOME.BRUSH.r, took, rider, 1); }
        rider.boost = 1; for (let k = 0; k < 2; k++) rider.step(DT / 2, way.throttle, way.steer, place.layer ? place.layer.world(rider) : place.world); if (auto) litter.step(DT, rider, 1);
      }
      if (place.bodies.loose.some((one) => one.body.sleepState !== C.Body.SLEEPING || Math.hypot(one.body.position.x - rider.x, one.body.position.z - rider.z) < 4 + one.body.boundingRadius)) place.bodies.step(DT, rider); if (frame % 3 === 0) {      // while everything loose sleeps far away there is nothing to count, and that is most of the work
        told.steer = way.steer; told.moves = Math.min(1, Math.hypot(rider.vx, rider.vz) / 4.2); told.up = stage.up(); place.step(3 * DT, clock / 1000, told); solid.stir(); }
    } };
  for (const shape of SHAPES) { kit.tall = shape === "tall"; camera.aspect = kit.tall ? 9 / 16 : 16 / 9; camera.fov = 50; camera.updateProjectionMatrix(); window.innerWidth = kit.tall ? 720 : 1280; window.innerHeight = kit.tall ? 1280 : 720;
    for (const how of HOWS) { if (how === "tour" && shape !== SHAPES[0] || how === "above" && place.clip) continue; if (how !== "hand" && how !== "tour") { floor.wipe(0, 0, 200); litter.clear(); site.again(20261222); place.dirty(); fresh(); } results[how + " " + shape] = play(stage, how); } }
  site.away(); return results;
};

// ── Station Shine ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const deck = (key) => {
  const text = read("static/js/games/shine.js"), take = (what, must = true) => { const found = text.match(what); if (!found && must) again("shine.js", what); return found ? found[1] + "\n" : ""; }, R = new Function("return " + take(/RADII = (\{.*?\})/))().medium, SHAPE = new Function("return " + take(/const SHAPE = (\[.*?\]);/))(), HEART = Number(take(/HEART = ([\d.]+)/));
  if (!window.SHINE_DECKS) for (const file of ["shine_decks_more", "shine_decks"]) script("static/js/games/" + file + ".js", "window", "P3", "SFX")(window, P3, { sample() {} });
  const world = { radius: R - 0.45, rounds: [], boxes: [P3.box(0, -(R - 0.5) - 0.15, 2.15, 0.45, 0)], soft: [] }, firm = { radius: 1e9, rounds: world.rounds, boxes: world.boxes }, scene = new THREE.Scene(), place = new THREE.Group(), paint = (colour) => new THREE.MeshStandardMaterial({ color: colour }); scene.add(place);
  const mesh = (parent, shape, material, x, y, z) => { const m = new THREE.Mesh(shape, material); m.position.set(x, y, z); parent.add(m); return m; }, look = { shell: paint(1), shellBoth: paint(1), metal: paint(2), dark: paint(3), accent: paint(4), second: paint(5), line: paint(6), warm: paint(7), colours: null }; look.shellBoth.side = THREE.DoubleSide;
  const still = new THREE.Group(); scene.add(still); const deck = mesh(scene, new THREE.CircleGeometry(R, 128), look.dark, 0, 0, 0); deck.rotation.x = -Math.PI / 2; const core = mesh(scene, new THREE.SphereGeometry(0.98, 40, 28), look.warm, 0, HEART, 0); mesh(still, new THREE.BoxGeometry(4.3, 4.6, 0.9), look.shell, 0, 2.3, -(R - 0.5) - 0.15);      // the deck itself, the heart of the station, and the frame of the airlock (shine.js builds them itself)
  const decks = window.SHINE_DECKS({ THREE, R, HEART, look, place, solid: paint, dice, planet: { x: 400, y: 70, z: -560 }, put: mesh, block: (w, h, d) => new THREE.BoxGeometry(w, h, d), turned: (points, sides) => new THREE.LatheGeometry(points.map((p) => new THREE.Vector2(p[0], p[1])), sides || 32), texture: () => null, paint: () => null, firmly: (x, z, r) => world.rounds.push({ x, z, r }), wall: (x, z, hx, hz, turn) => world.boxes.push(P3.box(x, z, hx, hz, turn)), corner() {}, loose: (m) => m });
  look.colours = decks.looks[key]; const built = decks.build(key), side = Math.ceil(R * 2), START = { x: R * 0.15, z: R * 0.26, heading: Math.atan2(-0.15, -0.26) }, BRUSH = { z: 1.02, r: 1.22 }, rider = Object.assign(P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE }), START);
  const floor = P3.Floor(THREE, { width: side, depth: side, cell: 0.25, most: 12, relief: [0.012, 0.09], bump: 1.8, thick: 6, sticky: 2.5, looks: [{}, {}] }), nav = P3.Nav(floor, world, 1.3, side, side), reach = P3.Reach(world, SHAPE, BRUSH, side, side, START); floor.shape((x, z) => { const gap = P3.gap(world, x, z); return gap > 0.02 && reach(x, z) ? Math.min(1, 0.55 + gap / 0.3) : 0; });
  const kit = { tall: false }, camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 900), size = { width: side, depth: side }, solid = Solid(scene, size, new Set(), new Set()), hands = Hands(), input = P3.input(hands.pad), view = Object.assign(P3.view(hands.canvas, hands.pad), new Function("return " + take(/P3\.view\(o\.canvas, o\.pad\), (\{[^}]*\})/))()), told = { rider, waves: [], wind: { x: 0, z: 0 }, loose: [], podOver: () => false, felt() {}, camera, wild: 0, share: 0.2, beat: 0 };
  const from = text.indexOf("      const tall = kit.tall;\n      camera.fov +="), to = text.indexOf("      if (window.SHINE.live && window.SHINE.live.look)"); if (from < 0 || to < from) again("shine.js", "the camera, from \"const tall = kit.tall\" to \"window.SHINE.live\"");
  const eye = new Function("env", "with (env) { " + take(/\n    (const gaze = [^\n]*)/) + take(/\n    (const swing = [^\n]*)/, false) + take(/\n    (let guard = [^\n]*)/, false) + take(/\n    (function\* shelter\(\) \{[\s\S]*?\n    \})\n/, false) + "return { look: function (now, dt) { " + text.slice(from, to) + " }, room: typeof shelter === 'undefined' ? null : shelter, guard: function () { return guard; } }; }"), env = { scene, deck, still, place, core, loose: [], deckNow: built, scene_: told, START, THREE, P3, kit, camera, view, input, rider, wrap, R, firm, world, floor, wild: 0, handled: -1e9, mode: 0, orbit: 0, HEART, TAU }, seen_ = eye(env), look_ = seen_.look, results = {}; if (seen_.room) for (const part of seen_.room()) void part;
  let auto = null, frame = 0, held = false; const settle = (spot) => { Object.assign(rider, { x: spot.x, z: spot.z, heading: spot.heading || 0, speed: 0, vx: 0, vz: 0 }); view.turn = null; view.over = 0; };
  const stage = { name: "shine:" + key, solid, camera, rider, start: START, size, world, reach, P3, view, hands, speed: 5.4, glides: false, up: () => 0.2, look: () => look_(clock, DT), hold: (on) => { held = on; if (!on) env.handled = -1e9; }, mode: (n) => { env.mode = n; }, open: () => { settle(START); view.back(); env.mode = 0; for (let n = 0; n < 120; n++) look_(clock, DT); }, place: settle,
    tour: () => { env.mode = 3; look_(clock, DT); env.mode = 0; if (frame++ % 3 === 0) { built.step(clock, 3 * DT, clock / 1000, told); solid.stir(); } return true; },
    drive: (alone) => {
      frame += 1; if (alone && frame % 24 === 1) nav.survey(); const way = alone ? auto.step(clock, DT, rider) : { throttle: input.throttle(), steer: input.steer() }; if (held && input.busy()) env.handled = clock; rider.step(DT, way.throttle, way.steer, world); if (alone) floor.clean(rider.x + Math.sin(rider.heading) * BRUSH.z, rider.z + Math.cos(rider.heading) * BRUSH.z, BRUSH.r, 7 * DT / (floor.cell * floor.cell));
      if (frame % 3 === 0) { built.step(clock, 3 * DT, clock / 1000, told); solid.stir(); }
    } };
  for (const shape of SHAPES) { kit.tall = shape === "tall"; camera.aspect = kit.tall ? 9 / 16 : 16 / 9; camera.updateProjectionMatrix(); for (const how of HOWS) { if (how === "tour" && shape !== SHAPES[0] || how === "front") continue; if (how !== "hand" && how !== "tour") { floor.wipe(0, 0, 200); floor.fill(() => 0.9); auto = P3.Auto(floor, world, nav, { shape: SHAPE, width: side, depth: side, speed: 5.4, turn: 2.5, brush: BRUSH, random: dice(7) }); } results[how + " " + shape] = play(stage, how); } }
  return results;
};

// ── The check itself is checked: a made-up room with a wall in it ────────────────────────────────────────────────────────────
ROOMS.room = (site) => {
  const W = 30, D = 22, H = 9, paint = new THREE.MeshStandardMaterial(), world = site.world, box = (x, y, z, w, h, d, look) => site.mesh(new THREE.BoxGeometry(w, h, d), look || paint, x, y, z);
  box(0, -0.1, 0, W, 0.2, D); for (const s of [-1, 1]) { box(s * (W / 2 + 0.2), H / 2, 0, 0.4, H, D); box(0, H / 2, s * (D / 2 + 0.2), W, H, 0.4); } world.edge = null; world.radius = 200;
  const wall = (x, z, hx, hz, high) => { box(x, high / 2, z, hx * 2, high, hz * 2); site.tall(x, z, hx, hz, high); }; wall(0, -4.5, 0.25, 6.5, 8); wall(-8, 2, 3, 0.4, 5); wall(8, 3, 0.45, 0.45, 9);      // an inner wall with a way round its end, a shelf, a post
  for (const s of [-1, 1]) { world.boxes.push(P3.box(s * (W / 2 + 0.5), 0, 0.5, D, 0), P3.box(0, s * (D / 2 + 0.5), W, 0.5, 0)); }
  const start = { x: 5, z: 8, heading: -2 }, laid = site.floor({ width: W, depth: D, start }), bodies = HOME.bodies(C, world, { width: W, depth: D }), litter = { group: new THREE.Group(), step() {}, clear() {}, much: 0 };
  return Object.assign({ mode: "", width: W, depth: D, high: H, speed: 4.2, world, bodies, litter, dirty: () => laid.floor.fill(() => 0.8), ground: () => 0, step() {}, shadows() {}, swept() {}, eye: HOME.eye(site.kit, { width: W, depth: D, high: H, walls: site.low, loose: bodies.loose }), tour: (t) => { const a = t * 0.1; return [9 + Math.sin(a) * 2.5, 5, 7.5 + Math.cos(a) * 2, 0, 1, 0]; } }, laid);
};
const proof = () => {
  const scene = new THREE.Scene(), paint = new THREE.MeshStandardMaterial(), glass = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.2 }), sheet = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), box = (w, h, d, x, y, z, look) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), look || paint); m.position.set(x, y, z); scene.add(m); return m; };
  box(40, 0.2, 30, 0, -0.1, 0); box(1, 6, 12, 0, 3, 0); box(0.1, 4, 4, 6, 2, 0, glass); const lamp = box(0.8, 0.8, 0.8, 10, 3, 0), taken = box(0.8, 0.8, 0.8, 10, 3, 12); box(0.1, 0.1, 0.1, -4, 2, 0);
  const leaf = new THREE.PlaneGeometry(0.4, 0.4), crown = new THREE.InstancedMesh(leaf, sheet, 900), chance = dice(5), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); for (let n = 0; n < 900; n++) { const y = 1 - 2 * (n + 0.5) / 900, a = n * 2.399963, r = Math.sqrt(1 - y * y); m.compose(new THREE.Vector3(-10 + Math.cos(a) * r * 2, 4 + y * 2, Math.sin(a) * r * 2), q.setFromEuler(e.set(chance() * 6, chance() * 6, 0)), new THREE.Vector3(1, 1, 1)); crown.setMatrixAt(n, m); } scene.add(crown);      // a hollow ball of leaves
  const lone = new THREE.Mesh(leaf, sheet); lone.position.set(-4, 2, 3); scene.add(lone);
  const bent = (line) => { const look = new THREE.MeshStandardMaterial(); look.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", line); }; return look; }; box(0.6, 4, 4, 15, 2, 4, bent("vec3 stood = spots(gl_VertexID); vec3 transformed = stood;")); box(0.6, 4, 4, 15, 2, -4, bent("vec3 transformed = position; transformed.x += 0.01 * sin(position.y);"));
  const solid = Solid(scene, { width: 40, depth: 30 }, new Set(), new Set()), camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 100), robot = { x: 0, z: 0 };
  const fly = (points, seconds, at = [0, 0], see = null, each = null) => { const meter = Meter(solid, camera); robot.x = at[0]; robot.z = at[1]; const steps = Math.round(seconds / DT); for (let n = 0; n <= steps; n++) { const t = n / steps * (points.length - 1), k = Math.min(points.length - 2, Math.floor(t)), f = t - k; camera.position.set(...[0, 1, 2].map((c) => points[k][c] + (points[k + 1][c] - points[k][c]) * f)); camera.lookAt(...(see || [at[0], 0.6, at[1]])); if (each) each(n * DT); meter.step(robot, 0, "proof", false, n * DT); } return sum(meter.out); };
  let r = fly([[-5, 2, 4], [5, 2, 4]], 2, [3, 4]); check("proof: a flight through a wall is one flight through it", r.through === 1 && r.events[0].what[0].startsWith("Box 1.0x6.0x12.0"), JSON.stringify(r.events)); check("proof: and for a moment the camera is in it", r.inside > 5 && r.inside < 20 && r.cut > 0, r.inside.toFixed(1) + " % inside, " + r.cut.toFixed(1) + " % cut"); check("proof: until then the wall hides the robot", r.hidden > 40 && r.hidden < 70, r.hidden.toFixed(0) + " %");
  r = fly([[-5, 2, 8], [5, 2, 8]], 2, [0, 10]); check("proof: past its end is not through it", r.through === 0 && r.inside === 0 && r.cut === 0 && r.hidden === 0, JSON.stringify(r)); check("proof: speed", Math.abs(r.speed[0] - 5) < 0.01 && Math.abs(r.jump - 5 / 60) < 0.001, r.speed + " " + r.jump);
  r = fly([[0.57, 2, 0], [0.57, 2, 1]], 1, [0, 0], [-9, 2, 0.5]); check("proof: so near before a wall that the near plane cuts it open", r.through === 0 && r.cut > 95, r.cut.toFixed(0) + " %"); r = fly([[0.70, 2, 0], [0.70, 2, 1]], 1, [0, 0], [-9, 2, 0.5]); check("proof: a little further away it does not", r.cut === 0 && r.inside === 0, r.cut.toFixed(0) + " %");
  r = fly([[5, 2, 0], [7, 2, 0]], 1, [5, 9]); check("proof: glass does not count", r.through === 0 && r.cut === 0, JSON.stringify(r.events)); r = fly([[-4, 2, -1], [-4, 2, 4]], 1, [-3, 9]); check("proof: neither do a crumb and a single leaf", r.through === 0, JSON.stringify(r.events));
  r = fly([[-14, 4, 0], [-6, 4, 0]], 2, [-9, 8]); check("proof: a ball of leaves is one body, also where it is hollow", r.through === 1 && r.events[0].what[0] === "leaves" && r.inside > 40 && r.inside < 65, r.through + " times, " + r.inside.toFixed(0) + " % inside"); r = fly([[-10, 4, 6], [-10, 4, 5.9]], 1, [-10, -6]); check("proof: and it hides what is behind it", r.hidden > 90, r.hidden.toFixed(0) + " %");
  r = fly([[10, 3, 3], [10, 3, 3]], 2, [12, 9], null, (t) => { lamp.position.z = t * 3; solid.stir(); }); check("proof: a lamp that swings through a camera that stands still", r.through === 1 && r.events[0].what[0].includes("moves"), JSON.stringify(r.events)); r = fly([[10, 3, -3], [10, 3, 3]], 1, [12, 9]); check("proof: and where it hung before there is nothing", r.through === 0, JSON.stringify(r.events));
  scene.remove(taken); solid.stir(); r = fly([[8, 3, 12], [12, 3, 12]], 1, [12, 9]); check("proof: nor where something stood that was taken away", r.through === 0, JSON.stringify(r.events));
  r = fly([[13, 2, 4], [17, 2, 4]], 1, [15, 9]); check("proof: what its shader puts somewhere else does not count", r.through === 0 && r.inside === 0, JSON.stringify(r.events)); r = fly([[13, 2, -4], [17, 2, -4]], 1, [15, 9]); check("proof: what its shader only bends does", r.through === 1, JSON.stringify(r.events));
  // What the game itself knows of a room (P3.air) that changes after it was measured: a gift that is thrown in and taken away again, a box that is shown later, one that moves. (Where a thing stood when the
  // room was measured stays closed when it has gone: the camera has a little less room there, it does not fly through anything.) Only where the script that is measured has it.
  if (window.P3.air) {
    const root = new THREE.Group(), block = (x, z, shown = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 3, 1.6), paint); m.position.set(x, 1.5, z); m.visible = shown; root.add(m); return m; }, floor = new THREE.Mesh(new THREE.BoxGeometry(24, 0.2, 24), paint); floor.position.y = -0.1; root.add(floor);
    const late = block(-6, -6, false), slides = block(-6, 6), loose = []; block(0, 0); const build = window.P3.air(THREE, root, { x: [-12, 12], y: [-1, 7], z: [-12, 12], loose, free: [[0, 1, 9]] }); let step = build.next(); while (!step.done) step = build.next(); const air = step.value;
    const room = (x, z) => { root.updateMatrixWorld(true); air.look(x, z, [x, 1.5, z]); return air.at(x, 1.5, z); }, tell = (list) => list.map((n) => n.toFixed(2)).join(" "); let r = [room(0, 0), room(-6, 6), room(-6, -6), room(6, 6)]; check("proof: the game knows where there is room", r[0] < 0.1 && r[1] < 0.1 && r[2] > 0.8 && r[3] > 0.8, tell(r));
    late.visible = true; slides.position.x = 1.5; const thrown = block(6, 6), one = { item: thrown, body: { velocity: { x: 0, y: 0, z: 0 }, position: thrown.position } }; loose.push(one); r = [room(6, 6), room(-6, -6), room(1.5, 6)]; check("proof: and what is thrown in, shown or moved later", r.every((n) => n < 0.1), tell(r));
    loose.splice(0, 1); root.remove(thrown); r = [room(6, 6)]; check("proof: and that it is gone when it is taken away", r[0] > 0.8, tell(r));
  }
  let turned = 0; const meter = Meter(solid, camera); camera.position.set(12, 3, -8); for (let n = 0; n <= 60; n++) { camera.lookAt(12 + Math.sin(turned) * 5, 3, -8 + Math.cos(turned) * 5); turned += Math.PI / 4 / 60; meter.step({ x: 12, z: -6 }, 0, "proof", false, n * DT); } r = sum(meter.out); check("proof: how fast the picture turns", Math.abs(r.turn[0] - 45) < 0.5, r.turn[0].toFixed(1) + " degrees a second");
};

// ── All of them ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const NAMED = words.filter((word) => !["auto", "hand", "tour", "front", "above", "wide", "tall", "free", "shine", "proof"].includes(word)), decksOf = () => [...read("static/js/games/shine_decks.js").matchAll(/ORDER = \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((k) => "shine:" + k[1])), places = [...new Set([...HOME.ORDER, ...Object.keys(sold)])].filter((name) => HOME.PLACES[name] || sold[name]);
let jobs = NAMED.slice(); if (words.includes("free")) jobs.push("room", ...places.filter((name) => !sold[name])); if (words.includes("shine")) jobs.push(...decksOf()); if (!jobs.length && !words.includes("proof")) jobs = ["room", ...places, ...decksOf()];
for (const name of jobs) if (!(name in ROOMS) && !places.includes(name) && !decksOf().includes(name)) throw new Error("no such place: " + name + ". There are: " + ["room", ...places, ...decksOf()].join(" "));
proof();
const f = (n, digits = 0) => n.toFixed(digits), head = "place".padEnd(16) + "who".padEnd(11) + "through  inside%  cut%  hidden%   turning p95/most   speed p95/most   jump"; if (jobs.length) console.log(head);
for (const name of jobs) {
  const began = process.hrtime.bigint(); let results; try { results = name.startsWith("shine:") ? deck(name.slice(6)) : await visit(name); } catch (error) { failed += 1; console.log("FAIL " + name + ": " + String(error.stack || error).split("\n").slice(0, 4).join(" | ") + (error instanceof ReferenceError ? "  (does the camera of the game use something new? What it knows is given to it here, see env)" : "")); continue; }
  for (const [who, r] of Object.entries(results)) {
    console.log(name.padEnd(16) + who.padEnd(11) + f(r.through).padStart(7) + f(r.inside, 1).padStart(9) + f(r.cut, 1).padStart(6) + (who.startsWith("tour") ? "-" : f(r.hidden, 1)).padStart(9) + (f(r.turn[0]) + " / " + f(r.turn[1])).padStart(19) + (f(r.speed[0], 1) + " / " + f(r.speed[1], 1)).padStart(17) + f(r.jump, 2).padStart(7)); 
    if (!lenient) {
      const say = (what) => { failed += 1; console.log("FAIL " + name + ", " + who + ": the camera " + what); }, first = r.events[0];
      if (r.through) say("goes through something " + r.through + (r.through > 1 ? " times, first " : " time, ") + "after " + f(first.at, 1) + " s (" + first.act + ", " + first.by + ") at " + first.spot.join(" ") + ": " + first.what[0]);
      if (r.inside) say("is inside something for " + f(r.inside, 1) + " % of the time"); if (r.cut) say("comes so near to something that the picture cuts it open, " + f(r.cut, 1) + " % of the time" + (r.cuts[0] ? ": " + r.cuts[0][0] : ""));
    }
    if (loud) { for (const one of r.events) console.log("     " + f(one.at, 1).padStart(5) + " s  " + one.act + ", " + one.by + ", camera " + one.spot.join(" ") + ", robot " + one.robot.join(" ") + ": " + one.what.slice(0, 3).join(" + ") + (one.what.length > 3 ? " and " + (one.what.length - 3) + " more" : "")); for (const [what, [much, at, act]] of Object.entries(r.wild)) if (act) console.log("     most " + what.padEnd(6) + f(much, 2) + " at " + f(at, 2) + " s, " + act); for (const [what, n] of r.cuts) console.log("     cut open for " + f(n * DT, 1) + " s: " + what); }
  }
  const seconds = Number(process.hrtime.bigint() - began) / 1e9; if (loud) console.log("     " + f(seconds, 1) + " s to measure"); if (book) fs.appendFileSync(book, JSON.stringify({ name, from: other || "", seconds, results }) + "\n");
}
console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed && !lenient ? 1 : 0);
