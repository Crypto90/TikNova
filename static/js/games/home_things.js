/* Things that stand in the house robot's rooms, our own designs, made in code; all sizes in units (HOME.SCALE to the metre).
   Each gives { group, … }; what stands firm says where: `solid` (P3.box and { x, z, r }, for the world), `low` (what is over the
   robot's head: { …P3.box, y0, y1 }), both in the room's places if the thing was given a place (x, z, turn).

   HOME.screen(THREE, width)          a big flat television with a film on it: step(time) moves the film; light: its colour right now
   HOME.sofa(THREE, { x, z, turn, width, cloth, wood })      one can drive under it
   HOME.arc(THREE, { x, z, turn, reach, high })              an arc lamp: glow(strength)
   HOME.curtain(THREE, { wide, high, colour, folds, cloth }) hanging cloth: step(time, wind)
   HOME.slats(THREE, wide, high, wood)                       a wall of upright battens
   HOME.shelf(THREE, { cols, rows, cell, deep, wood, random })      an open shelf with books and things
   HOME.art(THREE, kind, wide, high, random)                 a framed picture of ours
   HOME.cushion, HOME.bucket, HOME.can, HOME.remote, HOME.pot, HOME.pouf      small things
   HOME.capped(THREE, tube, out, only), HOME.plug(THREE, g, sides, at, way, out)      a tube with closed ends, and such an end by itself */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;
  const paint = HOME.paint = function (THREE, w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (paint.kept) paint.kept.push(t); return t; };      // HOME.paint.kept: a list, while somebody wants to know what is painted (home.js)
  const all = function (group) { group.traverse(function (part) { if (part.isMesh) part.castShadow = part.receiveShadow = true; }); return group; };
  /** A place in a thing, as a place in the room. */
  const seat = HOME.seat = function (o) { const turn = o.turn || 0, cos = Math.cos(turn), sin = Math.sin(turn), P3 = window.P3; return {
    at: function (x, z) { return { x: (o.x || 0) + x * cos + z * sin, z: (o.z || 0) - x * sin + z * cos }; },
    box: function (x, z, hx, hz, more) { const p = this.at(x, z); return Object.assign(P3.box(p.x, p.z, hx, hz, turn), more || {}); },
    round: function (x, z, r, more) { return Object.assign(this.at(x, z), { r: r }, more || {}); } }; };

  // ── Ends that are closed: a TubeGeometry and a cylinder without lids are open, and one looks through them ──
  /** The end of a tube as a shape of its own: the ring of corners at(0) to at(sides) of g, filled to its middle. way: 1 where a TubeGeometry begins and at the top of a cylinder, -1 at the
      other end; out: how far the middle stands out, in half widths of the ring (0: cut off straight; more: a tip; less: a hollow, as in the mouth of a pipe). */
  const plug = HOME.plug = function (THREE, g, sides, at, way, out) {
    const p = g.attributes.position, ring = [], mid = new THREE.Vector3(), to = new THREE.Vector3(), v = new THREE.Vector3(), spots = [], uv = [0.5, 0.5], index = []; let far = 0;
    for (let i = 0; i <= sides; i++) { ring.push(new THREE.Vector3().fromBufferAttribute(p, at(i))); if (i) { mid.addScaledVector(ring[i], 1 / sides); index.push(way > 0 ? i : i + 1, way > 0 ? i + 1 : i, 0); } uv.push(0.5 + 0.5 * Math.cos(i / sides * TAU), 0.5 + 0.5 * Math.sin(i / sides * TAU)); }
    ring.forEach(function (q, i) { spots.push(q.x, q.y, q.z); if (i) { to.add(v.subVectors(ring[i - 1], mid).cross(new THREE.Vector3().subVectors(q, mid))); far += q.distanceTo(mid) / sides; } }); mid.addScaledVector(to.normalize(), way * (out || 0) * far); spots.unshift(mid.x, mid.y, mid.z);
    const end = new THREE.BufferGeometry(); end.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3)); end.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); end.setIndex(index); end.computeVertexNormals(); return end;
  };
  /** A TubeGeometry with its ends closed. only: 1 for its beginning, -1 for its end; without it both. */
  HOME.capped = function (THREE, tube, out, only) {
    const S = tube.parameters.radialSegments, last = tube.parameters.tubularSegments * (S + 1); return window.P3.geometry.mergeGeometries([tube].concat([1, -1].filter(function (way) { return !only || way === only; }).map(function (way) { return plug(THREE, tube, S, function (i) { return (way > 0 ? 0 : last) + i; }, way, out); })));
  };

  // ── The television ──
  const FILM = [                                                  // what its scenes throw into the room: a colour, how strong, how long they last
    { light: [1.0, 0.52, 0.25], long: 9 }, { light: [0.42, 0.50, 1.0], long: 6.5 }, { light: [0.30, 0.72, 0.95], long: 8 }, { light: [0.55, 0.95, 0.62], long: 7 }, { light: [1.0, 0.36, 0.62], long: 5.5 },
  ];
  HOME.screen = function (THREE, width) {
    const group = new THREE.Group(), high = width * 9 / 16, uniforms = { time: { value: 0 }, scene: { value: 0 }, lit: { value: 1 }, unrest: { value: window.P3.unrest(THREE) } }, light = new THREE.Color(1, 1, 1);
    const glass = new THREE.ShaderMaterial({ uniforms: uniforms, vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vUv; uniform float time, scene, lit; uniform sampler2D unrest;
        float n(vec2 p) { return texture2D(unrest, p).r; }
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float ridge(float x, float seed) { return n(vec2(x * 0.10 + seed, seed)) * 0.6 + n(vec2(x * 0.35 + seed, 0.3)) * 0.25 + n(vec2(x * 1.3, seed)) * 0.06; }
        vec3 evening(vec2 p) {                                    // the sun goes down over the sea, a boat goes home
          vec2 sun = vec2(0.25, 0.10); float far = length((p - sun) * vec2(1.0, 1.15)); vec3 sky = mix(vec3(1.5, 0.55, 0.16), vec3(0.16, 0.10, 0.34), smoothstep(0.0, 0.75, p.y + 0.02)) + vec3(1.5, 0.6, 0.2) * exp(-far * 4.5);
          float cloud = smoothstep(0.48, 0.70, n(vec2(p.x * 0.16 - time * 0.004, p.y * 0.8)) * 0.7 + n(vec2(p.x * 0.5, p.y * 2.2)) * 0.3); sky = mix(sky, vec3(1.3, 0.42, 0.30) * (0.4 + 0.9 * exp(-far * 2.0)), cloud * 0.7); sky += vec3(3.0, 1.9, 0.8) * smoothstep(0.112, 0.104, far);
          if (p.y < 0.0) { float d = 0.05 / (0.02 - p.y), wave = n(vec2(p.x * d * 1.6, d * 0.9 + time * 0.10)) + 0.5 * n(vec2(p.x * d * 4.0 + 0.4, d * 2.2 + time * 0.16)); sky = mix(vec3(0.10, 0.10, 0.22), vec3(0.72, 0.26, 0.14), 0.35 + 0.5 * wave - 0.4) + vec3(2.6, 1.2, 0.4) * smoothstep(0.80, 1.05, wave + 0.32 * exp(-abs(p.x - sun.x) * 7.0)) * exp(-abs(p.x - sun.x) * 3.2); }
          vec2 b = p - vec2(-0.42 + time * 0.008, -0.015); if (b.y > -0.012 && b.y < 0.0 && abs(b.x) < 0.05 + b.y * 1.2) sky = vec3(0.03, 0.02, 0.05); if (b.y >= 0.0 && b.y < 0.13 && b.x > -0.002 && b.x < 0.052 * (1.0 - b.y / 0.13)) sky = vec3(0.10, 0.05, 0.07); return sky;
        }
        vec3 city(vec2 p) {                                       // through the town at night, rain on the window
          vec3 c = vec3(0.012, 0.016, 0.05) + vec3(0.03, 0.04, 0.12) * (0.5 - p.y); for (int k = 0; k < 3; k++) { float s = 1.4 + float(k) * 1.1; vec2 q = vec2(p.x + time * (0.14 / s), p.y + float(k) * 0.05) * s * 2.6, cell = floor(q), f = fract(q) - 0.5; float h = hash(cell + float(k) * 7.0); vec3 tone = h < 0.35 ? vec3(1.6, 0.8, 0.25) : h < 0.6 ? vec3(0.35, 0.8, 1.9) : h < 0.8 ? vec3(1.7, 0.25, 0.4) : vec3(1.2, 1.2, 1.3); vec2 o = vec2(hash(cell + 3.0), hash(cell + 9.0)) * 0.44 - 0.22; float d = length(f - o), r = 0.24; c += tone * step(0.42, hash(cell + 21.0)) * smoothstep(r, r - 0.05, d) * (0.30 + 0.35 * smoothstep(r - 0.10, r, d)) * (1.0 - float(k) * 0.22) * smoothstep(0.55, 0.1, abs(p.y + 0.02)); }
          return c + vec3(0.05, 0.07, 0.12) * smoothstep(0.62, 0.72, n(vec2(p.x * 2.4, p.y * 0.5 + time * 0.22)));
        }
        vec3 deep(vec2 p) {                                       // under water: light from above, a shoal
          vec3 c = mix(vec3(0.005, 0.05, 0.11), vec3(0.10, 0.62, 0.85), smoothstep(-0.55, 0.55, p.y)); float a = p.x * 0.7 + (0.6 - p.y) * 0.18; c += vec3(0.20, 0.55, 0.60) * pow(max(0.0, n(vec2(a * 0.5 + time * 0.012, 0.2)) * n(vec2(a * 1.1 - time * 0.017, 0.7)) * 2.4), 3.0) * smoothstep(-0.5, 0.5, p.y);
          for (int k = 0; k < 14; k++) { float f = float(k); vec2 at = vec2(fract(hash(vec2(f, 1.0)) + time * (0.030 + 0.008 * hash(vec2(f, 5.0)))) * 2.6 - 1.3, (hash(vec2(f, 2.0)) - 0.5) * 0.36 + 0.03 * sin(time * 0.9 + f)); vec2 q = (p - at) / (0.030 + 0.022 * hash(vec2(f, 3.0))); q.y += 0.12 * sin(q.x * 2.5 + time * 7.0 + f); float body = length(q * vec2(0.62, 1.7)), tail = max(abs(q.y) - (-q.x - 1.15) * 0.8, max(q.x + 1.2, -q.x - 2.1)); c = mix(c, vec3(0.01, 0.10, 0.15) + vec3(0.2, 0.5, 0.5) * smoothstep(0.2, 0.7, q.y) * 0.5, smoothstep(1.0, 0.86, body) + smoothstep(0.05, 0.0, tail) * (1.0 - smoothstep(1.0, 0.86, body))); } return c;
        }
        vec3 north(vec2 p) {                                      // northern lights over the mountains
          vec3 c = mix(vec3(0.02, 0.05, 0.10), vec3(0.004, 0.008, 0.03), smoothstep(-0.1, 0.5, p.y)); c += vec3(0.8, 0.9, 1.0) * step(0.9965, hash(floor(p * 210.0)));
          for (int k = 0; k < 3; k++) { float f = float(k), way = 0.10 + f * 0.09 + 0.16 * (n(vec2(p.x * 0.16 + time * 0.006 + f * 0.3, f * 0.37)) - 0.5) * 2.0, up = p.y - way; c += mix(vec3(0.10, 1.25, 0.50), vec3(0.45, 0.25, 1.1), clamp(up * 3.2, 0.0, 1.0)) * exp(-max(0.0, up) * 7.0) * smoothstep(-0.03, 0.01, up) * (0.45 + 0.75 * n(vec2(p.x * 1.4 + time * 0.02, f))) * 0.75; }
          float one = ridge(p.x + 2.0, 0.2) * 0.62 - 0.34, two = ridge(p.x * 1.2 + 5.0, 0.6) * 0.5 - 0.42; if (p.y < one) c = mix(vec3(0.02, 0.10, 0.10), vec3(0.45, 0.60, 0.62), smoothstep(0.05, 0.0, one - p.y) * n(p * 2.0)); if (p.y < two) c = vec3(0.004, 0.012, 0.014); return c;
        }
        vec3 ride(vec2 p) {                                       // a long straight road into a pink evening
          vec3 c = mix(vec3(1.5, 0.42, 0.50), vec3(0.16, 0.05, 0.32), smoothstep(-0.02, 0.6, p.y)); vec2 s = p - vec2(0.0, 0.13); float d = length(s); c = mix(c, mix(vec3(2.6, 0.7, 0.55), vec3(2.8, 1.7, 0.5), smoothstep(-0.16, 0.16, s.y)), smoothstep(0.182, 0.176, d)); float hill = ridge(p.x * 1.4 + 1.0, 0.4) * 0.42 - 0.16; if (p.y < hill) c = vec3(0.20, 0.05, 0.24) + vec3(0.5, 0.14, 0.2) * smoothstep(0.03, 0.0, hill - p.y);
          if (p.y < -0.03) { float far = 0.12 / (-0.03 - p.y + 0.004), side = p.x * far * 2.4, run = far * 1.6 + time * 3.2; c = mix(vec3(0.10, 0.03, 0.12), vec3(0.42, 0.13, 0.22), n(vec2(side * 0.05, run * 0.05))); if (abs(side) < 1.0) c = vec3(0.05, 0.03, 0.08); c += vec3(1.6, 1.0, 0.7) * smoothstep(0.045, 0.03, abs(side)) * step(0.5, fract(run * 0.35)) * smoothstep(9.0, 1.0, far) + vec3(1.2, 0.7, 0.6) * smoothstep(0.05, 0.03, abs(abs(side) - 0.93)) * smoothstep(12.0, 1.0, far); } return c;
        }
        void main() {
          vec2 p = vec2((vUv.x - 0.5) * 1.7778, vUv.y - 0.5); vec3 c = scene < 0.5 ? evening(p) : scene < 1.5 ? city(p) : scene < 2.5 ? deep(p) : scene < 3.5 ? north(p) : ride(p);
          c *= smoothstep(0.3735, 0.3715, abs(p.y));              // black above and below, as a film has
          vec2 edge = abs(vUv - 0.5) * 2.0; gl_FragColor = vec4(c * lit * step(edge.x, 0.997) * step(edge.y, 0.995) + vec3(0.0016, 0.0018, 0.0022), 1.0);
        }` });
    const frame = new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.32, metalness: 0.6, clearcoat: 0.4 }), back = new THREE.Mesh(HOME.soft(THREE, width + 0.10, high + 0.10, 0.2, 0.035, 2), frame), sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, high), glass);
    sheet.position.z = 0.103; group.add(back, sheet);
    // a strip of lamps behind it: the wall takes the colour of the film
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.75, high * 2.1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { tone: { value: light }, much: { value: 1 } }, vertexShader: glass.vertexShader,
      fragmentShader: "varying vec2 vUv; uniform vec3 tone; uniform float much; void main() { vec2 p = (vUv - 0.5) * vec2(1.75, 2.1), q = abs(p) - 0.5; float d = length(max(q, 0.0) * vec2(1.7778, 1.0)); gl_FragColor = vec4(tone * exp(-d * 7.5) * 0.55 * much * smoothstep(0.55, 0.30, d), 1.0); }" })); halo.position.z = -0.17; group.add(halo);
    let from = 0, scene = 0, before = -1;
    const goal = new THREE.Color(), PALE = new THREE.Color(0.86, 0.90, 1.0);      // the light of a screen is paler than its picture
    return { group: group, light: light, uniforms: uniforms, halo: halo, width: width, high: high, strong: 1,
      /** the film goes on, scene after scene; strength 0: it is switched off */
      step: function (time, strength) {
        const s = strength === undefined ? 1 : strength;
        if (time - from > FILM[scene].long || from > time) { from = time; scene = (scene + 1) % FILM.length; }
        uniforms.time.value = time % 600; uniforms.scene.value = scene; uniforms.lit.value = 0.95 * s;
        goal.fromArray(FILM[scene].light); if (before !== scene) { before = scene; light.copy(goal).lerp(PALE, 0.42); }      // a cut is a cut: the whole room jumps with it
        this.strong = s * (0.86 + 0.10 * Math.sin(time * 1.7) * Math.sin(time * 0.61 + 2) + 0.05 * Math.sin(time * 11.0) * Math.sin(time * 3.1)); halo.material.uniforms.much.value = this.strong;
      } };
  };

  // ── The sofa: a deep modern one, cushions of curly wool, on slim legs. The robot drives under it ──
  HOME.sofa = function (THREE, o) {
    const P3 = window.P3, group = new THREE.Group(), W = o.width || 15, D = 5.4, UNDER = 1.26, put = seat(o), parts = [], legs = [];
    const block = function (w, h, d, r, x, y, z, puff, tilt) { const g = HOME.soft(THREE, w, h, d, r, 4, puff || 0, 1.7); if (tilt) g.rotateX(tilt); g.translate(x, y, z); parts.push(g); };
    const ARM = 1.35, inner = W - ARM * 2, one = inner / 3;
    block(W - 0.2, 0.95, D - 0.2, 0.22, 0, UNDER + 0.475, 0);      // the body
    block(W, 3.1, 1.15, 0.42, 0, UNDER + 1.65, D / 2 - 0.58);      // the back
    [-1, 1].forEach(function (side) { block(ARM, 2.15, D, 0.46, side * (W - ARM) / 2, UNDER + 1.12, 0, 0.05); });
    for (let n = -1; n <= 1; n++) { block(one - 0.05, 1.05, 4.05, 0.34, n * one, UNDER + 1.42, -0.55, 0.16); block(one - 0.12, 2.35, 1.25, 0.46, n * one, UNDER + 2.95, 1.25, 0.14, 0.17); }
    const skin = P3.geometry.mergeGeometries(parts), at_ = skin.attributes.position, slope = skin.attributes.normal, dim = new Float32Array(at_.count * 3), cloth = o.cloth.clone(); cloth.vertexColors = true;
    for (let i = 0; i < at_.count; i++) { const y = at_.getY(i) - UNDER, down = Math.max(0, -slope.getY(i)), k = 1 - 0.86 * down * Math.max(0, 1 - y * 1.6), gap = y > 0.9 && y < 2.2 && Math.abs(at_.getZ(i)) < 2.6 ? 1 - 0.45 * Math.pow(1 - Math.abs(slope.getY(i)), 2) * (Math.abs(at_.getX(i)) < W / 2 - 0.5 ? 1 : 0) : 1; dim.fill(k * gap, i * 3, i * 3 + 3); }      // no light comes from below, and little gets between the cushions
    skin.setAttribute("color", new THREE.BufferAttribute(dim, 3)); group.add(new THREE.Mesh(skin, cloth));
    [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]].forEach(function (at) { const g = new THREE.CylinderGeometry(0.17, 0.11, UNDER + 0.05, 18), x = at[0] * (W / 2 - 0.75), z = at[1] * (D / 2 - 0.65); g.translate(x, UNDER / 2, z); legs.push(g); });
    group.add(new THREE.Mesh(P3.geometry.mergeGeometries(legs), o.wood)); all(group); group.position.set(o.x || 0, 0, o.z || 0); group.rotation.y = o.turn || 0;
    return { group: group, solid: [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]].map(function (at) { return put.round(at[0] * (W / 2 - 0.75), at[1] * (D / 2 - 0.65), 0.17); }), low: [put.box(0, 0, W / 2, D / 2, { y0: UNDER, y1: UNDER + 2.1 }), put.box(0, D / 2 - 1, W / 2, 1, { y0: UNDER, y1: UNDER + 4 })], shade: [put.box(0, 0, W / 2, D / 2, { lift: UNDER, much: 0.80 })], under: UNDER };
  };
  HOME.cushion = function (THREE, size, cloth) {                  // square, thick in the middle, its corners drawn out
    const n = 22, g = new THREE.BoxGeometry(size, 1, size, n, 1, n), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / size * 2, v = p.getZ(i) / size * 2, side = Math.sign(p.getY(i)), full = Math.pow(Math.max(0, (1 - Math.pow(Math.abs(u), 2.4)) * (1 - Math.pow(Math.abs(v), 2.4))), 0.52), pull = 1 - 0.075 * (1 - u * u) * Math.pow(Math.abs(v), 3) , pull2 = 1 - 0.075 * (1 - v * v) * Math.pow(Math.abs(u), 3); p.setXYZ(i, u * size / 2 * pull2, side * (0.035 + size * 0.19 * full * (1 + 0.05 * Math.sin(u * 5 + v * 3))), v * size / 2 * pull); const rise = Math.abs(p.getY(i)); uv.setXY(i, (p.getX(i) + Math.sign(u) * rise) / 2.5, (p.getZ(i) + Math.sign(v) * rise) / 2.5); }
    return all(new THREE.Mesh(HOME.smooth(g), cloth));
  };
  HOME.pouf = function (THREE, r, h, cloth) {
    const g = new THREE.LatheGeometry(HOME.rounded(THREE, [[0.001, -h / 2], [r * 0.86, -h / 2, h * 0.35], [r, 0, h * 0.4], [r * 0.86, h / 2, h * 0.35], [0.001, h / 2 + 0.05]], 8), 64), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.022 * Math.abs(Math.sin(a * 9)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 1.6); }
    return all(new THREE.Mesh(HOME.smooth(g), cloth));
  };

  // ── Light ──
  HOME.arc = function (THREE, o) {
    const group = new THREE.Group(), put = seat(o), metal = new THREE.MeshStandardMaterial({ color: 0x8f7a55, roughness: 0.26, metalness: 1 }), black = new THREE.MeshPhysicalMaterial({ color: 0x141518, roughness: 0.35, clearcoat: 0.5 }), shade = new THREE.MeshStandardMaterial({ color: 0xf7efe0, roughness: 0.7, side: THREE.DoubleSide, emissive: 0xffc68c, emissiveIntensity: 0 }), bulb = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const reach = o.reach || 5.5, high = o.high || 9.5, way = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 0.3, 0), new THREE.Vector3(-0.6, high * 1.12, 0), new THREE.Vector3(reach * 0.62, high * 1.22, 0), new THREE.Vector3(reach, high * 0.86, 0));
    group.add(new THREE.Mesh(new THREE.LatheGeometry(HOME.rounded(THREE, [[0.001, 0], [1.15, 0, 0.04], [1.15, 0.26, 0.10], [0.001, 0.30]], 4), 48), black), new THREE.Mesh(new THREE.TubeGeometry(way, 60, 0.085, 12), metal));
    const cap = new THREE.Mesh(new THREE.LatheGeometry(HOME.rounded(THREE, [[1.5, 0], [1.42, 0.62, 0.6], [0.55, 1.22, 0.5], [0.12, 1.3]], 8), 56), shade), lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), bulb); cap.position.set(reach, high * 0.86 - 1.3, 0); lamp.position.set(reach, high * 0.86 - 0.85, 0); group.add(cap, lamp); all(group); lamp.castShadow = cap.castShadow = false;
    group.position.set(o.x || 0, 0, o.z || 0); group.rotation.y = o.turn || 0; const at = put.at(reach, 0);
    const down = new THREE.SpotLight(0xffdfbf, 0, 30, 1.18, 0.75, 1.1); down.position.set(at.x, high * 0.86 - 0.9, at.z); down.target.position.set(at.x, 0, at.z); down.castShadow = true; down.shadow.mapSize.set(1024, 1024); down.shadow.bias = -0.0012; down.shadow.normalBias = 0.12; down.shadow.radius = 4;
    const up = new THREE.PointLight(0xffdab4, 0, 34, 1.5); up.position.set(at.x, high * 0.86 + 0.9, at.z);
    return { group: group, down: down, up: up, solid: [put.round(0, 0, 1.17)], shade: [put.round(0, 0, 1.17, { much: 0.4 })], glow: function (strong) { down.intensity = 100 * strong; up.intensity = 26 * strong; shade.emissiveIntensity = 0.95 * strong; bulb.color.setRGB(0.12 + 5.2 * strong, 0.12 + 3.4 * strong, 0.11 + 1.7 * strong); } };
  };

  HOME.curtain = function (THREE, o) {
    const nx = Math.round(o.folds * 14), ny = 16, g = new THREE.PlaneGeometry(o.wide, o.high, nx, ny), p = g.attributes.position, uv = g.attributes.uv, time = { value: 0 }, wind = { value: 0 };
    for (let i = 0; i < p.count; i++) { const t = p.getX(i) / o.wide + 0.5, down = 0.5 - p.getY(i) / o.high, a = t * o.folds * TAU; p.setZ(i, Math.sin(a) * 0.30 * (0.72 + 0.28 * down) + Math.sin(a * 0.5 + 1) * 0.10 * down); p.setX(i, p.getX(i) + Math.sin(a * 2) * 0.07); uv.setXY(i, t * o.wide / 2.2, p.getY(i) / 4.4); }
    g.computeVertexNormals();
    const look = new THREE.MeshPhysicalMaterial({ color: o.colour, map: o.cloth || null, side: THREE.DoubleSide, roughness: 0.95, transparent: !!o.sheer, opacity: o.sheer || 1 });
    look.onBeforeCompile = function (shader) { Object.assign(shader.uniforms, { blowTime: time, blow: wind }); shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float blowTime, blow;").replace("#include <begin_vertex>", `#include <begin_vertex>
      { float low = clamp(0.5 - position.y / ${o.high.toFixed(2)}, 0.0, 1.0); transformed.z += (sin(blowTime * 0.9 + position.x * 0.8) * 0.5 + 0.5 + 0.25 * sin(blowTime * 2.1 + position.x * 1.9)) * blow * low * low; }`); };
    look.customProgramCacheKey = function () { return "home-curtain" + o.high.toFixed(2); };
    const mesh = new THREE.Mesh(g, look); mesh.castShadow = !o.sheer; mesh.receiveShadow = true;
    return { group: mesh, step: function (seconds, strong) { time.value = seconds; wind.value = strong; } };
  };

  // ── Walls and what hangs and stands there ──
  HOME.slats = function (THREE, wide, high, wood) {
    const group = new THREE.Group(), count = Math.floor(wide / 0.34), g = HOME.soft(THREE, 0.2, high, 0.16, 0.03, 1), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.6, uv.getX(i) * 0.5);
    const many = new THREE.InstancedMesh(g, wood, count), m = new THREE.Matrix4(), c = new THREE.Color(); for (let i = 0; i < count; i++) { many.setMatrixAt(i, m.makeTranslation(-wide / 2 + 0.17 + i * 0.34, high / 2, 0.08)); const k = 0.80 + 0.28 * Math.abs(Math.sin(i * 12.9898) * 43758.5 % 1); many.setColorAt(i, c.setRGB(k, k * 0.98, k * 0.95)); }
    many.castShadow = many.receiveShadow = true; many.computeBoundingSphere();
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshStandardMaterial({ color: 0x121110, roughness: 1 })); felt.position.set(0, high / 2, 0.012); felt.receiveShadow = true; group.add(many, felt);
    return group;
  };
  HOME.shelf = function (THREE, o) {
    const P3 = window.P3, group = new THREE.Group(), random = o.random, cell = o.cell, T = 0.16, W = o.cols * cell + T, H = o.rows * cell + T, boards = [], board = function (w, h, d, x, y, z) { const g = HOME.soft(THREE, w, h, d, 0.02, 1, 0, 3); g.translate(x, y, z); boards.push(g); };
    for (let c = 0; c <= o.cols; c++) board(T, H, o.deep, -W / 2 + T / 2 + c * cell, H / 2 + 0.02, 0); for (let r = 0; r <= o.rows; r++) board(W, T, o.deep, 0, T / 2 + r * cell + 0.02, 0);
    group.add(new THREE.Mesh(P3.geometry.mergeGeometries(boards), o.wood)); const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, H - 0.1), o.wood); back.position.set(0, H / 2, -o.deep / 2 + 0.03); group.add(back);
    // books: a rounded back, bands, their own heights; some lie, some lean
    const TONES = [[0.55, 0.16, 0.10], [0.10, 0.20, 0.26], [0.72, 0.62, 0.44], [0.12, 0.26, 0.20], [0.80, 0.76, 0.68], [0.62, 0.36, 0.12], [0.20, 0.13, 0.24], [0.06, 0.07, 0.09], [0.30, 0.42, 0.48], [0.70, 0.30, 0.20]], places = [], g = new THREE.BoxGeometry(1, 1, 1, 6, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0.4) p.setZ(i, 0.5 - 0.07 * Math.pow(Math.abs(p.getX(i)) * 2, 2)); g.computeVertexNormals();
    const things = [];
    for (let r = 0; r < o.rows; r++) for (let c = 0; c < o.cols; c++) {
      const left = -W / 2 + T + c * cell, floor = 0.02 + T + r * cell, room = cell - T, luck = random();
      if (luck < 0.62) { let x = left + 0.04; const until = left + room * (0.55 + random() * 0.42); while (x < until) { const wide = 0.12 + random() * 0.2, tall = room * (0.60 + random() * 0.32), deep = o.deep * (0.60 + random() * 0.18); if (x + wide > left + room) break; places.push({ x: x + wide / 2, y: floor + tall / 2, z: o.deep / 2 - 0.16 - deep / 2 - random() * 0.05, w: wide - 0.012, h: tall, d: deep, lean: 0, tone: TONES[Math.floor(random() * TONES.length)] }); x += wide; } if (x < left + room - 0.5) { const tall = room * 0.66; places.push({ x: x + 0.24, y: floor + tall / 2 + 0.01, z: o.deep / 2 - 0.75, w: 0.15, h: tall, d: o.deep * 0.62, lean: 0.24, tone: TONES[Math.floor(random() * TONES.length)] }); } }
      else if (luck < 0.76) { let y = floor; for (let k = 0; k < 3 + random() * 3; k++) { const h = 0.13 + random() * 0.12; places.push({ x: left + room / 2 + (random() - 0.5) * 0.14, y: y + h / 2, z: 0.05, w: room * 0.72, h: h - 0.01, d: o.deep * 0.66, lean: 0, flat: true, tone: TONES[Math.floor(random() * TONES.length)] }); y += h; } things.push([left + room / 2, y, 0]); }
      else things.push([left + room / 2, floor, 0]);
    }
    const books = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.72 }), places.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    places.forEach(function (b, i) { q.setFromEuler(e.set(0, 0, b.lean)); books.setMatrixAt(i, m.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d))); books.setColorAt(i, c.setRGB(b.tone[0], b.tone[1], b.tone[2]).multiplyScalar(0.8 + random() * 0.4)); }); books.computeBoundingSphere(); group.add(books);
    all(group); return { group: group, wide: W, high: H, things: things };
  };
  HOME.art = function (THREE, kind, wide, high, random) {
    const w = 512, h = Math.round(512 * high / wide), picture = paint(THREE, w, h, function (g) {
      g.fillStyle = "#efe7d8"; g.fillRect(0, 0, w, h);
      if (kind === 0) { [["#c96f47", 0.62, 0.36, 0.26], ["#2f4a4a", 0.36, 0.62, 0.30], ["#e0b45c", 0.70, 0.74, 0.16]].forEach(function (d) { g.fillStyle = d[0]; g.beginPath(); g.arc(d[1] * w, d[2] * h, d[3] * w, 0, TAU); g.fill(); }); g.strokeStyle = "#1d1b18"; g.lineWidth = 5; g.beginPath(); g.arc(0.36 * w, 0.62 * h, 0.40 * w, -2.4, 0.4); g.stroke(); }
      if (kind === 1) for (let n = 0; n < 6; n++) { g.fillStyle = ["#d9c7a4", "#c99a63", "#b06a43", "#7a4a3c", "#3f3a42", "#23262e"][n]; g.beginPath(); g.moveTo(0, h); const y = h * (0.30 + n * 0.115), a = random() * 9; for (let x = 0; x <= w; x += 6) g.lineTo(x, y + Math.sin(x * 0.011 + a) * 34 + Math.sin(x * 0.027 + a * 2) * 12); g.lineTo(w, h); g.fill(); }
      if (kind === 2) { g.strokeStyle = "#2b2a28"; g.lineWidth = 4; g.lineCap = "round"; for (let n = 0; n < 9; n++) { const a = -Math.PI / 2 + (n - 4) * 0.26, x = w / 2, y = h * 0.92, l = h * (0.72 - Math.abs(n - 4) * 0.07), ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.3, y - l * 0.55, ex, ey); g.stroke(); g.fillStyle = n % 2 ? "#5d7a5a" : "#8aa07a"; for (let k = 3; k < 9; k++) { const t = k / 9, px = x + (ex - x) * t, py = y + (ey - y) * t; [-1, 1].forEach(function (s) { g.beginPath(); g.ellipse(px + s * 15, py - 6, 20, 8, a + s * 0.8 + Math.PI, 0, TAU); g.fill(); }); } } }
      for (let i = 0; i < 9000; i++) { g.fillStyle = random() < 0.5 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.05)"; g.fillRect(random() * w, random() * h, 2, 2); }
    });
    const group = new THREE.Group(), frame = new THREE.MeshPhysicalMaterial({ color: 0x1a1714, roughness: 0.45, clearcoat: 0.3 }); [[0, high / 2 + 0.06, wide + 0.24, 0.12], [0, -high / 2 - 0.06, wide + 0.24, 0.12], [-wide / 2 - 0.06, 0, 0.12, high], [wide / 2 + 0.06, 0, 0.12, high]].forEach(function (b) { const m = new THREE.Mesh(new THREE.BoxGeometry(b[2], b[3], 0.2), frame); m.position.set(b[0], b[1], 0.1); group.add(m); });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshPhysicalMaterial({ map: picture, roughness: 0.85, clearcoat: 0.25, clearcoatRoughness: 0.12 })); sheet.position.z = 0.09; group.add(sheet);
    return all(group);
  };

  // ── Small things ──
  HOME.pot = function (THREE, r, h, colour) { const m = new THREE.Mesh(new THREE.LatheGeometry(HOME.rounded(THREE, [[0.001, 0], [r * 0.70, 0, 0.12], [r, h * 0.55, h * 0.5], [r * 0.93, h, 0.05], [r * 0.84, h, 0.05], [r * 0.82, h - 0.24], [0.001, h - 0.22]], 8), 56), new THREE.MeshStandardMaterial({ color: colour, roughness: 0.62, bumpMap: window.P3.unrest(THREE), bumpScale: 1.4 })); m.castShadow = m.receiveShadow = true; return m; };
  HOME.can = function (THREE) {                                   // a drink of ours: "NOVA"
    const label = paint(THREE, 512, 256, function (g) { const r = g.createLinearGradient(0, 0, 0, 256); r.addColorStop(0, "#1c2f52"); r.addColorStop(1, "#0c1830"); g.fillStyle = r; g.fillRect(0, 0, 512, 256); g.fillStyle = "#ff7a1f"; g.beginPath(); g.moveTo(0, 190); g.bezierCurveTo(130, 110, 230, 250, 512, 150); g.lineTo(512, 200); g.bezierCurveTo(260, 290, 130, 160, 0, 236); g.fill(); g.fillStyle = "#fff4e4"; g.font = "800 74px system-ui"; g.textAlign = "center"; [128, 384].forEach(function (x) { g.fillText("NOVA", x, 116); }); });
    const group = new THREE.Group(), tin = new THREE.MeshStandardMaterial({ color: 0xd9dce0, roughness: 0.25, metalness: 1 }), r = 0.182, h = 0.64; group.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h * 0.80, 36, 1, true), new THREE.MeshPhysicalMaterial({ map: label, roughness: 0.28, metalness: 0.55, clearcoat: 0.6 })));
    group.add(new THREE.Mesh(new THREE.LatheGeometry([[r, h * 0.40], [r * 0.80, h * 0.49], [r * 0.76, h * 0.50], [r * 0.70, h * 0.47], [0.001, h * 0.47]].map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 36), tin), new THREE.Mesh(new THREE.LatheGeometry([[0.001, -h * 0.44], [r * 0.5, -h * 0.45], [r * 0.70, -h * 0.49], [r * 0.78, -h * 0.49], [r, -h * 0.40]].map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 36), tin)); return all(group);
  };
  HOME.bucket = function (THREE) {                                // popcorn was in it
    const stripes = paint(THREE, 1024, 128, function (g) { g.fillStyle = "#f6efe2"; g.fillRect(0, 0, 1024, 128); g.fillStyle = "#c8372d"; for (let i = 0; i < 12; i++) g.fillRect(i * 1024 / 12, 0, 1024 / 24, 128); }), group = new THREE.Group(), h = 1.35;
    group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.46, h, 48, 1, true), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.75, side: THREE.DoubleSide })), new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.028, 10, 48).rotateX(Math.PI / 2).translate(0, h / 2, 0), new THREE.MeshStandardMaterial({ color: 0xf6efe2, roughness: 0.7 })), new THREE.Mesh(new THREE.CircleGeometry(0.46, 40).rotateX(-Math.PI / 2).translate(0, -h / 2 + 0.03, 0), new THREE.MeshStandardMaterial({ color: 0xe9e0cf, roughness: 0.9, side: THREE.DoubleSide }))); return all(group);
  };
  HOME.remote = function (THREE) {
    const group = new THREE.Group(), body = new THREE.Mesh(HOME.soft(THREE, 0.24, 0.10, 0.98, 0.045, 4), new THREE.MeshPhysicalMaterial({ color: 0x17181b, roughness: 0.42, clearcoat: 0.3 })), key = new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.6 }); group.add(body);
    [[0, -0.40, 0.030, 0xe2483d], [-0.055, -0.05], [0.055, -0.05], [-0.055, 0.05], [0.055, 0.05], [-0.055, 0.15], [0.055, 0.15], [0, 0.27]].forEach(function (k) { const m = new THREE.Mesh(new THREE.CylinderGeometry(k[2] || 0.026, k[2] || 0.026, 0.02, 14), k[3] ? new THREE.MeshStandardMaterial({ color: k[3], roughness: 0.5 }) : key); m.position.set(k[0], 0.052, k[1]); group.add(m); });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.020, 8, 28).rotateX(Math.PI / 2), key); ring.position.set(0, 0.048, -0.22); group.add(ring); return all(group);
  };
})();
