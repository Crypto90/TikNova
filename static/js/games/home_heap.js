/* What lies thick on a floor and is made of many small things, seen from close by: rings of cereal, grains of rice, coffee beans, beads. Every single one is worked out for
   itself, as high as it is and leaning its own way, and it hides what lies below it; the light then finds real edges and real gaps between them.

   HOME.heaped(THREE, { random, many, size, piece(n), air, gap, whole }) → [picture, relief] for HOME.grain (maps): it can be laid side by side without a seam
                       piece(n): { r (in dots), wide (how far it reaches, in r), high(u, v): how high it is there, in r (below 0: nothing), tone(u, v, h): [r, g, b] in linear light, lean, lift, most: the highest it gets, in r (1.02) }
                       air: how dark it gets between them (0 to 1); gap: the colour of what is seen where none lies
                       whole: one lies on the other, and that share of the picture is covered by such as nothing lies on
   HOME.PIECES         ready ones, each (random, tones) → piece(n): loops, rice, beans (with a slit), lentils, flour, beads, cubes
   HOME.loop(THREE, far), HOME.oval(THREE, wide, high, far)       the same things as geometries of a few triangles, 1 wide, for HOME.stalks (shape); far: 1 or 2, with still fewer
   HOME.whole(THREE, oval)        such an oval with its lower half as well */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;

  HOME.heaped = function (THREE, o) {
    const S = o.size || 1024, random = o.random, H = new Float32Array(S * S).fill(-60), N = new Float32Array(S * S * 2), C = new Float32Array(S * S * 3), gap = o.gap || [0.05, 0.03, 0.02]; let mean = 0;
    for (let i = 0; i < S * S; i++) { C[i * 3] = gap[0]; C[i * 3 + 1] = gap[1]; C[i * 3 + 2] = gap[2]; }
    // `whole`: one comes to lie on the other, and each looks for room among those of its own layer: then most of the uppermost can be seen entirely
    const last = [], keep = Math.floor((o.whole || 0) * S * S), free = function (r) { let best = null, far = -1; for (let k = 0; k < 9; k++) { const x = random() * S, y = random() * S; let near = 1e9; for (let i = 0; i < last.length; i++) { let dx = Math.abs(last[i][0] - x), dy = Math.abs(last[i][1] - y); if (dx > S / 2) dx = S - dx; if (dy > S / 2) dy = S - dy; near = Math.min(near, dx * dx + dy * dy); } if (near > far) { far = near; best = [x, y]; } } last.push(best); if (last.length * r * r * 2.6 > keep) last.shift(); return best; };
    // First every one gets its place. Then they are laid from the top down, so that what lies under others is never worked out; last, each dot asks the one it belongs to for its slope and its colour.
    const laid = [], owner = new Int32Array(S * S).fill(-1);
    for (let n = 0; n < o.many; n++) {
      const p = o.piece(n), r = p.r, reach = Math.ceil(r * (p.wide || 1)), put = o.whole ? free(r) : [random() * S, random() * S], a = random() * TAU, to = random() * TAU, lean = (p.lean === undefined ? 0.35 : p.lean) * Math.sqrt(random());
      laid.push({ n: n, p: p, r: r, reach: reach, cx: Math.floor(put[0]), cy: Math.floor(put[1]), c: Math.cos(a), s: Math.sin(a), ax: Math.cos(to) * lean, ay: Math.sin(to) * lean, lift: (o.whole ? n / o.many * 7 + random() * 0.3 : random() * (p.lift === undefined ? 1.2 : p.lift)) * r, most: (p.most || 1.02) * r }); mean += r / o.many;
    }
    laid.sort(function (one, two) { return two.lift - one.lift; }).forEach(function (l) {
      const high = l.p.high, r = l.r, reach = l.reach;
      for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
        const i = ((l.cy + y + S) % S) * S + (l.cx + x + S) % S, foot = l.lift + l.ax * x + l.ay * y; if (foot + l.most <= H[i]) continue;
        const h = high((x * l.c + y * l.s) / r, (y * l.c - x * l.s) / r); if (!(h >= 0)) continue; const top = foot + h * r; if (top > H[i]) { H[i] = top; owner[i] = l.n; }
      }
    });
    laid.forEach(function (l) {
      const p = l.p, high = p.high, r = l.r, reach = l.reach, c = l.c, s = l.s, e = 0.05, off = p.edge === undefined ? 0.12 : p.edge;
      for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
        const i = ((l.cy + y + S) % S) * S + (l.cx + x + S) % S; if (owner[i] !== l.n) continue;
        const u = (x * c + y * s) / r, v = (y * c - x * s) / r, h = (H[i] - l.lift - l.ax * x - l.ay * y) / r, u1 = high(u + e, v), u0 = high(u - e, v), v1 = high(u, v + e), v0 = high(u, v - e), du = ((u1 >= 0 ? u1 : h - off) - (u0 >= 0 ? u0 : h - off)) / (2 * e), dv = ((v1 >= 0 ? v1 : h - off) - (v0 >= 0 ? v0 : h - off)) / (2 * e), gx = du * c - dv * s + l.ax, gy = du * s + dv * c + l.ay, long = 1 / Math.sqrt(1 + gx * gx + gy * gy), t = p.tone(u, v, h);
        N[i * 2] = -gx * long; N[i * 2 + 1] = -gy * long; C[i * 3] = t[0]; C[i * 3 + 1] = t[1]; C[i * 3 + 2] = t[2];
      }
    });
    // how high it is all around a dot: what lies lower than that gets less light
    const wide = Math.max(3, Math.round(mean * 0.9)), blur = function (from, dx, dy) { const to = new Float32Array(S * S), k = 1 / (2 * wide + 1); for (let q = 0; q < S; q++) { const at = function (n) { n = (n % S + S) % S; return dx ? q * S + n : n * S + q; }; let sum = 0; for (let n = -wide; n <= wide; n++) sum += Math.max(-mean, from[at(n)]); for (let n = 0; n < S; n++) { to[at(n)] = sum * k; sum += Math.max(-mean, from[at(n + wide + 1)]) - Math.max(-mean, from[at(n - wide)]); } } void dy; return to; }, around = blur(blur(H, 1, 0), 0, 1);
    const picture = new Uint8Array(S * S * 4), relief = new Uint8Array(S * S * 4), air = o.air === undefined ? 0.75 : o.air, dot = function (v) { v = Math.max(0, Math.min(1, v)); return Math.round(255 * (v < 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); };
    for (let i = 0; i < S * S; i++) { const dim = Math.max(1 - air, Math.min(1.08, 1 - air * (around[i] - Math.max(-mean, H[i])) / (mean * 1.1))); for (let k = 0; k < 3; k++) picture[i * 4 + k] = dot(C[i * 3 + k] * dim); picture[i * 4 + 3] = 255; relief[i * 4] = 128 + Math.round(N[i * 2] * 127); relief[i * 4 + 1] = 128 - Math.round(N[i * 2 + 1] * 127); relief[i * 4 + 2] = 255; relief[i * 4 + 3] = 255; }
    return [picture, relief].map(function (bytes, k) { const t = new THREE.DataTexture(bytes, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (!k) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; });
  };

  const pick = function (random, tones, spread) { const t = tones[Math.floor(random() * tones.length)], l = 1 - (spread || 0.2) + random() * (spread || 0.2) * 2; return [t[0] * l, t[1] * l, t[2] * l]; }, spots = function (u, v, k) { const s = Math.sin(u * 47.3 + v * 91.7 + k) * 43758.5; return s - Math.floor(s); };
  HOME.PIECES = {
    loops: function (random, tones, r) { return function (n) { const t = pick(random, tones, 0.14), seed = random() * 9, k = r * (0.86 + 0.28 * random()), oval = 0.90 + 0.2 * random(); void n;
      return { r: k, wide: 1.15, lean: 0.62, lift: 1.5, high: function (u, v) { v *= oval; const d = Math.hypot(u, v), q = (d - 0.66) / 0.34; return q * q >= 1 ? -1 : 0.34 * Math.sqrt(1 - q * q) * (1 + 0.05 * Math.sin(u * 17 + seed) * Math.sin(v * 15 - seed)); }, tone: function (u, v) { const grain = 0.88 + 0.22 * spots(Math.round(u * 14) / 14, Math.round(v * 14) / 14, seed); return [t[0] * grain, t[1] * grain, t[2] * grain]; } }; }; },
    rice: function (random, tones, r) { return function () { const t = pick(random, tones, 0.09), slim = 0.24 + 0.05 * random(), k = r * (0.85 + 0.3 * random());
      return { r: k, lean: 0.30, lift: 0.55, high: function (u, v) { const q = 1 - Math.pow(Math.abs(u), 2.6) - (v / slim) * (v / slim); return q <= 0 ? -1 : slim * Math.sqrt(q); }, tone: function (u) { const chalk = 1 + 0.12 * Math.exp(-u * u * 9); return [t[0] * chalk, t[1] * chalk, t[2] * chalk]; } }; }; },
    beans: function (random, tones, r) { return function () { const t = pick(random, tones, 0.28), down = random() < 0.42, k = r * (0.88 + 0.26 * random()), bend = random() * 6;
      return { r: k, lean: 0.50, lift: 1.1, high: function (u, v) { const q = 1 - u * u - (v / 0.70) * (v / 0.70); if (q <= 0) return -1; const dome = 0.48 * Math.sqrt(q); if (!down) return dome; const slit = Math.abs(v - 0.10 * Math.sin(u * 3.2)); return 0.30 * Math.pow(q, 0.3) - 0.16 * Math.exp(-slit * slit * 130); }, tone: function (u, v) { const slit = down ? Math.exp(-Math.pow(v - 0.10 * Math.sin(u * 3.2), 2) * 170) : 0, l = 0.90 + 0.14 * Math.sin(u * 9 + bend) * Math.sin(v * 7); return [t[0] * l * (1 - slit) + 0.16 * slit, t[1] * l * (1 - slit) + 0.085 * slit, t[2] * l * (1 - slit) + 0.038 * slit]; } }; }; },
    lentils: function (random, tones, r) { return function () { const t = pick(random, tones, 0.18), k = r * (0.86 + 0.24 * random()), seed = random() * 9; return { r: k, lean: 0.45, lift: 0.9, high: function (u, v) { const q = 1 - u * u - v * v; return q <= 0 ? -1 : 0.36 * Math.pow(q, 0.6); }, tone: function (u, v) { const l = 0.90 + 0.18 * spots(Math.round(u * 6), Math.round(v * 6), seed); return [t[0] * l, t[1] * l, t[2] * l]; } }; }; },
    flour: function (random, tones, r) { return function () { const t = pick(random, tones, 0.03), k = r * (0.30 + 1.9 * Math.pow(random(), 7)), wide = 0.8 + 0.4 * random(), a = random() * 6, much = 0.13 + 0.12 * random(); return { r: k, wide: 1.2, lean: 0.10, lift: 0.5, edge: 0.03, high: function (u, v) { const q = 1 - u * u - v * v * wide - 0.16 * Math.sin(u * 5 + a) * Math.sin(v * 6 - a); return q <= 0 ? -1 : much * q * q; }, tone: function () { return t; } }; }; },
    beads: function (random, tones, r) { return function () { const t = pick(random, tones, 0.08), k = r * (0.96 + 0.08 * random()); return { r: k, lean: 0, lift: 1.0, high: function (u, v) { const q = 1 - u * u - v * v; return q <= 0 ? -1 : Math.sqrt(q); }, tone: function () { return t; } }; }; },
    cubes: function (random, tones, r) { return function () { const t = pick(random, tones, 0.10), k = r * (0.90 + 0.2 * random()), seed = random() * 9; return { r: k, wide: 1.1, lean: 0.75, lift: 1.3, high: function (u, v) { const q = Math.pow(Math.abs(u) / 0.74, 7) + Math.pow(Math.abs(v) / 0.74, 7); return q >= 1 ? -1 : 0.62 * Math.pow(1 - q, 0.28); }, tone: function (u, v) { const l = 0.92 + 0.14 * spots(Math.round(u * 11), Math.round(v * 11), seed); return [t[0] * l, t[1] * l, t[2] * l]; } }; }; },
  };
  /** Only what can be seen of them: the upper half of a ring, a grain of eight faces that share their light. */
  HOME.loop = function (THREE, far) {
    const at = [], nor = [], index = [], N = far === 2 ? 6 : far ? 8 : 11, R = 0.33, r = 0.17, UP = far === 2 ? [0.5, 2.9] : [-0.25, 1.57, 3.39]; for (let i = 0; i < N; i++) { const a = i / N * TAU, c = Math.cos(a), s = Math.sin(a); UP.forEach(function (u) { const x = Math.cos(u), y = Math.sin(u); at.push(c * (R + x * r), 0.10 + y * r, s * (R + x * r)); nor.push(c * x, y, s * x); }); const w = UP.length, p = i * w, q = (i + 1) % N * w; for (let k = 0; k < w - 1; k++) index.push(p + k, p + k + 1, q + k, q + k, p + k + 1, q + k + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(index); return g;
  };
  /** The whole grain where there is only its upper half: for a few that lie in every way, as in a sack. Anything else comes back as it is. */
  HOME.whole = function (THREE, g) {
    if (!g.userData.half) return g; const all = new THREE.BufferGeometry(), many = g.attributes.position.count, index = Array.from(g.index.array), both = function (name) { return Array.from(g.attributes[name].array).concat(Array.from(g.attributes[name].array, function (v, n) { return n % 3 === 1 ? -v : v; })); };
    for (let n = 0, end = index.length; n < end; n += 3) index.push(many + index[n], many + index[n + 2], many + index[n + 1]);
    all.setAttribute("position", new THREE.Float32BufferAttribute(both("position"), 3)); all.setAttribute("normal", new THREE.Float32BufferAttribute(both("normal"), 3)); all.setIndex(index); return all;
  };
  HOME.oval = function (THREE, wide, high, far) {
    const w = (wide || 0.28) / 2, h = (high || 0.28) / 2, g = new THREE.BufferGeometry(); if (far) { g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, -0.5, -w, 0, 0, 0, h, 0, w, 0, 0, 0, 0, 0.5], 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0.5, -0.85, -0.8, 0.6, 0, 0, 1, 0, 0.8, 0.6, 0, 0, 0.5, 0.85], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]); return g; } g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, -0.5, -w, 0, -0.16, 0, h, -0.16, w, 0, -0.16, -w, 0, 0.18, 0, h, 0.18, w, 0, 0.18, 0, 0, 0.5], 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0.3, -0.95, -0.9, 0.35, -0.25, 0, 0.97, -0.24, 0.9, 0.35, -0.25, -0.9, 0.35, 0.25, 0, 0.97, 0.24, 0.9, 0.35, 0.25, 0, 0.3, 0.95], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 5, 2, 5, 3, 3, 5, 6, 4, 7, 5, 5, 7, 6]); g.userData.half = true; return g;
  };
})();
