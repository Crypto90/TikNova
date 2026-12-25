/* Weather that takes the sight away, for the gift that puts the lights out: out in the desert a sandstorm comes up instead, on the lake a fog, in the pool a cloud of ink.
   It hangs in the air of the place, so that one looks into it and drives through it: seven sheets one behind the other, each with its own lumps, and flakes, drops or grains between them.

   HOME.MURK[kind]          what there is:
     tone      its colour in the light          thick   how soon one sees nothing through it
     wind      [x, y, z] how fast it goes by    lumps   how large its lumps are (small number: large ones); hug: 1 for a fog that lies on the ground, 0 for one that fills the air
     flakes    { tone, wide, long, much, glow, sprite, whirl, wobble, off: how far from the camera they stay }  what flies in it; whirl: it goes round the robot instead of with the wind
     cut       how much the lamps and the day go out besides (0 to 1)
     push      how hard the gusts are for loose things            settles  what comes down of it and lies on the floor (dust per second)
     bolts     there is lightning                                 hum      the sound that goes with it: [name, how loud, how high]
   HOME.murk(THREE, kit, sky)     → { group, set(kind), step(dt, seconds, strong, rider), flash(strong) }      strong: 0 (gone) to 1 */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;
  HOME.MURK = {
    sand: { tone: [0.84, 0.50, 0.23], thick: 1.15, wind: [13, -0.2, 4.2], lumps: 0.050, hug: 0.15, cut: 0.16, push: 3.2, settles: 2.2, flakes: { tone: [0.92, 0.62, 0.32], wide: 0.013, long: 0.34, much: 1 }, hum: ["home-sand", 0.7, 0.8] },
    snow: { tone: [0.80, 0.87, 0.98], thick: 0.95, wind: [7.5, -2.2, 2.4], lumps: 0.045, hug: 0.15, cut: 0.25, push: 2.4, settles: 2.2, flakes: { tone: [1.0, 1.0, 1.0], wide: 0.050, long: 0.075, much: 1, wobble: 0.5 }, hum: ["home-snow", 0.6, 0.8] },
    fog: { tone: [0.72, 0.77, 0.82], thick: 1.0, wind: [0.9, 0, 0.35], lumps: 0.040, hug: 0.5, cut: 0.18, push: 0, settles: 0, hum: ["home-wind", 0.35, 0.8] },
    ink: { tone: [0.030, 0.035, 0.075], thick: 1.15, wind: [0.5, 0.35, 0.25], lumps: 0.075, hug: 0, cut: 0.45, push: 0.6, settles: 0, flakes: { tone: [0.45, 0.7, 0.9], wide: 0.05, long: 0.05, much: 0.25, wobble: 0.6 }, hum: ["home-under", 0.7, 0.7] },
    dust: { tone: [0.62, 0.50, 0.36], thick: 1.0, wind: [4.2, 0.2, 1.6], lumps: 0.055, hug: 0.55, cut: 0.20, push: 1.8, settles: 1.6, flakes: { tone: [0.80, 0.66, 0.46], wide: 0.022, long: 0.12, much: 0.45, wobble: 0.3 }, hum: ["home-wind", 0.7, 0.9] },
    cocoa: { tone: [0.34, 0.165, 0.075], thick: 1.05, wind: [2.2, 0.1, 1.0], lumps: 0.060, hug: 0.3, cut: 0.25, push: 1.0, settles: 1.6, flakes: { tone: [0.62, 0.32, 0.15], wide: 0.026, long: 0.05, much: 0.5, wobble: 0.5 }, hum: ["home-breeze", 0.6, 0.9] },
    thunder: { tone: [0.27, 0.30, 0.37], thick: 0.85, wind: [3.4, -19, 1.4], lumps: 0.035, hug: 0, cut: 0.55, push: 2.0, settles: 0, bolts: true, flakes: { tone: [0.62, 0.72, 0.85], wide: 0.009, long: 0.80, much: 1, off: 2.6 }, hum: ["home-wind", 0.7, 1.1] },
    leaves: { tone: [0.62, 0.50, 0.34], thick: 0.45, wind: [9, -1.1, 2.8], lumps: 0.045, hug: 0.4, cut: 0.10, push: 3.4, settles: 0, flakes: { sprite: "leaf", tone: [1, 1, 1], wide: 0.19, long: 0.19, much: 0.28, wobble: 1.2 }, hum: ["home-wind", 0.9, 1] },
    ears: { tone: [0.78, 0.60, 0.30], thick: 0.5, wind: [8, -0.8, 2.4], lumps: 0.050, hug: 0.5, cut: 0.10, push: 3.0, settles: 0, flakes: { tone: [0.92, 0.70, 0.30], wide: 0.020, long: 0.24, much: 0.5, wobble: 0.8 }, hum: ["home-wind", 0.9, 1] },
    hex: { tone: [0.30, 0.10, 0.52], thick: 1.0, wind: [1.4, 0.4, 0.9], lumps: 0.070, hug: 0.1, cut: 0.70, push: 1.2, settles: 0, flakes: { tone: [1.5, 0.75, 2.6], wide: 0.045, long: 0.045, much: 0.4, glow: 1, wobble: 1, whirl: 0.6 }, hum: ["home-hum", 0.7, 0.7] },
    bats: { tone: [0.05, 0.035, 0.06], thick: 0.4, wind: [1.0, 0, 0.6], lumps: 0.050, hug: 0.3, cut: 0.72, push: 0.4, settles: 0, flakes: { sprite: "bat", tone: [0.018, 0.012, 0.018], wide: 0.30, long: 0.30, much: 0.085, whirl: 1, off: 3.4 }, hum: ["home-ghost", 0.5, 1.3] },
    smoke: { tone: [0.16, 0.15, 0.155], thick: 1.1, wind: [1.2, 1.1, 0.6], lumps: 0.055, hug: 0, cut: 0.35, push: 0.3, settles: 0.6, flakes: { tone: [2.6, 1.0, 0.25], wide: 0.028, long: 0.05, much: 0.25, glow: 1, wobble: 0.8 }, hum: ["home-fire", 0.7, 0.7] },
    sawdust: { tone: [0.80, 0.60, 0.36], thick: 1.0, wind: [2.2, 0.3, 1.2], lumps: 0.058, hug: 0.25, cut: 0.15, push: 0.9, settles: 1.9, flakes: { tone: [0.98, 0.78, 0.48], wide: 0.026, long: 0.05, much: 0.7, wobble: 0.6 }, hum: ["home-breeze", 0.6, 0.85] },
    miasma: { tone: [0.20, 0.42, 0.10], thick: 1.05, wind: [0.9, 0.28, 0.7], lumps: 0.060, hug: 0.45, cut: 0.40, push: 0.4, settles: 0, flakes: { tone: [0.7, 2.0, 0.45], wide: 0.030, long: 0.030, much: 0.35, glow: 1, wobble: 1.1, whirl: 0.3 }, hum: ["home-under", 0.55, 0.85] },
    soot: { tone: [0.050, 0.046, 0.044], thick: 1.15, wind: [-1.6, 0.35, 0.5], lumps: 0.055, hug: 0.1, cut: 0.62, push: 0.5, settles: 1.4, flakes: { tone: [0.012, 0.011, 0.011], wide: 0.045, long: 0.060, much: 0.8, wobble: 0.9 }, hum: ["home-wind", 0.7, 0.75] },
    swarm: { tone: [0.20, 0.23, 0.14], thick: 0.34, wind: [0.5, 0, 0.4], lumps: 0.060, hug: 0.25, cut: 0.55, push: 0.5, settles: 0, flakes: { tone: [0.012, 0.012, 0.010], wide: 0.030, long: 0.050, much: 1, off: 1.6, wobble: 1.5 }, hum: ["home-swarm", 0.55, 1.0] },
    monsoon: { tone: [0.46, 0.54, 0.57], thick: 0.62, wind: [7.5, -26, 2.2], lumps: 0.030, hug: 0, cut: 0.42, push: 2.4, settles: 0, bolts: true, flakes: { tone: [0.80, 0.88, 0.94], wide: 0.0075, long: 1.0, much: 1, off: 2.0 }, hum: ["home-rain", 0.85, 0.95] },
    powder: { tone: [0.66, 0.64, 0.61], thick: 1.10, wind: [2.6, 0.5, 1.1], lumps: 0.075, hug: 0.25, cut: 0.30, push: 1.1, settles: 0.4, flakes: { tone: [1.0, 0.52, 0.18], wide: 0.016, long: 0.022, much: 0.35, wobble: 0.8 }, hum: ["home-breeze", 0.5, 0.7] },
    flour: { tone: [0.93, 0.91, 0.86], thick: 1.05, wind: [1.6, 0.2, 0.9], lumps: 0.060, hug: 0.2, cut: 0.12, push: 0.7, settles: 2.0, flakes: { tone: [1.0, 0.98, 0.94], wide: 0.030, long: 0.034, much: 0.6, wobble: 0.6 }, hum: ["home-breeze", 0.6, 0.8] },
    flare: { tone: [0.72, 0.17, 0.14], thick: 1.0, wind: [1.8, 0.7, 1.0], lumps: 0.055, hug: 0.35, cut: 0.10, push: 0.3, settles: 0, flakes: { tone: [3.0, 1.1, 0.5], wide: 0.026, long: 0.05, much: 0.18, glow: 1, wobble: 0.8 }, hum: ["home-crowd", 0.7, 1.05] },
  };
  // the pictures of what flies by, drawn once: four side by side
  const SPRITE = {
    bat: function (g, n) { g.fillStyle = "#fff"; g.beginPath(); g.moveTo(64, 52); g.lineTo(57, 38); g.lineTo(56, 52); g.quadraticCurveTo(40, 40 + n, 6, 36 + n * 3); g.quadraticCurveTo(12, 52, 10, 74); g.quadraticCurveTo(24, 62, 32, 78); g.quadraticCurveTo(44, 68, 54, 82); g.lineTo(64, 96); g.lineTo(74, 82); g.quadraticCurveTo(84, 68, 96, 78); g.quadraticCurveTo(104, 62, 118, 74); g.quadraticCurveTo(116, 52, 122, 36 + n * 3); g.quadraticCurveTo(88, 40 + n, 72, 52); g.lineTo(71, 38); g.closePath(); g.fill(); },
    leaf: function (g, n) { g.fillStyle = ["#d8762a", "#b8381c", "#e0a432", "#8a4a1e"][n]; g.beginPath(); g.moveTo(64, 8); if (n % 2) { g.bezierCurveTo(108, 34, 100, 88, 64, 112); g.bezierCurveTo(28, 88, 20, 34, 64, 8); } else for (let k = 1; k < 11; k++) { const a = k / 11 * TAU - Math.PI / 2, r = k % 2 ? 24 : 54 - Math.abs(k - 5.5) * 2; g.lineTo(64 + Math.cos(a) * r, 62 + Math.sin(a) * r); } g.closePath(); g.fill(); g.strokeStyle = "rgba(70,30,8,.6)"; g.lineWidth = 3; g.beginPath(); g.moveTo(64, 14); g.lineTo(64, 126); g.stroke(); },
  };
  const NOISE = "vec3 hash3(float n) { return fract(sin(vec3(n * 12.9898, n * 78.233, n * 37.719)) * 43758.5453); }";

  // A block of air, 64 × 64 × 64: lumps on lumps, without a seam. The clouds one looks into are made of it too (HOME.vapour).
  let block = null;
  HOME.billows = function (THREE) {
    if (block) return block; const N = 64, data = new Uint8Array(N * N * N), seed = function (a, b, c, k) { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647) + Math.imul(k, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967295; };
    [[6, 0.50], [12, 0.31], [24, 0.19]].forEach(function (o, round) {              // points thrown into boxes; the nearer the next one, the thicker: that makes round lumps with creases between them
      const M = o[0], at = new Float32Array(M * M * M * 3), S = M / N; for (let k = 0; k < M; k++) for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) for (let q = 0; q < 3; q++) at[((k * M + j) * M + i) * 3 + q] = seed(i, j, k, q + round * 5 + 1);
      for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const fx = x * S, fy = y * S, fz = z * S, cx = Math.floor(fx), cy = Math.floor(fy), cz = Math.floor(fz); let best = 4; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const n = (((cz + k + M) % M * M + (cy + j + M) % M) * M + (cx + i + M) % M) * 3, dx = cx + i + at[n] - fx, dy = cy + j + at[n + 1] - fy, dz = cz + k + at[n + 2] - fz, d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; } data[(z * N + y) * N + x] += Math.round(255 * o[1] * Math.max(0, 1 - Math.sqrt(best))); }
    });
    block = new THREE.Data3DTexture(data, N, N, N); block.format = THREE.RedFormat; block.minFilter = block.magFilter = THREE.LinearFilter; block.wrapS = block.wrapT = block.wrapR = THREE.RepeatWrapping; block.unpackAlignment = 1; block.needsUpdate = true; return block;
  };

  HOME.murk = function (THREE, kit, sky) {
    const FAR = [38, 27, 19.5, 14.2, 10.6, 8.0, 5.9], group = new THREE.Group(), fine = kit.fine, many = fine ? 2600 : 900; group.visible = false; group.renderOrder = 130;
    const shared = { time: { value: 0 }, strong: { value: 0 }, tone: { value: new THREE.Vector3() }, light: { value: new THREE.Vector3(1, 1, 1) }, robot: { value: new THREE.Vector3() }, lamp: { value: new THREE.Vector3() }, bolt: { value: 0 }, gone: { value: new THREE.Vector3() }, half_: { value: new THREE.Vector2(1, 1) } };

    // ── The sheets, the farthest first ──
    const at = [], far = [], index = []; FAR.forEach(function (d, n) { [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) { at.push(c[0], c[1], 0); far.push(d, n / (FAR.length - 1)); }); const k = n * 4; index.push(k, k + 1, k + 2, k, k + 2, k + 3); });
    const sheets = new THREE.BufferGeometry(); sheets.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); sheets.setAttribute("far", new THREE.Float32BufferAttribute(far, 2)); sheets.setIndex(index);
    const air = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false,
      uniforms: Object.assign({ billowMap: { value: HOME.billows(THREE) }, thick: { value: 1 }, lumps: { value: 0.05 }, hug: { value: 0 } }, shared),
      vertexShader: "attribute vec2 far; uniform vec2 half_; varying vec3 vAt; varying vec2 vFar; void main() { vec4 v = vec4(position.xy * half_ * far.x * 1.04, -far.x, 1.0); vFar = far; vAt = cameraPosition + transpose(mat3(viewMatrix)) * v.xyz; gl_Position = projectionMatrix * v; }",
      fragmentShader: `
        precision highp sampler3D; varying vec3 vAt; varying vec2 vFar; uniform mat4 projectionMatrix; uniform sampler3D billowMap; uniform float strong, thick, lumps, hug, bolt; uniform vec3 tone, light, robot, lamp, gone;
        #include <common>
        void main() {
          vec3 q = (vAt - gone) * lumps; float n = texture(billowMap, q).r * 0.58 + texture(billowMap, q * 2.7 + 0.31).r * 0.42, near = 1.0 - vFar.y;      // near: 1 for the farthest sheet, 0 for the nearest
          float low = smoothstep(-0.25, 0.9, vAt.y) * mix(1.0, exp(-max(0.0, vAt.y - 1.0) * 0.16), hug), much = mix(0.26, 0.95, near) * thick;
          float a = clamp(much * mix(0.30 + 1.55 * n, 1.0, near * 0.45), 0.0, 1.0) * low * smoothstep(0.0, 0.35 + 0.65 * vFar.y, strong) * mix(0.75, 1.0, strong);
          vec3 r = vAt - robot; a *= 1.0 - 0.62 * exp(-dot(r, r) * 0.055); if (a < 0.006) discard;
          vec3 c = tone * light * (0.62 + 0.75 * n) + tone * lamp * exp(-dot(r, r) * 0.05) + vec3(0.75, 0.85, 1.0) * bolt * (0.3 + n) * near;
          float deep = vFar.x * (1.0 + (n - 0.5) * 0.55); vec4 clip = projectionMatrix * vec4(0.0, 0.0, -deep, 1.0); gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);      // each sheet is as rough as its lumps: it meets a wall in no straight line
          gl_FragColor = vec4(c, min(a, 0.97));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const sheet = new THREE.Mesh(sheets, air); sheet.frustumCulled = false; sheet.renderOrder = 130; group.add(sheet);

    // ── What flies in it ──
    const quad = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(many * 4); for (let n = 0; n < many * 4; n++) seeds[n] = Math.random();
    quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]); quad.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4)); quad.instanceCount = many;
    const plain = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); plain.needsUpdate = true; const sprites = {};
    const bits = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      uniforms: Object.assign({ picture: { value: plain }, pictured: { value: 0 }, size: { value: new THREE.Vector2(0.02, 0.2) }, wind: { value: new THREE.Vector3() }, whirl: { value: 0 }, wobble: { value: 0 }, glow: { value: 0 }, off: { value: 1.2 }, own: { value: new THREE.Vector3(1, 1, 1) } }, shared),
      vertexShader: `
        attribute vec4 seed; uniform float time, whirl, wobble, pictured, strong, off; uniform vec2 size; uniform vec3 wind, gone, robot; varying vec2 vUv_; varying float vSeen, vKind; varying vec3 vRound;
        void main() {
          vec3 box = vec3(30.0, 13.0, 30.0), middle = cameraPosition - vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]) * 11.0; middle.y = 5.6; float quick = 0.75 + 0.5 * seed.w;
          vec3 way = wind * quick, p = middle + mod(seed.xyz * box + gone * quick - middle, box) - box * 0.5; p += wobble * vec3(sin(time * 2.1 + seed.x * 40.0), 0.4 * sin(time * 2.9 + seed.y * 50.0), cos(time * 1.7 + seed.z * 60.0));
          if (seed.x < whirl) { float turn = time * (1.5 + 1.6 * seed.y) * (seed.w > 0.2 ? 1.0 : -1.0) + seed.z * 40.0, r = 2.0 + 8.5 * seed.w * seed.w + 0.6 * sin(time * 1.3 + seed.y * 30.0); p = robot + vec3(cos(turn) * r, 0.9 + 5.2 * seed.z + 0.7 * sin(time * 1.9 + seed.x * 90.0), sin(turn) * r); way = vec3(-sin(turn), 0.0, cos(turn)) * (seed.w > 0.2 ? 1.0 : -1.0); }
          vec4 v = viewMatrix * vec4(p, 1.0); vec2 along = (mat3(viewMatrix) * way).xy; along = length(along) > 0.001 ? normalize(along) : vec2(0.0, 1.0); vec2 q = position.xy * vec2(size.x, size.y) * (0.7 + 0.6 * seed.y); vKind = floor(seed.w * 3.99);
          if (pictured > 1.5) { q.x *= 0.35 + 0.65 * abs(sin(time * 15.0 + seed.x * 70.0)); along = vec2(0.25 * along.x, 1.0); along = normalize(along); }
          else if (pictured > 0.5) { float a = time * (2.0 + 5.0 * seed.x) + seed.y * 9.0; along = vec2(cos(a), sin(a)); q.x *= 0.25 + 0.75 * abs(sin(a * 1.7)); }
          v.xy += vec2(along.y, -along.x) * q.x + along * q.y; vUv_ = position.xy * 0.5 + 0.5; vRound = p - robot; vSeen = smoothstep(off, off + 1.8, -v.z) * smoothstep(26.0, 16.0, -v.z) * smoothstep(seed.z, seed.z + 0.25, strong * 1.25); gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: `
        uniform sampler2D picture; uniform float pictured, glow, bolt; uniform vec3 own, light, lamp; varying vec2 vUv_; varying float vSeen, vKind; varying vec3 vRound;
        #include <common>
        void main() {
          vec2 q = vUv_ * 2.0 - 1.0; vec4 c = vec4(own, smoothstep(1.0, 0.25, length(q))); if (pictured > 0.5) { vec4 t = texture2D(picture, vec2((vUv_.x + vKind) * 0.25, vUv_.y)); c = vec4(t.rgb * own, smoothstep(0.35, 0.6, t.a)); }
          c.a *= vSeen; if (c.a < 0.02) discard; c.rgb *= mix(light * 1.1 + lamp * exp(-dot(vRound, vRound) * 0.05) + bolt * 0.6, vec3(1.0), glow); gl_FragColor = c;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const flying = new THREE.Mesh(quad, bits); flying.frustumCulled = false; flying.renderOrder = 131; group.add(flying);
    let now = null, blitz = 0;
    return { group: group, get kind() { return now; },
      set: function (kind) {
        const m = HOME.MURK[kind]; if (!m || now === m) return; now = m; shared.tone.value.fromArray(m.tone); air.uniforms.thick.value = m.thick; air.uniforms.lumps.value = m.lumps; air.uniforms.hug.value = m.hug || 0;
        const f = m.flakes; flying.visible = !!f; if (!f) return; const u = bits.uniforms; u.size.value.set(f.wide, f.long); u.wind.value.fromArray(m.wind); u.whirl.value = f.whirl || 0; u.wobble.value = f.wobble || 0; u.glow.value = f.glow || 0; u.off.value = f.off || 1.2; u.own.value.fromArray(f.tone); quad.instanceCount = Math.round(many * f.much);
        u.pictured.value = f.sprite === "bat" ? 2 : f.sprite ? 1 : 0; if (f.sprite && !sprites[f.sprite]) { sprites[f.sprite] = HOME.paint(THREE, 512, 128, function (g) { for (let n = 0; n < 4; n++) { g.save(); g.translate(n * 128, 0); SPRITE[f.sprite](g, n); g.restore(); } }); } u.picture.value = f.sprite ? sprites[f.sprite] : plain; bits.blending = f.glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      },
      flash: function (strong) { blitz = strong; },
      /** strong: how much of it there is; it comes and goes with it. */
      step: function (dt, seconds, strong, rider, floor_) {
        group.visible = strong > 0.01 && !!now; if (!group.visible) return; const c = kit.camera, tall = Math.tan(c.fov * Math.PI / 360), s = sky.shine, a = sky.around, w = now.wind; shared.time.value = seconds; shared.strong.value = strong; shared.half_.value.set(tall * c.aspect * kit.over.x, tall * kit.over.y);
        shared.gone.value.x += w[0] * dt; shared.gone.value.y += w[1] * dt; shared.gone.value.z += w[2] * dt; ["x", "y", "z"].forEach(function (k) { if (Math.abs(shared.gone.value[k]) > 3000) shared.gone.value[k] = 0; });
        const least = 0.10, part = function (p, q) { return Math.max(least, 0.80 * p + 0.16 * q); }; shared.light.value.set(part(a.r === undefined ? a.x : a.r, s.r === undefined ? s.x : s.r), part(a.g === undefined ? a.y : a.g, s.g === undefined ? s.y : s.g), part(a.b === undefined ? a.z : a.b, s.b === undefined ? s.z : s.b));
        shared.robot.value.set(rider.x, 0.8, rider.z); shared.lamp.value.set(0.55, 0.62, 0.70).multiplyScalar(strong); blitz *= Math.exp(-dt * 5); shared.bolt.value = blitz * (0.65 + 0.35 * Math.sin(seconds * 70)); },
      warm: function () { group.visible = true; shared.strong.value = 0.001; } };
  };
})();
