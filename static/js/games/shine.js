/* Station Shine: the streamer rides a polisher pod across the glass deck of a space station (tiknova/shine.py).
   Everything on the deck and around it is our own, built from shapes in one style: white shells with round edges and lines
   of light. The decks themselves, one for every shift, are in static/js/games/shine_decks.js. The page
   (templates/overlays/shine.html) gives the words and the panels; SHINE.start(THREE, options) builds the deck step by
   step (a generator for P3.build: every yield says how far it is) and returns what the page calls when the server
   speaks: event(data), state(next), round(next), won(next). It stands still until the page calls open(). */
(function () {
  "use strict";
  const TAU = Math.PI * 2, RADII = { small: 15, medium: 19, large: 24 }, POWER = { small: 7.6, medium: 7.0, large: 6.4 };      // metres, and square metres the brushes clean in a second
  const TOTAL = 100000;                                          // what a dusty deck counts as, whatever its size
  // The recorded sound of every effect (scripts/game_sounds.py), and the signal the band of the deck plays for it (static/js/music.js). While the music is off, a plain sound stands in for a tune.
  const SOUND = { drone: "pop-1", turbo: "pop-3", crew: "pop-2", wave: "pop-2", pulse: "pop-1", dust: "dust", slime: "slime", jam: "jam", blackout: "bump-1", storm: "storm", airlock: "blast", zero: "storm" };
  const TUNED = { drone: "helper", turbo: "turbo", crew: "crew", wave: "bubbles", pulse: "pulse", blackout: "dark", zero: "tornado" };
  // The pod seen from above, for what it bumps into: its hull behind, its middle, the two brushes that stand out ahead and to the sides,
  // and one more between the brushes, so that no corner and no pin gets caught in the gap between them.
  const SHAPE = [{ x: 0, z: -0.42, r: 0.74 }, { x: 0, z: 0.34, r: 0.78 }, { x: -0.62, z: 1.02, r: 0.58 }, { x: 0.62, z: 1.02, r: 0.58 }, { x: 0, z: 1.08, r: 0.5 }];
  const DUST = [0.95, 0.92, 1], SLIME = [0.55, 0.9, 0.16], TRACK = 2.44;      // the colour of a grain of each in the air (dust in the light is brighter than dust that lies), and how wide the brushes clean
  const HEAT = [[206, 197, 236], [253, 224, 71], [251, 146, 60], [239, 68, 68]];      // the map's colours for dust: a plain layer, then heaps of about three, six and ten layers
  const wrap = function (angle) { return Math.atan2(Math.sin(angle), Math.cos(angle)); };
  const hue = function (text) { let sum = 0; for (let i = 0; i < text.length; i++) sum = (sum * 31 + text.charCodeAt(i)) % 360; return sum; };

  // ── Pictures painted for the scene ──────────────────────────────────────
  function paint(width, height, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    draw(canvas.getContext("2d"), width, height);
    return canvas;
  }
  /** Chance that comes out the same for the same seed. */
  function dice(seed) { return function () { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function sky(g, w, h) {                                        // space all around: clouds of glowing gas with dark lanes in them. The stars are points of light of their own (P3.Stars).
    const roll = dice(20261222), table = new Float32Array(4096), picture = g.createImageData(w, h);
    for (let i = 0; i < 4096; i++) table[i] = roll();
    const lattice = function (x, y, z) { return table[(x * 73 + y * 157 + z * 311) & 4095]; };
    const smooth = function (x, y, z) {                           // chance that changes smoothly in all three directions, so the picture has no seam
      const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = x - i, b = y - j, c = z - k;
      a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
      const low = (lattice(i, j, k) * (1 - a) + lattice(i + 1, j, k) * a) * (1 - b) + (lattice(i, j + 1, k) * (1 - a) + lattice(i + 1, j + 1, k) * a) * b;
      const high = (lattice(i, j, k + 1) * (1 - a) + lattice(i + 1, j, k + 1) * a) * (1 - b) + (lattice(i, j + 1, k + 1) * (1 - a) + lattice(i + 1, j + 1, k + 1) * a) * b;
      return low * (1 - c) + high * c;
    };
    const cloud = function (x, y, z) { let sum = 0, much = 0.5, size = 1; for (let n = 0; n < 5; n++) { sum += smooth(x * size + 40, y * size + 40, z * size + 40) * much; much *= 0.5; size *= 2.03; } return sum; };
    for (let row = 0; row < h; row++) for (let column = 0; column < w; column++) {
      const turn = column / w * TAU, tilt = row / h * Math.PI, x = Math.cos(turn) * Math.sin(tilt), y = Math.cos(tilt), z = Math.sin(turn) * Math.sin(tilt);
      const bend = cloud(x * 1.3 + 7, y * 1.3, z * 1.3), gas = Math.max(0, cloud(x * 1.9 + bend * 1.6, y * 2.6 + bend, z * 1.9) - 0.43) * 2.6, warm = smooth(x * 1.4 + 60, y * 1.4 + 60, z * 1.4 + 60), dark = 1 - Math.max(0, cloud(x * 4.1 + 20, y * 4.1, z * 4.1 + bend * 2) - 0.45) * 2.4;
      const band = Math.exp(-Math.pow((y - 0.35 * x) * 2.1, 2)), much = Math.pow(gas, 1.35) * (0.35 + 0.9 * band) * Math.max(0.15, dark), at = (row * w + column) * 4;
      picture.data[at] = 5 + 14 * band + 255 * much * (0.20 + 0.95 * warm); picture.data[at + 1] = 7 + 13 * band + 255 * much * (0.42 - 0.12 * warm); picture.data[at + 2] = 20 + 30 * band + 255 * much * (0.98 - 0.28 * warm); picture.data[at + 3] = 255;
    }
    g.putImageData(picture, 0, 0);
  }
  function bands(g, w, h) {                                      // a gas planet: bands of colour with a little unrest
    const colours = ["#f6c27a", "#e8935a", "#f3d9a4", "#c9694a", "#f0b878", "#a8553f", "#f7e0b5", "#d98a5c"];
    for (let y = 0; y < h; y++) {
      const band = (y / h * 9 + Math.sin(y * 0.09) * 0.35), index = Math.floor(band) % colours.length;
      g.fillStyle = colours[(index + colours.length) % colours.length]; g.fillRect(0, y, w, 1);
    }
    for (let i = 0; i < 260; i++) { g.globalAlpha = 0.12; g.fillStyle = i % 2 ? "#fff3d6" : "#7a3b2a"; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 70, 2 + Math.random() * 5, 0, 0, TAU); g.fill(); }
    g.globalAlpha = 1;
  }
  function rings(g, w) {                                         // the planet's rings, seen from above
    const mid = w / 2;
    for (let r = mid; r > mid * 0.58; r -= 1) {
      const part = (r - mid * 0.58) / (mid * 0.42);
      g.strokeStyle = "rgba(246, 224, 181," + (0.12 + 0.5 * Math.abs(Math.sin(part * 23)) * (part < 0.08 || part > 0.94 ? 0.3 : 1)).toFixed(3) + ")";
      g.beginPath(); g.arc(mid, mid, r, 0, TAU); g.stroke();
    }
  }
  /** The deck's inlay: a rose of lines of light in the dark glass, a new one for every shift (seed), so nobody knows what the dust
      hides. Returns two pictures: the glass with its seams, and what glows in it. They are as wide as the deck (R metres to its rim). */
  function inlay(seed, R, w, looks) {
    const roll = dice(seed || 1), pick = function (list) { return list[Math.floor(roll() * list.length)]; }, mid = w / 2, inner = 2.45 / R, metre = mid / R;
    const colours = pick(looks.inks);
    const glass = paint(w, w, function (g) {
      const fade = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
      fade.addColorStop(0, looks.glass[0]); fade.addColorStop(0.55, looks.glass[1]); fade.addColorStop(1, looks.glass[2]); g.fillStyle = fade; g.fillRect(0, 0, w, w);
      for (let ring = 0; ring < 7; ring++) for (let n = 0; n < 32; n++) {      // plates of glass, no two quite the same
        g.fillStyle = roll() < 0.5 ? "rgba(140,170,255," + (roll() * 0.05).toFixed(3) + ")" : "rgba(0,0,12," + (roll() * 0.16).toFixed(3) + ")";
        g.beginPath(); g.arc(mid, mid, mid * (ring + 1) / 7, n / 32 * TAU, (n + 1) / 32 * TAU); g.arc(mid, mid, mid * ring / 7, (n + 1) / 32 * TAU, n / 32 * TAU, true); g.fill();
      }
      g.strokeStyle = "rgba(4,6,20,.75)"; g.lineWidth = w / 900;
      for (let ring = 1; ring < 7; ring++) { g.beginPath(); g.arc(mid, mid, mid * ring / 7, 0, TAU); g.stroke(); }
      for (let n = 0; n < 32; n++) { const turn = n / 32 * TAU; g.beginPath(); g.moveTo(mid + Math.cos(turn) * mid * (n % 2 ? 2 / 7 : 0.1), mid + Math.sin(turn) * mid * (n % 2 ? 2 / 7 : 0.1)); g.lineTo(mid + Math.cos(turn) * mid, mid + Math.sin(turn) * mid); g.stroke(); }
    });
    const glow = paint(w, w, function (g) {
      g.fillStyle = "#000"; g.fillRect(0, 0, w, w); g.translate(mid, mid); g.lineCap = g.lineJoin = "round";
      const at = function (turn, far) { return [Math.cos(turn) * far * mid, Math.sin(turn) * far * mid]; };
      const pen = function (colour, wide, strength) { g.strokeStyle = g.fillStyle = colour; g.lineWidth = wide * metre; g.globalAlpha = strength; };
      const ring = function (far, colour, wide) { pen(colour, wide || 0.05, 0.9); g.beginPath(); g.arc(0, 0, far * mid, 0, TAU); g.stroke(); };
      const each = function (count, off, draw) { for (let n = 0; n < count; n++) draw((n + off) / count * TAU, n); };
      const KINDS = {
        petals: function (a, b, n, one, two) { each(n, 0, function (turn) { const half = Math.PI / n * 0.92, from = at(turn, a), to = at(turn, b), left = at(turn - half, a + (b - a) * 0.55), right = at(turn + half, a + (b - a) * 0.55); g.beginPath(); g.moveTo(from[0], from[1]); g.quadraticCurveTo(left[0], left[1], to[0], to[1]); g.quadraticCurveTo(right[0], right[1], from[0], from[1]); pen(one, 0.05, 0.09); g.fill(); pen(one, 0.055, 0.95); g.stroke(); const heart = at(turn, a + (b - a) * 0.62); pen(two, 0.05, 1); g.beginPath(); g.arc(heart[0], heart[1], 0.09 * metre, 0, TAU); g.fill(); }); },
        star: function (a, b, n, one) { const skip = pick([3, 5]); pen(one, 0.04, 0.8); for (let from = 0; from < n; from++) { const p = at(from / n * TAU, b), q = at((from + skip) / n * TAU, b); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); } },
        pearls: function (a, b, n, one, two) { const far = (a + b) / 2, big = Math.min((b - a) * 0.36, Math.PI * far / n * 0.72); each(n, 0.5, function (turn, k) { const p = at(turn, far); pen(k % 2 ? one : two, 0.05, 0.95); g.beginPath(); g.arc(p[0], p[1], big * mid, 0, TAU); g.stroke(); g.globalAlpha = 0.14; g.fill(); pen(two, 0.05, 1); g.beginPath(); g.arc(p[0], p[1], big * mid * 0.28, 0, TAU); g.fill(); }); },
        moons: function (a, b, n, one, two) { const far = (a + b) / 2, big = Math.min((b - a) * 0.36, Math.PI * far / n * 0.7) * mid; each(n, 0.5, function (turn, k) { const p = at(turn, far), phase = Math.cos(k / n * TAU); g.save(); g.translate(p[0], p[1]); g.rotate(turn); pen(one, 0.035, 0.7); g.beginPath(); g.arc(0, 0, big, 0, TAU); g.stroke(); pen(two, 0.03, 0.55); g.beginPath(); g.arc(0, 0, big * 0.86, -Math.PI / 2, Math.PI / 2); g.ellipse(0, 0, Math.abs(phase) * big * 0.86, big * 0.86, 0, Math.PI / 2, -Math.PI / 2, phase < 0); g.fill(); g.restore(); }); },
        rays: function (a, b, n, one, two) { each(n * 2, 0, function (turn, k) { const p = at(turn, a), q = at(turn, k % 2 ? a + (b - a) * 0.55 : b); pen(k % 2 ? one : two, 0.045, 0.9); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); g.save(); g.translate(q[0], q[1]); g.rotate(turn + Math.PI / 4); const half = (k % 2 ? 0.09 : 0.16) * metre; g.fillRect(-half, -half, half * 2, half * 2); g.restore(); }); },
        wave: function (a, b, n, one, two) { [0, Math.PI].forEach(function (off, k) { pen(k ? one : two, 0.05, 0.9); g.beginPath(); for (let step = 0; step <= 720; step++) { const turn = step / 720 * TAU, p = at(turn, (a + b) / 2 + (b - a) * 0.4 * Math.sin(turn * n + off)); if (step) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); } g.stroke(); }); },
        arches: function (a, b, n, one, two) { const wide = TAU / n; [0, 0.5].forEach(function (off, k) { each(n, off, function (turn) { const p = at(turn - wide / 2, a), q = at(turn + wide / 2, a), top = at(turn, b + (b - a) * 0.75); pen(k ? one : two, 0.045, 0.9); g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(top[0], top[1], q[0], q[1]); g.stroke(); }); }); },
        signs: function (a, b, n, one, two) { each(n, 0.5, function (turn) { const count = 4 + Math.floor(roll() * 3), dots = []; for (let k = 0; k < count; k++) dots.push(at(turn + (roll() - 0.5) * TAU / n * 0.75, a + (b - a) * (0.12 + 0.76 * (k + roll() * 0.6) / count))); pen(one, 0.03, 0.65); g.beginPath(); dots.forEach(function (dot, k) { if (k) g.lineTo(dot[0], dot[1]); else g.moveTo(dot[0], dot[1]); }); g.stroke(); dots.forEach(function (dot, k) { pen(two, 0.03, 1); g.beginPath(); g.arc(dot[0], dot[1], (k % 3 ? 0.07 : 0.12) * metre, 0, TAU); g.fill(); }); }); },      // signs of stars
      };
      const edges = [inner, 0.30 + roll() * 0.05, 0.47 + roll() * 0.05, 0.64 + roll() * 0.05, 0.80 + roll() * 0.03, 0.955], names = Object.keys(KINDS), used = [];
      for (let band = 0; band < 5; band++) {
        let kind; do kind = pick(names); while (used.includes(kind));
        used.push(kind);
        const a = edges[band] + 0.012, b = edges[band + 1] - 0.012, one = colours[band % 2], two = colours[band % 2 ? 0 : 2];
        KINDS[kind](a, b, band ? 16 : 8, one, two);
        ring(edges[band + 1], colours[(band + 1) % 2], 0.045); if (roll() < 0.6) ring(edges[band + 1] - 0.011, colours[2], 0.022);
      }
      ring(inner - 0.005, colours[0], 0.05);
    });
    return { glass: glass, glow: glow };
  }
  function grain(g, w) {                                         // dirt: fine pale grains, in the colour of the deck it lies on; its drifts and its glitter come from the floor's own look (P3.Floor)
    const picture = g.createImageData(w, w), roll = dice(7);
    for (let at = 0; at < w * w * 4; at += 4) { const shade = 206 + (roll() + roll() - 1) * 46; picture.data[at] = picture.data[at + 1] = picture.data[at + 2] = shade; picture.data[at + 3] = 255; }
    g.putImageData(picture, 0, 0);
    for (let i = 0; i < 1500; i++) { g.fillStyle = roll() < 0.5 ? "rgba(255,255,255,.55)" : "rgba(96,90,110,.45)"; g.beginPath(); g.arc(roll() * w, roll() * w, 0.6 + roll() * 1.2, 0, TAU); g.fill(); }
  }
  /** The pod's paint: white plates with fine seams, a broad stripe over its back and its number on both sides. */
  function plates(g, w, h) {
    g.fillStyle = "#f3f6ff"; g.fillRect(0, 0, w, h);
    const fade = g.createLinearGradient(0, 0, 0, h); fade.addColorStop(0, "rgba(120,140,200,.28)"); fade.addColorStop(0.3, "rgba(255,255,255,0)"); fade.addColorStop(0.75, "rgba(255,255,255,0)"); fade.addColorStop(1, "rgba(120,140,200,.2)"); g.fillStyle = fade; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(58,70,120,.55)"; g.lineWidth = 2;
    [0.3, 0.52, 0.7].forEach(function (at) { g.beginPath(); g.moveTo(0, h * at); g.lineTo(w, h * at); g.stroke(); });
    [0.06, 0.44, 0.56, 0.94].forEach(function (at) { g.beginPath(); g.moveTo(w * at, h * 0.3); g.lineTo(w * at, h * 0.7); g.stroke(); });
    g.fillStyle = "rgba(58,70,120,.5)"; for (let n = 0; n < 40; n++) [0.285, 0.715].forEach(function (at) { g.beginPath(); g.arc(w * (n + 0.5) / 40, h * at, 1.8, 0, TAU); g.fill(); });
  }

  function* start(THREE, o) {
    const kit = P3.boot(THREE, o.canvas, o.state.quality), scene = kit.scene, camera = kit.camera, T = o.T, extras = kit.fine ? o.extras : null;
    const R = RADII[o.state.size] || RADII.medium, power = POWER[o.state.size] || POWER.medium, world = { radius: R - 0.45, rounds: [], boxes: [], soft: [] };      // the deck ends at the posts of the rim, for everything that drives or rolls
    const texture = function (canvas, repeat) { const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; if (repeat) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(repeat, repeat); } map.anisotropy = 4; return map; };
    const solid = function (colour, rough, metal, glow, strength) { return new THREE.MeshStandardMaterial({ color: colour, roughness: rough, metalness: metal || 0, emissive: glow || 0x000000, emissiveIntensity: strength === undefined ? 1 : strength }); };
    const put = function (parent, geometry, material, x, y, z, shadow) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow !== false; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // ── The materials everything here is made of: white shells, navy, a warm orange, lines of light (the pod's own look) ──
    const METAL = solid(0x263062, 0.36, 0.6), WHITE = solid(0xeef2ff, 0.22, 0.06), DARK = solid(0x141a38, 0.5, 0.45), ORANGE = solid(0xff7a1a, 0.34, 0.05), AQUA = solid(0x1f9fc4, 0.34, 0.08), CYAN = solid(0x0b3a4a, 0.4, 0.2, 0x38e8ff, 1.15), AMBER = solid(0x4a2a0b, 0.4, 0.2, 0xffa63d, 1.2);
    // The materials of the deck that is played right now: they take on its colours (SHINE_DECKS), and the rim with its posts wears them too.
    const look = { shell: solid(0xeef2ff, 0.22, 0.06), shellBoth: null, metal: solid(0x263062, 0.36, 0.6), dark: solid(0x141a38, 0.5, 0.45), accent: solid(0xff7a1a, 0.34, 0.05), second: solid(0x1f9fc4, 0.34, 0.08), line: solid(0x0b2630, 0.4, 0.2, 0x38e8ff, 1.15), warm: solid(0x35200c, 0.4, 0.2, 0xffa63d, 1.2), colours: null };
    look.shellBoth = look.shell.clone(); look.shellBoth.side = THREE.DoubleSide;
    const block = function (w, h, d, r) {                         // a box with round edges: nothing on this deck has a sharp corner
      const edge = Math.min(r, w * 0.45, h * 0.45, d * 0.45), bevel = edge * 0.6, x = w / 2 - edge, y = h / 2 - edge, corner = edge - bevel, shape = new THREE.Shape();
      shape.absarc(x, y, corner, 0, Math.PI / 2, false); shape.absarc(-x, y, corner, Math.PI / 2, Math.PI, false); shape.absarc(-x, -y, corner, Math.PI, Math.PI * 1.5, false); shape.absarc(x, -y, corner, Math.PI * 1.5, TAU, false); shape.closePath();
      return new THREE.ExtrudeGeometry(shape, { depth: d - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 5 }).center();
    };
    const turned = function (points, sides) { return new THREE.LatheGeometry(points.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), sides || 32); };
    const still = new THREE.Group();                              // what never moves: welded together below, so it is drawn with a few strokes
    scene.add(still);
    const firmly = function (x, z, r) { world.rounds.push({ x: x, z: z, r: r }); };      // what stands firm is for the pod as big as it looks: nothing on the deck can be driven through

    yield [0.24, "space"];
    // ── Space outside ─────────────────────────────────────────────────────
    const heavens = new THREE.Group();
    scene.add(heavens);
    heavens.add(new THREE.Mesh(new THREE.SphereGeometry(1400, 48, 24), new THREE.MeshBasicMaterial({ map: texture(paint(1024, 512, sky)), side: THREE.BackSide, fog: false })));
    const stars = P3.Stars(THREE, 3400, 1300);
    heavens.add(stars);
    const airy = function (colour, strength, power) {             // the thin bright edge of air around a planet
      return new THREE.ShaderMaterial({ uniforms: { tint: { value: new THREE.Color(colour) }, to: { value: SUN } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
        vertexShader: "varying vec3 vN; varying vec3 vP; void main() { vN = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
        fragmentShader: "uniform vec3 tint; uniform vec3 to; varying vec3 vN; varying vec3 vP; void main() { float edge = pow(clamp(-dot(normalize(vN), normalize(cameraPosition - vP)) * " + power.toFixed(1) + ", 0.0, 1.0), 2.2); gl_FragColor = vec4(tint * edge * " + strength.toFixed(2) + " * (0.12 + 0.88 * smoothstep(-0.35, 0.6, dot(normalize(vN), to))), 1.0); }" });
    };
    const SUN = new THREE.Vector3(-26, 40, 30).normalize(), far = { x: 400, y: 70, z: -560 };
    const planet = put(scene, new THREE.SphereGeometry(200, 64, 40), new THREE.MeshStandardMaterial({ map: texture(paint(1024, 512, bands)), roughness: 1, fog: false }), far.x, far.y, far.z, false);      // opposite the sun, so its bright side looks at the deck, and low, so it rises over the rim
    planet.rotation.z = 0.32;
    put(scene, new THREE.SphereGeometry(214, 48, 32), airy(0xffb27a, 1.1, 3.2), far.x, far.y, far.z, false);
    const belt = put(scene, new THREE.RingGeometry(262, 440, 160), new THREE.MeshBasicMaterial({ map: texture(paint(1024, 1024, rings)), transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }), far.x, far.y, far.z, false);
    belt.rotation.set(Math.PI / 2 - 0.30, 0.2, 0);
    const moon = put(scene, new THREE.SphereGeometry(26, 40, 24), solid(0xc3cbe0, 1), -480, 170, -420, false);
    moon.material.fog = false;
    put(scene, new THREE.SphereGeometry(28.4, 32, 20), airy(0x86b8ff, 0.8, 3.4), -480, 170, -420, false);
    scene.fog = new THREE.FogExp2(0x070a1e, 0.0022);
    const flare = paint(256, 256, function (g, w) { const fade = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); fade.addColorStop(0, "#ffffff"); fade.addColorStop(0.1, "rgba(255,244,214,.95)"); fade.addColorStop(0.36, "rgba(255,200,120,.2)"); fade.addColorStop(1, "rgba(255,200,120,0)"); g.fillStyle = fade; g.fillRect(0, 0, w, w); });
    const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(flare), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    star.position.copy(SUN).multiplyScalar(1200); star.scale.setScalar(420);      // the sun, where the light comes from
    scene.add(star);
    // The rest of the station: round modules on arms around the deck, with lit windows, and far out a gate through which small shuttles come and go.
    const outside = new THREE.Group(), windows = texture(paint(256, 64, function (g, w, h) { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); const roll = dice(5); for (let x = 6; x < w; x += 12) [18, 42].forEach(function (y) { if (roll() < 0.62) { g.fillStyle = roll() < 0.7 ? "#ffd9a0" : "#9fe8ff"; g.fillRect(x, y, 6, 7); } }); }));
    const hut = new THREE.MeshStandardMaterial({ color: 0x7f8bb4, roughness: 0.45, metalness: 0.2, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 1.5 });
    [[0.45, 78, 3, 7], [1.75, 92, -5, 9], [2.85, 74, 7, 5.5], [3.9, 96, -1, 8], [5.15, 104, 10, 6.5]].forEach(function (spec) {
      const x = Math.cos(spec[0]) * spec[1], z = Math.sin(spec[0]) * spec[1], arm = put(outside, new THREE.CylinderGeometry(0.9, 0.9, spec[1] - R, 10), METAL, x * (spec[1] + R) / 2 / spec[1], -4 + spec[2] * 0.3, z * (spec[1] + R) / 2 / spec[1], false);
      arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, spec[2] + 4, z).normalize());
      put(outside, new THREE.CapsuleGeometry(spec[3] * 0.62, spec[3] * 0.7, 10, 28), hut, x, spec[2], z, false);
      put(outside, new THREE.TorusGeometry(spec[3] * 0.72, 0.35, 8, 40), WHITE, x, spec[2] + spec[3] * 0.36, z, false).rotation.x = Math.PI / 2;
      put(outside, new THREE.TorusGeometry(spec[3] * 0.72, 0.35, 8, 40), ORANGE, x, spec[2] - spec[3] * 0.36, z, false).rotation.x = Math.PI / 2;
    });
    put(outside, new THREE.TorusGeometry(R + 1.6, 1.1, 10, 72), DARK, 0, -1.6, 0, false).rotation.x = Math.PI / 2;
    scene.add(outside);
    const gate = new THREE.Group(), GATE = new THREE.Vector3(-150, 26, -190);
    gate.position.copy(GATE); gate.lookAt(0, 8, 0);
    put(gate, new THREE.TorusGeometry(17, 1.5, 12, 64), WHITE, 0, 0, 0, false);
    put(gate, new THREE.TorusGeometry(15.4, 0.32, 8, 64), CYAN, 0, 0, 0.5, false);
    for (let n = 0; n < 8; n++) { const turn = n / 8 * TAU, clamp = put(gate, block(4.4, 3.4, 4, 0.7), n % 2 ? ORANGE : METAL, Math.cos(turn) * 17, Math.sin(turn) * 17, 0, false); clamp.rotation.z = turn; }
    const veil = put(gate, new THREE.CircleGeometry(15.2, 48), new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, open: { value: 0.25 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: "varying vec2 vAt; void main() { vAt = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform float time; uniform float open; varying vec2 vAt; float roll(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(roll(i), roll(i + vec2(1.0, 0.0)), f.x), mix(roll(i + vec2(0.0, 1.0)), roll(i + vec2(1.0, 1.0)), f.x), f.y); } void main() { float far = length(vAt) * 2.0, bend = 2.6 * (1.0 - far) + time * 0.12; vec2 p = mat2(cos(bend), -sin(bend), sin(bend), cos(bend)) * vAt * 5.0; float gas = soft(p + time * 0.10) * 0.6 + soft(p * 2.3 - time * 0.16) * 0.4; float body = smoothstep(0.30, 0.85, gas), rim = pow(clamp(far, 0.0, 1.0), 5.0) * smoothstep(1.0, 0.96, far); gl_FragColor = vec4(mix(vec3(0.05, 0.22, 0.62), vec3(0.50, 0.42, 1.0), body) * (0.20 + 0.8 * body) * (0.35 + 1.9 * open) + vec3(0.2, 0.7, 1.0) * rim * (0.4 + open), 1.0); }" }), 0, 0, 0, false);
    scene.add(gate);
    const shuttles = [0, 1].map(function (n) {                    // one flies in while the other waits: a slow light to look at
      const ship = new THREE.Group();
      put(ship, new THREE.CapsuleGeometry(1.5, 4.2, 8, 18), WHITE, 0, 0, 0, false).rotation.x = Math.PI / 2;
      put(ship, new THREE.TorusGeometry(1.56, 0.24, 8, 24), ORANGE, 0, 0, -1.2, false);
      put(ship, new THREE.SphereGeometry(1.05, 16, 12), solid(0x101a3a, 0.1, 0.3, 0x4fd8ff, 0.7), 0, 0.42, 2.4, false);
      const trail = put(ship, new THREE.ConeGeometry(0.9, 7, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0x7fdcff, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), 0, 0, -7, false);
      trail.rotation.x = -Math.PI / 2;
      ship.visible = false; scene.add(ship);
      return { group: ship, born: -1, side: n ? 1 : -1 };
    });
    const ahead_ = new THREE.Vector3();
    let nextFlight = 4000;

    // ── Light ─────────────────────────────────────────────────────────────
    const hemi = new THREE.HemisphereLight(0x8fa8ff, 0x241640, 0.55), sun = new THREE.DirectionalLight(0xffe6c8, 2.5);
    sun.position.set(-26, 40, 30);
    sun.castShadow = kit.fine;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -R - 2, right: R + 2, top: R + 2, bottom: -R - 2, near: 1, far: 120 });
    sun.shadow.bias = -0.0005; sun.shadow.radius = 3; sun.shadow.autoUpdate = false;
    sun.shadow.camera.updateProjectionMatrix();
    const globeLight = new THREE.PointLight(0x4fd8ff, 46, R * 1.5, 1.6), nook = new THREE.PointLight(0xffb070, 0, 9, 1.5);      // nook: one warm lamp for all the corners; it is always at the corner the pod is near, so ten lamps cost as much as one
    globeLight.position.set(0, 4.4, 0);
    scene.add(hemi, sun, globeLight, nook);
    const lit = [[hemi, 0.55], [sun, 2.5]];                       // the lights a power cut takes, with their strength

    yield [0.38, "station"];
    // ── The deck ──────────────────────────────────────────────────────────
    const deckLook = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.17, metalness: 0.35, envMapIntensity: 0.5, emissive: 0xffffff, emissiveIntensity: 1 });
    const deck = put(scene, new THREE.CircleGeometry(R, 128), deckLook, 0, 0, 0, false);
    deck.rotation.x = -Math.PI / 2;
    let drawn = 0;
    function engrave(seed) {                                      // the picture under the dust: another one for every shift
      if (drawn === seed + look.colours.dust) return;
      drawn = seed + look.colours.dust;
      const pictures = inlay(seed, R, kit.fine ? 2048 : 1024, look.colours);
      [["map", pictures.glass], ["emissiveMap", pictures.glow]].forEach(function (pair) { if (deckLook[pair[0]]) deckLook[pair[0]].dispose(); deckLook[pair[0]] = texture(pair[1]); deckLook[pair[0]].anisotropy = 8; });
    }
    const lamps = [];                                             // one on every post of the rim: it shines when the part of the deck in front of it is clean
    const postShape = turned([[0, 0], [0.24, 0], [0.24, 0.1], [0.13, 0.22], [0.11, 1.2], [0.2, 1.34], [0.2, 1.42], [0, 1.42]], 16);
    for (let spoke = 0; spoke < 16; spoke++) {
      const turn = spoke / 16 * TAU + 0.196, x = Math.cos(turn) * (R - 0.25), z = Math.sin(turn) * (R - 0.25);
      put(still, postShape, look.shell, x, 0, z);
      lamps.push(put(scene, new THREE.SphereGeometry(0.19, 16, 12), solid(0x101522, 0.4, 0, 0x3b4a7a, 1.0), x, 1.56, z, false));
    }
    put(still, new THREE.CylinderGeometry(R, R, 1.1, 96, 1, true), new THREE.MeshStandardMaterial({ color: 0x1b2147, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }), 0, 0.55, 0);
    const plate = block(R * 0.17, 0.66, 0.12, 0.1);
    for (let panel = 0; panel < 32; panel++) { const turn = (panel + 0.5) / 32 * TAU, piece = put(still, plate, panel % 4 === 0 ? look.accent : panel % 2 ? look.shell : look.metal, Math.cos(turn) * (R - 0.08), 0.5, Math.sin(turn) * (R - 0.08), false); piece.rotation.y = -turn + Math.PI / 2; }
    put(still, new THREE.TorusGeometry(R - 0.03, 0.055, 8, 160), look.line, 0, 1.12, 0, false).rotation.x = Math.PI / 2;
    put(still, new THREE.TorusGeometry(R - 0.12, 0.03, 6, 160), look.warm, 0, 0.12, 0, false).rotation.x = Math.PI / 2;
    for (let rib = 0; rib < 8; rib++) put(still, new THREE.TorusGeometry(R, 0.13, 8, 72, Math.PI), look.metal, 0, 0, 0, kit.fine).rotation.y = rib * Math.PI / 8;
    [0.5, 0.86].forEach(function (lift) { put(still, new THREE.TorusGeometry(R * Math.sqrt(1 - lift * lift), 0.1, 8, 96), look.metal, 0, R * lift, 0, false).rotation.x = Math.PI / 2; });
    put(still, new THREE.TorusGeometry(R * Math.sqrt(1 - 0.86 * 0.86) - 0.12, 0.05, 6, 96), look.line, 0, R * 0.86 - 0.06, 0, false).rotation.x = Math.PI / 2;
    const dome = put(scene, new THREE.SphereGeometry(R + 0.1, 48, 20, 0, TAU, 0, Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { tint: { value: new THREE.Color(0x5f8fff) }, much: { value: 0.16 } }, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      vertexShader: "varying vec3 vN; varying vec3 vP; void main() { vN = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
      fragmentShader: "uniform vec3 tint; uniform float much; varying vec3 vN; varying vec3 vP; void main() { float edge = clamp(1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vP))), 0.0, 1.0); gl_FragColor = vec4(tint * much * (0.12 + pow(edge, 3.0)) * (0.35 + 0.65 * smoothstep(16.0, 0.0, vP.y)), 1.0); }" }), 0, 0, 0, false);      // the glass of the dome: seen where one looks along it

    yield [0.52, "station"];
    // In the middle: the station's heart. What the pod sucks in feeds it: the cleaner the deck, the brighter and warmer it glows. Every deck builds something of its own around it.
    const heartLook = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, charge: { value: 0 }, beat: { value: 0 }, wild: { value: 0 }, cool: { value: new THREE.Color(0x4fd8ff) } },
      vertexShader: "varying vec3 vN; varying vec3 vP; varying vec3 vO; void main() { vN = normalize(mat3(modelMatrix) * normal); vO = position; vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
      fragmentShader: `uniform vec3 cool; uniform float time; uniform float charge; uniform float beat; uniform float wild; varying vec3 vN; varying vec3 vP; varying vec3 vO;
        float roll(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float soft(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(roll(i), roll(i + vec3(1,0,0)), f.x), mix(roll(i + vec3(0,1,0)), roll(i + vec3(1,1,0)), f.x), f.y), mix(mix(roll(i + vec3(0,0,1)), roll(i + vec3(1,0,1)), f.x), mix(roll(i + vec3(0,1,1)), roll(i + vec3(1,1,1)), f.x), f.y), f.z); }
        void main() {
          float edge = clamp(1.0 - dot(normalize(vN), normalize(cameraPosition - vP)), 0.0, 1.0);
          vec3 p = vO * 2.3; float t = time;      // (already added up at the pace it has)
          float flow = soft(p + vec3(t, -t * 0.7, t * 0.4) + 1.7 * soft(p * 1.4 - vec3(t * 0.6))) * 0.65 + soft(p * 3.1 - vec3(0.0, t * 1.6, 0.0)) * 0.35;
          vec3 cold = mix(cool * vec3(0.25, 0.22, 0.50), cool * 1.7, flow), dusk = mix(vec3(0.34, 0.06, 0.62), vec3(1.45, 0.52, 1.35), flow), hot = mix(vec3(0.72, 0.26, 0.03), vec3(1.75, 1.12, 0.42), flow), angry = mix(vec3(0.5, 0.02, 0.16), vec3(1.8, 0.45, 0.5), flow);
          vec3 light = mix(charge < 0.5 ? mix(cold, dusk, smoothstep(0.0, 1.0, charge * 2.0)) : mix(dusk, hot, smoothstep(0.0, 1.0, charge * 2.0 - 1.0)), angry, wild * 0.8);      // from blue through violet and pink to gold: straight from blue to gold would go through grey, and the heart would look dead
          gl_FragColor = vec4(light * (0.92 + 0.45 * charge + 0.9 * beat + 0.4 * wild) + (light + 0.04) * pow(edge, 2.5) * 0.7, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const HEART = 2.45, core = put(scene, new THREE.SphereGeometry(0.98, 40, 28), heartLook, 0, HEART, 0, false);
    // Dust that hangs in the air under the dome and drifts in the light.
    const motes = new THREE.BufferGeometry(), specks = new Float32Array(260 * 3);
    for (let n = 0; n < 260; n++) { const turn = Math.random() * TAU, out = Math.sqrt(Math.random()) * (R - 1); specks[n * 3] = Math.cos(turn) * out; specks[n * 3 + 1] = 0.4 + Math.random() * 7; specks[n * 3 + 2] = Math.sin(turn) * out; }
    motes.setAttribute("position", new THREE.BufferAttribute(specks, 3));
    const haze = new THREE.Points(motes, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 0.05, map: P3.speck(THREE), transparent: true, opacity: 0.5, depthWrite: false }));
    scene.add(haze);

    const place = new THREE.Group(), corners = [];                // place: everything of the deck that is played right now; corners: where the one warm lamp may shine: [x, z, colour]
    scene.add(place);

    // The airlock: a round door of six blades in its frame at the rim, and a lamp over it that turns red when it opens.
    const lock = { x: 0, z: -(R - 0.5) }, blades = [];
    put(still, new THREE.TorusGeometry(1.62, 0.26, 14, 56), look.shell, lock.x, 1.72, lock.z - 0.1); put(still, new THREE.TorusGeometry(1.36, 0.05, 8, 56), look.warm, lock.x, 1.72, lock.z + 0.08, false);
    put(still, block(4.3, 0.5, 0.75, 0.16), look.metal, lock.x, 0.25, lock.z - 0.12); [-1.86, 1.86].forEach(function (x) { put(still, block(0.5, 2.7, 0.62, 0.16), look.accent, lock.x + x, 1.4, lock.z - 0.14); });
    put(scene, new THREE.CircleGeometry(1.5, 40), new THREE.MeshBasicMaterial({ color: 0x02030a }), lock.x, 1.72, lock.z - 0.28, false);
    const blade = (function () { const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(1.52, -0.05); shape.absarc(0, 0, 1.52, 0, TAU / 6 + 0.06, false); shape.closePath(); return new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, curveSegments: 12 }); })();
    const BLADE = solid(0xc4cdea, 0.26, 0.12), hub = put(scene, turned([[0, -0.08], [0.3, -0.08], [0.34, 0], [0.22, 0.07], [0, 0.07]], 28), look.metal, lock.x, 1.72, lock.z - 0.08, false); hub.rotation.x = Math.PI / 2;
    for (let n = 0; n < 6; n++) { const hinge = new THREE.Group(); hinge.position.set(lock.x, 1.72, lock.z - 0.2 + n * 0.004); hinge.rotation.z = n / 6 * TAU; const leaf = put(hinge, blade, n % 2 ? BLADE : look.shell, 0, 0, 0, false); scene.add(hinge); blades.push(leaf); }
    let lockOpen = 0;
    const lamp = put(scene, new THREE.CapsuleGeometry(0.09, 1.7, 6, 14), solid(0x220505, 0.4, 0, 0x37ff8b, 1.5), lock.x, 3.72, lock.z - 0.1, false);
    lamp.rotation.z = Math.PI / 2;
    P3.weld(THREE, still); P3.weld(THREE, outside);

    yield [0.62, "dust"];
    // ── The dust ──────────────────────────────────────────────────────────
    const side = Math.ceil(R * 2), floor = P3.Floor(THREE, { width: side, depth: side, cell: 0.125, most: 12, relief: [0.012, 0.09], bump: 1.8, thick: 6, sticky: 2.5, looks: [      // dust heaps up to twelve layers, a metre high; slime gathers six layers thick and is two and a half times the work
      { map: texture(paint(512, 512, grain), side / 2.4), color: 0xb9addb, roughness: 1, metalness: 0, envMapIntensity: 0.35 },
      { color: 0x86d01f, roughness: 0.07, metalness: 0, emissive: 0x2c5200, emissiveIntensity: 0.75, envMapIntensity: 1.6 }] });
    floor.meshes.forEach(function (mesh) { scene.add(mesh); });
    const START = { x: R * 0.15, z: R * 0.26, heading: Math.atan2(-0.15, -0.26) }, firm = { radius: 1e9, rounds: world.rounds, boxes: world.boxes };      // START: every deck keeps this place free, looking at the heart in the middle; firm: what stands, without the rim
    let nav = null, reach = null, auto = null;                    // the way around what stands on the deck, where the brushes can get to, and who drives when nobody does
    // The deck in sixteen parts, like slices of a cake: when one is clean, its lamp on the rim comes on and a note sounds.
    const part = new Uint8Array(floor.cols * floor.rows), parts = [];
    for (let index = 0; index < part.length; index++) part[index] = Math.floor(((Math.atan2(floor.z(index), floor.x(index)) - 0.196 + TAU * 2) % TAU) / TAU * 16) % 16;
    for (let n = 0; n < 16; n++) parts.push({ full: 0, dirt: 0, clean: false });
    function survey(first) {
      parts.forEach(function (slice) { slice.dirt = 0; });
      for (let index = 0; index < part.length; index++) if (floor.open[index]) parts[part[index]].dirt += floor.dust[index] + floor.slime[index];
      if (first) parts.forEach(function (slice) { slice.full = Math.max(1, slice.dirt); });
    }
    function post(n) { lamps[n].material.emissive.set(parts[n].clean ? 0x9dffcf : 0x3b4a7a); lamps[n].material.emissiveIntensity = parts[n].clean ? 2.4 : 1.0; }
    let full = 1, unit = 1;                                       // the dust of a deck that is all dusty, and what one square of it counts as
    function dusty(snapshot) {
      floor.fill(function (x, z) { return 0.86 + 0.14 * Math.sin(x * 1.7 + Math.cos(z * 1.3) * 2) * Math.cos(z * 2.1); });
      const roll = dice(state.seed || 1);                         // drifts, as the wind leaves them: low ones against what stands, a few out in the open. They are something to dig into from the first minute.
      for (let n = 0, tries = 0; n < 15 && tries < 200; tries++) {
        const turn = roll() * TAU, out = (0.2 + 0.72 * Math.sqrt(roll())) * R, x = Math.cos(turn) * out, z = Math.sin(turn) * out, gap = P3.gap(firm, x, z);
        if (Math.hypot(x - START.x, z - START.z) < 4 || gap < 0.2 || (n < 9 && gap > 1.4)) continue;
        floor.add(x, z, 0.9 + roll() * 0.9, 1.1 + roll() * 1.7, 0, true); n += 1;
      }
      for (let n = 0; n < 40; n++) floor.settle(0.9, 0.22);
      full = floor.sum; unit = TOTAL / full;
      survey(true);
      if (snapshot) floor.unpack(snapshot);
      survey(false);
      parts.forEach(function (slice, n) { slice.clean = slice.dirt < slice.full * 0.012; slice.light = slice.clean ? 1 : 0; post(n); deckNow.slice(n, slice.clean); });
      cleaned = parts.filter(function (slice) { return slice.clean; }).length;
      nav.survey();
    }

    // ── What is reflected in the clean deck ───────────────────────────────
    // The clean deck really mirrors what stands on it and the stars above; the picture in it glows, slice by slice as the deck gets clean,
    // and rings of light (ripples) run through its lines when something good happens.
    const ripples = [0, 1, 2, 3].map(function () { return new THREE.Vector4(0, 0, 0, 0); }), inks = { slices: { value: new Float32Array(16) }, ripples: { value: ripples }, mood: { value: new THREE.Color(1, 1, 1) }, breath: { value: 1 } };
    let rippled = 0;
    if (extras) {
      kit.mirror = P3.Mirror(THREE, extras, deck, 1024);
      kit.glow(0.62, 0.9);
    }
    P3.polish(THREE, deckLook, { name: "shine", mirror: kit.mirror, floor: floor, uniforms: inks, head: "uniform float slices[16]; uniform vec4 ripples[4]; uniform vec3 mood; uniform float breath;", glow: `
        float around = mod(atan(spot.y, spot.x) - 0.196 + 12.56637, 6.2831853) / 6.2831853 * 16.0;
        int slice = int(floor(around)) % 16;
        float glows = 0.34 + 1.15 * slices[slice], rings = 0.0, out_ = length(spot);
        for (int n = 0; n < 4; n++) { float away = length(spot - ripples[n].xy) - ripples[n].z; rings += ripples[n].w * exp(-away * away * 1.6) * step(-6.0, away); }
        vec3 lines = totalEmissiveRadiance;
        totalEmissiveRadiance = lines * mood * (glows * breath + 1.1 * fresh + 2.4 * rings) + vec3(0.20, 0.42, 0.62) * (0.30 * fresh + 0.16 * rings);` });
    function ripple(x, z, strength) { const ring = ripples[rippled++ % 4]; ring.set(x, z, 0, strength); }
    function mirror() {
      const target = new THREE.WebGLCubeRenderTarget(256), eye = new THREE.CubeCamera(0.5, 2500, target), maker = new THREE.PMREMGenerator(kit.renderer);
      eye.position.set(0, 1.3, 0);
      const hidden = [deck, pod].concat(floor.meshes);
      hidden.forEach(function (mesh) { mesh.visible = false; });
      eye.update(kit.renderer, scene);
      hidden.forEach(function (mesh) { mesh.visible = true; });
      const map = maker.fromCubemap(target.texture).texture;
      if (scene.environment) scene.environment.dispose();
      scene.environment = map; scene.environmentIntensity = 0.6;
      deckLook.envMap = map;
      maker.dispose(); target.dispose();
    }

    yield [0.70, "pod"];
    // ── The pod ───────────────────────────────────────────────────────────
    const rider = P3.Rider({ radius: 0.95, speed: 5.4, turn: 2.5, grip: 6, shape: SHAPE }), pod = new THREE.Group(), body = new THREE.Group();
    pod.add(body); scene.add(pod);
    // The pod is our own design, not a model of a kit: the owner tried a kit's craft as its body and wanted ours back ("our original was much better", 15 Dec 2026).
    const paintwork = new THREE.MeshPhysicalMaterial({ map: texture(paint(1024, 512, plates)), roughness: 0.32, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.06 });
    const hull = put(body, new THREE.CapsuleGeometry(0.56, 1.0, 14, 40), paintwork, 0, 0.5, -0.05);
    hull.rotation.x = Math.PI / 2; hull.scale.set(1.3, 1, 0.62);
    put(body, block(1.5, 0.1, 0.5, 0.05), ORANGE, 0, 0.46, -0.55);
    put(body, new THREE.SphereGeometry(0.44, 24, 14, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7fe3ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.5 }), 0, 0.66, 0.12, false);
    put(body, new THREE.SphereGeometry(0.2, 16, 12), solid(0xffb020, 0.4), 0, 0.78, 0.1, false);
    // The front is a sweeper head: a cowl with the intake in its middle, two round brushes whose bristles reach the floor, each under
    // a guard, a strip of light along the lip and a lamp on each shoulder. What glows on it (brushLook) turns red when the brushes jam.
    const brushLook = solid(0x0b3a4a, 0.5, 0.1, 0x38e8ff, 1.15), shell = solid(0xf4f7ff, 0.22, 0.15), navy = solid(0x2a3360, 0.4, 0.6);
    brushLook.side = THREE.DoubleSide;
    const cowl = put(body, new THREE.CapsuleGeometry(0.15, 1.72, 6, 18), navy, 0, 0.29, 0.98);      // it ends under the lamps
    cowl.rotation.z = Math.PI / 2; cowl.scale.set(0.8, 1, 1.55);
    const lid = put(body, new THREE.CapsuleGeometry(0.13, 1.25, 6, 18), shell, 0, 0.38, 0.93);      // a white lid on it, like the hull
    lid.rotation.z = Math.PI / 2; lid.scale.set(0.55, 1, 1.3);
    [-0.45, 0.45].forEach(function (x) { put(body, new THREE.BoxGeometry(0.16, 0.09, 0.44), shell, x, 0.42, 0.72).rotation.x = 0.22; });      // two arms hold the head to the hull
    put(body, new THREE.BoxGeometry(0.6, 0.085, 0.05), solid(0x05070f, 0.6, 0.2), 0, 0.275, 1.2, false);      // the intake: a dark mouth
    put(body, new THREE.BoxGeometry(0.7, 0.022, 0.07), brushLook, 0, 0.33, 1.185, false);      // under a lit lip
    const brushes = [-0.62, 0.62].map(function (x) {
      const brush = put(body, new THREE.CylinderGeometry(0.5, 0.5, 0.035, 28), navy, x, 0.02, 1.02, false);      // the plate that turns
      put(brush, new THREE.CylinderGeometry(0.56, 0.5, 0.13, 28, 1, true), brushLook, 0, -0.065, 0, false);      // its skirt
      put(brush, new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10), METAL, 0, 0.1, 0, false);      // the shaft up into the cowl
      put(brush, new THREE.CylinderGeometry(0.14, 0.17, 0.07, 14), METAL, 0, 0.04, 0, false);
      for (let n = 0; n < 3; n++) { const arm = put(brush, new THREE.BoxGeometry(0.07, 0.025, 0.4), WHITE, Math.cos(n * 2.094) * 0.28, 0.025, Math.sin(n * 2.094) * 0.28, false); arm.rotation.y = -n * 2.094 + Math.PI / 2; }      // three arms show that it turns
      for (let n = 0; n < 14; n++) {                              // and fourteen tufts of bristles lean out and down to the floor
        const turn = n * 0.449, tuft = put(brush, new THREE.BoxGeometry(0.045, 0.14, 0.045), WHITE, Math.cos(turn) * 0.54, -0.1, Math.sin(turn) * 0.54, false);
        tuft.rotation.set(Math.sin(turn) * 0.35, 0, -Math.cos(turn) * 0.35);
      }
      P3.weld(THREE, brush, true);
      const guard = put(body, new THREE.TorusGeometry(0.6, 0.028, 6, 26, Math.PI), shell, x, 0.13, 1.02, false);      // a guard round its front half
      guard.rotation.x = Math.PI / 2;
      return brush;
    });
    const exhaust = solid(0x06243a, 0.3, 0, 0x4fd8ff, 1.0);      // glows with the push of the jets
    [-0.62, 0.62].forEach(function (x) { put(body, new THREE.CylinderGeometry(0.2, 0.26, 0.5, 24), METAL, x, 0.42, -0.86).rotation.x = Math.PI / 2; put(body, new THREE.CircleGeometry(0.15, 20), exhaust, x, 0.42, -1.115, false).rotation.y = Math.PI; put(body, new THREE.TorusGeometry(0.19, 0.035, 8, 24), shell, x, 0.42, -1.11, false); });
    const headLook = solid(0x333333, 0.2, 0, 0xfff4d6, 2.2);
    [-0.93, 0.93].forEach(function (x) {                          // a lamp on each shoulder of the head: a housing, a lens, a bright ring, and the glare of its light
      put(body, new THREE.CylinderGeometry(0.105, 0.085, 0.15, 16), METAL, x, 0.46, 1.0).rotation.x = Math.PI / 2;
      put(body, new THREE.CircleGeometry(0.088, 18), headLook, x, 0.46, 1.077, false);
      put(body, new THREE.TorusGeometry(0.094, 0.014, 6, 22), solid(0xdfe6f5, 0.2, 0.9), x, 0.46, 1.077, false);
      const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: P3.speck(THREE), color: 0xfff1cf, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
      glare.position.set(x, 0.46, 1.1); glare.scale.setScalar(0.42); body.add(glare);
    });
    const liftLook = solid(0x06243a, 0.3, 0, 0x4fd8ff, 1.6);
    [[-0.6, 0.55], [0.6, 0.55], [-0.6, -0.6], [0.6, -0.6]].forEach(function (at) { put(body, new THREE.CylinderGeometry(0.2, 0.16, 0.07, 16), METAL, at[0], 0.2, at[1], false); put(body, new THREE.CircleGeometry(0.15, 16), liftLook, at[0], 0.162, at[1], false).rotation.x = Math.PI / 2; });
    const bar = put(body, new THREE.BoxGeometry(1.55, 0.03, 0.03), brushLook, 0, 0.365, 1.172, false);      // the strip of light along the lip
    [-0.36, 0.36].forEach(function (x) { put(body, new THREE.BoxGeometry(0.02, 0.02, 1.5), DARK, x, 0.83 - Math.abs(x) * 0.42, -0.05, false); });
    put(body, new THREE.TorusGeometry(0.45, 0.025, 6, 32), METAL, 0, 0.67, 0.12, false).rotation.x = Math.PI / 2;
    const jets = [-0.62, 0.62].map(function (x) { const jet = put(body, new THREE.ConeGeometry(0.16, 0.9, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x6fdcff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), x, 0.42, -1.55, false); jet.rotation.x = -Math.PI / 2; return jet; });
    put(body, new THREE.CylinderGeometry(0.012, 0.02, 0.7, 6), METAL, -0.34, 1.05, -0.5, false);
    const tip = put(body, new THREE.SphereGeometry(0.05, 8, 6), solid(0x220505, 0.4, 0, 0xff4040, 3), -0.34, 1.42, -0.5, false);
    [-1, 1].forEach(function (way) { const fin = put(body, block(0.07, 0.36, 0.64, 0.05), ORANGE, way * 0.78, 0.62, -0.62); fin.rotation.z = -way * 0.5; });
    // The dust tank on its back: a glass drum in which one sees what the pod has taken up. When it is full, the load goes to the heart of the station.
    const drum = new THREE.Group(); drum.position.set(0, 0.86, -0.56); body.add(drum);
    put(drum, new THREE.CapsuleGeometry(0.2, 0.62, 8, 24), new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false }), 0, 0, 0, false).rotation.z = Math.PI / 2;
    [-0.33, 0.33].forEach(function (x) { put(drum, new THREE.TorusGeometry(0.205, 0.032, 8, 28), METAL, x, 0, 0, false).rotation.y = Math.PI / 2; put(drum, new THREE.CapsuleGeometry(0.05, 0.12, 4, 10), METAL, x, -0.2, 0.02, false); });
    const loadLook = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, level: { value: 0 }, heat: { value: 0 } }, transparent: true, depthWrite: false,
      vertexShader: "varying vec3 vO; void main() { vO = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform float time; uniform float level; uniform float heat; varying vec3 vO; float roll(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } void main() { float turn = atan(vO.x, vO.z), along = vO.y; float top = (level - 0.5) * 0.40 + 0.016 * sin(along * 22.0 + time * 7.0); vec2 cell = vec2(turn * 5.0 + time * 1.6 + along * 3.0, along * 26.0); float grain = roll(floor(cell * 2.0)); float swirl = 0.5 + 0.5 * sin(turn * 3.0 + along * 14.0 - time * 5.0); vec3 light = mix(vec3(0.62, 0.52, 0.98), vec3(1.25, 0.82, 0.36), heat); float in_ = smoothstep(top + 0.02, top - 0.01, vO.x); gl_FragColor = vec4(light * (0.45 + 0.6 * swirl + 1.1 * step(0.93, grain)), in_ * 0.92); if (gl_FragColor.a < 0.02) discard; }" });
    const stuff = put(drum, new THREE.CapsuleGeometry(0.17, 0.6, 8, 24), loadLook, 0, 0, 0, false); stuff.rotation.z = Math.PI / 2; stuff.renderOrder = 1;
    const cone = put(body, new THREE.CylinderGeometry(0.5, 2.6, 6.2, 32, 1, true).translate(0, -3.1, 0), new THREE.ShaderMaterial({ uniforms: { much: { value: 0.05 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: "varying float vFar; varying vec3 vN; varying vec3 vP; void main() { vFar = -position.y / 6.2; vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * p; }",
      fragmentShader: "uniform float much; varying float vFar; varying vec3 vN; varying vec3 vP; void main() { float soft = pow(clamp(abs(dot(normalize(vN), normalize(vP))), 0.0, 1.0), 1.6); gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * much * soft * pow(clamp(1.0 - vFar, 0.0, 1.0), 1.5), 1.0); }" }), 0, 0.62, 1.05, false);      // the light of its lamps in the dusty air
    cone.rotation.x = -Math.PI / 2 + 0.12; cone.renderOrder = 8;
    const beam = new THREE.SpotLight(0xfff3dc, 30, 15, 0.58, 0.8, 1.35), under = new THREE.PointLight(0x38e8ff, 5, 5, 1.6);
    beam.position.set(0, 1.1, 0.6); beam.target.position.set(0, 0, 6); under.position.set(0, 0.25, 0);
    beam.castShadow = kit.fine;                                   // the headlight throws shadows: a heap, a ball or a pin in its light has a dark side and a long shadow behind it
    beam.shadow.mapSize.set(1024, 1024); beam.shadow.camera.near = 0.5; beam.shadow.camera.far = 15; beam.shadow.bias = -0.003; beam.shadow.radius = 3; beam.shadow.autoUpdate = false;
    pod.add(beam, beam.target, under);

    yield [0.76, "pod"];
    // ── Helpers, trouble makers and what else moves ───────────────────────
    const sparks = P3.Sparks(THREE, scene, 900), drones = [], crews = [], waves = [], blobs = [], badges = [], clouds = [], meteors = [], credits = {};
    const droneBody = new THREE.CylinderGeometry(0.34, 0.42, 0.16, 20), droneEye = new THREE.SphereGeometry(0.17, 14, 10, 0, TAU, 0, Math.PI / 2), droneRing = new THREE.TorusGeometry(0.36, 0.05, 6, 20);
    const credit = function (who, cleaned, dirtied) {
      if (!who) return;
      const row = credits[who.username] || (credits[who.username] = [0, 0]);
      row[0] += cleaned * unit; row[1] += dirtied * unit;
    };
    function drone(who, seconds, lane) {                          // a helper with its sender's name; a crew member has a lane to fly instead of a mind of its own
      const group = new THREE.Group(), colour = new THREE.Color().setHSL(hue(who ? who.username : "tiknova") / 360, 0.85, 0.6), from = Math.random() * TAU;
      put(group, droneBody, WHITE, 0, 0, 0);
      put(group, droneEye, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: colour, emissiveIntensity: 2.6, roughness: 0.3 }), 0, 0.08, 0, false);
      const ring = put(group, droneRing, brushLook, 0, -0.1, 0, false);
      ring.rotation.x = Math.PI / 2;
      if (who && who.nickname) { const tag = P3.tag(THREE, who, "#" + colour.getHexString(), lane ? 0.72 : 1.05); tag.position.y = lane ? 0.8 : 1.0; group.add(tag); group.userData.tag = tag; }
      const item = { group: group, ring: ring, who: who, until: performance.now() + seconds * 1000, x: Math.cos(from) * (R - 1), z: Math.sin(from) * (R - 1), aim: null, lane: lane || null, colour: [colour.r, colour.g, colour.b] };
      if (lane) { item.x = lane.x0; item.z = lane.z0; }
      group.position.set(item.x, 0.45, item.z);
      scene.add(group);
      (lane ? crews : drones).push(item);
      return item;
    }
    function blob(who) {                                          // slime that crawls about and leaves its trail; the pod can run it over
      const group = new THREE.Group(), from = Math.random() * TAU, look = new THREE.MeshStandardMaterial({ color: 0x9be22d, roughness: 0.1, transparent: true, opacity: 0.9, emissive: 0x244a00, emissiveIntensity: 0.8 });
      put(group, new THREE.SphereGeometry(0.7, 20, 14), look, 0, 0.42, 0).scale.set(1, 0.62, 1);
      [-0.22, 0.22].forEach(function (x) { put(group, new THREE.SphereGeometry(0.13, 10, 8), WHITE, x, 0.62, 0.5, false); put(group, new THREE.SphereGeometry(0.06, 8, 6), solid(0x0a0a0a, 0.3), x, 0.63, 0.61, false); });
      if (who && who.nickname) { const tag = P3.tag(THREE, who, "#9be22d", 0.85); tag.position.y = 1.75; group.add(tag); group.userData.tag = tag; }
      const item = { group: group, who: who, until: performance.now() + 16000, x: Math.cos(from) * R * 0.6, z: Math.sin(from) * R * 0.6, turn: from + Math.PI, next: 0 };
      group.position.set(item.x, 0, item.z);
      scene.add(group);
      blobs.push(item);
    }
    const signs = [], rubble = [];                                // signs: who sent the meteors that have just struck; rubble: the pieces of them that still lie about
    function sign(who, x, z) {                                    // one for each viewer: it goes on to where their next one strikes
      if (!who || !who.nickname) return;
      let item = signs.find(function (one) { return one.who.username === who.username; });
      if (!item) {
        if (signs.length >= 5) free(signs.shift().group);
        item = { who: who, group: new THREE.Group() };
        const tag = P3.tag(THREE, who, "#ff9a5a", 0.95);
        item.group.add(tag); item.group.userData.tag = item.tag = tag;
        scene.add(item.group); signs.push(item);
      }
      item.born = performance.now(); item.x = x; item.z = z;
    }
    function crumble(x, z) {                                      // a meteor bursts into pieces with weight of their own: they fly, roll, can be pushed about, and crumble after a while
      for (let n = 0; n < 5; n++) {
        const size = 0.13 + Math.random() * 0.13, turn = (n + Math.random()) / 5 * TAU, out = 1.6 + Math.random() * 3.2, piece = put(scene, emberShape, emberLook, x + Math.cos(turn) * 0.5, 0.5 + size, z + Math.sin(turn) * 0.5);
        piece.scale.setScalar(size / 0.3);
        const item = loosen(piece, { ball: size, mass: 0.6, damp: 0.34, sound: "bump-", quiet: true });
        if (!item) return;
        item.high = 1 + Math.random() * 1.6;                      // where it hangs if there is no gravity just now
        item.body.velocity.set(Math.cos(turn) * out, 2.4 + Math.random() * 2.6, Math.sin(turn) * out); item.body.angularVelocity.set(Math.random() * 9, 0, Math.random() * 9);
        rubble.push({ item: item, size: size / 0.3, until: performance.now() + 7000 + Math.random() * 3000 });
      }
      while (rubble.length > 30) sweepUp(rubble[0]);
    }
    function sweepUp(piece) {
      const at = loose.indexOf(piece.item);
      if (at >= 0) loose.splice(at, 1);
      space.removeBody(piece.item.body); scene.remove(piece.item.mesh); rubble.splice(rubble.indexOf(piece), 1);
    }
    function badge(who) {                                         // a viewer's name badge, lost under the dust
      for (let attempt = 0; attempt < 40; attempt++) {
        const turn = Math.random() * TAU, far = (0.25 + Math.random() * 0.6) * R, x = Math.cos(turn) * far, z = Math.sin(turn) * far;
        if (floor.at(x, z) < 0.5 || Math.hypot(x - rider.x, z - rider.z) < 5) continue;
        const group = new THREE.Group(), colour = new THREE.Color().setHSL(hue(who.username) / 360, 0.9, 0.6);
        put(group, new THREE.CylinderGeometry(0.3, 0.3, 0.02, 6), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: colour, emissiveIntensity: 1.2, roughness: 0.3 }), 0, 0.004, 0, false);
        const name = P3.label(THREE, who.nickname, "#a5f3fc");
        name.position.y = 0.9; group.add(name);
        group.position.set(x, 0, z);
        scene.add(group);
        badges.push({ group: group, name: name, who: who, x: x, z: z, found: 0 });
        return;
      }
    }
    // Loose things, for the joy of it: balls that roll, crates, pins and dominoes that fall over. They are real bodies with
    // weight (cannon-es): the pod pushes them, they knock each other, they come to rest. They are put back where they
    // stood when a round starts.
    const C = o.cannon, loose = [], stirred = [];
    let space = null, hull3 = null, knocked = 0, headed = 0, falling = 0, gale = null, storm = 0;
    // Dust in the air. A grain that carries dust (load) lays it down where it lands; one that brings new dirt (spot) puts it on the
    // floor there, in its sender's name. So nothing that is thrown is lost, and what falls from above lies where it really fell.
    const grains = P3.Grains(THREE, scene, 2600, function (grain) {
      if (grain.load) floor.drop(grain.x, grain.z, grain.load, grain.kind, grain.kind ? 0.22 : 0.3);
      if (grain.spot) { falling -= 1; credit(grain.who, 0, floor.add(grain.x, grain.z, grain.spot[0], grain.spot[1], grain.kind, true)); }      // on top of what lies there: gift after gift, the heaps grow
    });
    const mist = P3.Grains(THREE, scene, 500, null, 0.8);         // fine dust: big soft puffs that hang in the air for a moment and are gone
    function billow(x, y, z, vx, vy, vz, life, strength) { mist.one({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, colour: [DUST[0], DUST[1], DUST[2], strength || 0.22], fall: 0.06, drag: 2.4, bounces: 0, life: life }); }
    const intake = { x: 0, y: 0.3, z: 0 };                        // where the pod sucks in what its brushes loosen
    function puff(x, z, radius, count, power) {                   // something stirs up the dust that lies at a place: it flies up and comes down again
      floor.clean(x, z, radius, count * 1.2);
      const dust = floor.took[0], slime = floor.took[1];
      if (slime > 0) floor.drop(x, z, slime, 1, radius);          // slime does not fly: it stays
      if (dust <= 0.3) { if (dust > 0) floor.drop(x, z, dust, 0, radius); return; }
      const many = Math.min(count, Math.ceil(dust / 0.5));
      for (let n = 0; n < many; n++) {
        const turn = Math.random() * TAU, far = Math.random() * radius, speed = power * (0.4 + Math.random() * 0.6);
        if (!grains.one({ x: x + Math.cos(turn) * far, y: 0.06, z: z + Math.sin(turn) * far, vx: Math.cos(turn) * speed, vy: power * (0.5 + Math.random() * 0.7), vz: Math.sin(turn) * speed, colour: DUST, fall: 0.8, drag: 1.4, load: dust / many })) floor.drop(x, z, dust / many, 0, radius);
        if (n % 2 === 0) billow(x + Math.cos(turn) * far, 0.2, z + Math.sin(turn) * far, Math.cos(turn) * speed * 0.6, 0.5 + Math.random() * 0.6, Math.sin(turn) * speed * 0.6, 0.8 + Math.random() * 0.5);
      }
    }
    function kick(x, z, inner, outer, power) {                    // a blast throws what lies loose away from a place
      loose.forEach(function (item) {
        const dx = item.body.position.x - x, dz = item.body.position.z - z, far = Math.hypot(dx, dz) || 0.01;
        if (far < inner || far >= outer) return;
        const go = power * item.light;
        item.body.wakeUp();
        item.body.velocity.x += dx / far * go; item.body.velocity.y += go * 0.3; item.body.velocity.z += dz / far * go;
        item.body.angularVelocity.x += (Math.random() - 0.5) * go; item.body.angularVelocity.z += (Math.random() - 0.5) * go;
      });
    }
    function podOver(x, z, room) {                                // is the pod over a place (with a little room around it)?
      const sin = Math.sin(rider.heading), cos = Math.cos(rider.heading);
      for (let k = 0; k < SHAPE.length; k++) { const part = SHAPE[k]; if (Math.hypot(rider.x + part.x * cos + part.z * sin - x, rider.z + part.z * cos - part.x * sin - z) < part.r + room) return true; }
      return false;
    }
    if (C) {
      space = new C.World({ gravity: new C.Vec3(0, -9.82, 0) });
      space.broadphase = new C.SAPBroadphase(space);              // looks only at pairs that are near each other: a hundred things on a deck are no more work than twenty
      space.allowSleep = true;
      Object.assign(space.defaultContactMaterial, { friction: 0.16, restitution: 0.36 });
      const deckStuff = new C.Material("deck"), stone = space.stone = new C.Material("stone");
      space.addContactMaterial(new C.ContactMaterial(deckStuff, stone, { friction: 0.75, restitution: 0.02 }));      // dominoes stand firm on their feet and are smooth against each other: that is what lets a row of them run
      space.addContactMaterial(new C.ContactMaterial(stone, stone, { friction: 0.02, restitution: 0.08 }));
      const still = function (shape, x, y, z, turn) { const body = new C.Body({ type: C.Body.STATIC, shape: shape, material: deckStuff }); body.position.set(x, y, z); if (turn) body.quaternion.setFromEuler(turn[0], turn[1], turn[2]); space.addBody(body); };
      still(new C.Plane(), 0, 0, 0, [-Math.PI / 2, 0, 0]);
      for (let n = 0; n < 32; n++) { const turn = n / 32 * TAU; still(new C.Box(new C.Vec3(R * 0.11, 3, 0.3)), Math.cos(turn) * (R - 0.15), 3, Math.sin(turn) * (R - 0.15), [0, -turn + Math.PI / 2, 0]); }      // a wall along the posts of the rim
      hull3 = new C.Body({ type: C.Body.KINEMATIC, allowSleep: false });      // the pod: it moves as the streamer drives, and pushes with the same shape it bumps with.
      // It must never fall asleep: a body that sleeps is not woken by being moved, and a pod that had stood still for a second went through everything loose.
      SHAPE.forEach(function (part) { [0.14, 0.85].forEach(function (high) { hull3.addShape(new C.Sphere(part.r), new C.Vec3(part.x, high, part.z)); }); });      // round and as wide as it is right down at the deck: what lies flat is pushed as well, and what is taller gets a lift
      space.addBody(hull3);
    }
    /** What stands on the deck stands firm for what rolls as well. */
    function harden() {
      const still = function (shape, x, y, z, turn) { const body = new C.Body({ type: C.Body.STATIC, shape: shape }); body.position.set(x, y, z); body.quaternion.setFromEuler(0, turn || 0, 0); space.addBody(body); walls.push(body); };
      world.rounds.forEach(function (thing) { still(new C.Cylinder(thing.r, thing.r, 2.4, 14), thing.x, 1.2, thing.z); });
      world.boxes.forEach(function (box) { still(new C.Box(new C.Vec3(box.hx, 1.2, box.hz)), box.x, 1.2, box.z, box.turn); });
    }
    /** A real body for something loose: { ball: r }, { drum: [r, height, r at its top] }, { rod: [r, length] } that lies along its z, or { box: [half x, y, z] },
        with its mass, its sound and how much it is damped (quiet: there are many of them, they need not all be heard; stone: it is a domino). */
    function loosen(mesh, spec) {
      if (!C) { mesh.removeFromParent(); return; }                // no physics: then nothing loose stands about, because it could be driven through
      const item = new C.Body({ mass: spec.mass, linearDamping: spec.damp, angularDamping: spec.damp, sleepSpeedLimit: 0.12, sleepTimeLimit: 0.8, material: spec.stone ? space.stone : undefined });
      const shape = spec.ball ? new C.Sphere(spec.ball) : spec.drum ? new C.Cylinder(spec.drum[2] || spec.drum[0], spec.drum[0], spec.drum[1], 12) : spec.rod ? new C.Cylinder(spec.rod[0], spec.rod[0], spec.rod[1], 10) : new C.Box(new C.Vec3(spec.box[0], spec.box[1], spec.box[2]));
      item.addShape(shape, new C.Vec3(0, 0, 0), spec.rod ? new C.Quaternion().setFromEuler(Math.PI / 2, 0, 0) : undefined);      // a rod lies with its round side on the deck
      item.position.copy(mesh.position); item.quaternion.copy(mesh.quaternion);
      const reach = spec.ball || (spec.drum ? spec.drum[0] : spec.rod ? Math.max(0.24, spec.rod[0]) : Math.min(spec.box[0], Math.max(0.2, spec.box[2]))), long = spec.rod ? spec.rod[1] / 2 - 0.2 : 0;      // reach: how big it is seen from above; long: how far its ends are from its middle, if it is longer than wide
      const entry = { body: item, mesh: mesh, home: mesh.position.clone(), turn: mesh.quaternion.clone(), reach: reach, long: long, light: 1 / (1 + spec.mass * 0.045), share: spec.mass / (spec.mass + 60), damping: spec.damp, puffed: 0, soft: [] };
      for (let n = 0; n < (long ? 3 : 1); n++) entry.soft.push({ x: 0, z: 0, r: reach, share: entry.share, vx: 0, vz: 0 });      // what the pod feels of it: its size and weight, where it is and how it moves
      item.addEventListener("collide", function (event) {         // what it sounds like depends on how hard it was hit; a hard knock stirs up the dust it stands in
        const hard = Math.abs(event.contact.getImpactVelocityAlongNormal()), now = performance.now();
        if (waiting) return;                                      // it is only being put down
        if (hard > 0.9) feel.clink(spec.sound, hard, item.position.x, item.position.z);
        if (hard > (spec.quiet ? 0.7 : 1.1) && now - knocked > (spec.quiet ? 60 : 110)) { knocked = now; SFX.sample(spec.sound + (1 + Math.floor(Math.random() * (spec.sound === "bump-" ? 2 : 3))), { gain: Math.min(1, 0.25 + hard / 8) * (spec.quiet ? 0.5 : 1), rate: 0.9 + Math.random() * 0.25, pan: Math.max(-1, Math.min(1, (item.position.x - rider.x) / 12)) }); }
        if (hard > 2.2 && item.position.y < reach + 0.6 && now - entry.puffed > 350) { entry.puffed = now; stirred.push([item.position.x, item.position.z, reach + 0.3, Math.min(10, Math.round(hard * 2)), Math.min(3.2, hard * 0.6)]); }
      });
      space.addBody(item);
      loose.push(entry);
      return entry;
    }
    // ── The deck of this shift ────────────────────────────────────────────
    const walls = [], decks = window.SHINE_DECKS({ THREE: THREE, R: R, HEART: HEART, put: put, block: block, turned: turned, solid: solid, texture: texture, paint: paint, dice: dice, look: look, place: place, planet: far, firmly: firmly,
      wall: function (x, z, hx, hz, turn) { world.boxes.push(P3.box(x, z, hx, hz, turn)); }, corner: function (x, z, colour) { corners.push([x, z, colour]); }, loose: loosen });
    const scene_ = { rider: rider, waves: waves, wind: grains.wind, loose: loose, podOver: podOver, camera: camera, wild: 0, share: 0, beat: 0, floating: false, felt: function (what, much, x, z) { feel.ring(what, much, x, z); } };      // what a deck is told once a frame
    let deckNow = null;
    function arrange(key) {                                       // another deck: what stood here goes, the new one is built, and everything that knows its way around learns it anew
      loose.forEach(function (item) { space.removeBody(item.body); }); loose.length = 0;
      walls.forEach(function (body) { space.removeBody(body); }); walls.length = 0;
      const kept = Object.keys(look).map(function (name) { return look[name]; });
      place.traverse(function (part) {
        if (part.geometry) part.geometry.dispose();
        if (part.isInstancedMesh) part.dispose();
        if (part.material && !kept.includes(part.material)) { if (part.material.map) part.material.map.dispose(); part.material.dispose(); }
      });
      place.clear(); world.rounds.length = world.boxes.length = world.soft.length = corners.length = 0;
      const now = look.colours = decks.looks[key];
      look.shell.color.set(now.shell); look.shellBoth.color.set(now.shell); look.metal.color.set(now.metal); look.dark.color.set(now.metal).multiplyScalar(0.5); look.accent.color.set(now.accent); look.second.color.set(now.second);
      look.line.emissive.set(now.line); look.line.color.set(now.line).multiplyScalar(0.12); look.warm.emissive.set(now.warm); look.warm.color.set(now.warm).multiplyScalar(0.12);
      hemi.color.set(now.hemi[0]); hemi.groundColor.set(now.hemi[1]); lit[0][1] = now.hemi[2]; sun.color.set(now.sun[0]); lit[1][1] = now.sun[1];
      dome.material.uniforms.tint.value.set(now.dome); haze.material.color.set(now.motes); heartLook.uniforms.cool.value.set(now.heart);
      floor.meshes[0].material.color.set(now.dust); now.grain.forEach(function (part, n) { DUST[n] = part; });
      const plain = new THREE.Color(now.dust).lerp(new THREE.Color(0xffffff), 0.25).getHex(); HEAT[0] = [plain >> 16, plain >> 8 & 255, plain & 255];
      world.boxes.push(P3.box(lock.x, lock.z - 0.15, 2.15, 0.45, 0));      // the airlock is at the same place on every deck
      deckNow = decks.build(key); feel.place(key);
      if (C) harden();
      nav = P3.Nav(floor, world, 1.3, side, side); reach = P3.Reach(world, SHAPE, { z: 1.02, r: 1.22 }, side, side, START);
      floor.shape(function (x, z) { const gap = P3.gap(world, x, z); return gap > 0.02 && reach(x, z) ? Math.min(1, 0.55 + gap / 0.3) : 0; });      // dirt lies only where the brushes can get to (a round can always be finished), and thins out right beside what stands
      auto = P3.Auto(floor, world, nav, { shape: SHAPE, width: side, depth: side, speed: 5.4, turn: 2.5, brush: { z: 1.02, r: 1.22 } });
      if (window.SHINE.live) window.SHINE.live.reach = reach;
    }
    const AHEAD = C ? new C.Vec3(0, 0, 1) : null, spare = C ? new C.Vec3() : null;
    function settle() {                                           // everything loose back to where it stood
      loose.forEach(function (item) { item.body.position.copy(item.home); item.body.quaternion.copy(item.turn); item.body.aabbNeedsUpdate = true; item.body.sleep(); });      // asleep: a pile stands as it was put down until something touches it
    }
    function tumble(dt) {
      if (!space) return;
      hull3.position.set(rider.x, 0, rider.z); hull3.quaternion.setFromEuler(0, rider.heading, 0);
      hull3.velocity.set(rider.vx, 0, rider.vz); hull3.angularVelocity.set(0, dt > 0 ? wrap(rider.heading - headed) / dt : 0, 0);
      headed = rider.heading;
      const pace = Math.hypot(rider.vx, rider.vz);
      loose.forEach(function (item) {                             // the pod is heavy and all of this is light: what it hits flies off faster than it comes, and its spinning brushes flick away even what it only creeps up to
        item.soft.forEach(function (round) {
          if (round.stamp !== rider.ticks || round.stuck > 0.5) return;
          const body = item.body, away = -(body.velocity.x * round.nx + body.velocity.z * round.nz), into = Math.max(0, -(rider.vx * round.nx + rider.vz * round.nz)), go = (1.3 + into * 1.35) * item.light;
          body.wakeUp();
          if (away >= go) return;
          body.velocity.x -= round.nx * (go - away); body.velocity.z -= round.nz * (go - away);
          if (body.velocity.y < 0.4 && pace > 1.5) body.velocity.y += Math.min(1.5, into * 0.28) * item.light;
        });
      });
      if (lifted) loose.forEach(function (item) {                 // each thing hangs at a height of its own, turns slowly, and bobs
        const at = item.body.position, v = item.body.velocity;
        v.y += ((item.high + 0.25 * Math.sin(performance.now() / 900 + item.high * 9) - at.y) * 2.2 - v.y * 1.4) * dt;
        item.body.linearDamping = 0.12; item.body.wakeUp();
      });
      space.fixedStep(1 / 60, 4);
      world.soft.length = 0;                                      // what the pod can run into, where it is now
      loose.forEach(function (item) {
        const at = item.body.position, speed = Math.hypot(item.body.velocity.x, item.body.velocity.z);
        if (at.y < -2 || Math.hypot(at.x, at.z) > R + 3) { item.body.position.copy(item.home); item.body.velocity.setZero(); item.body.angularVelocity.setZero(); }      // out of the world: back home
        if (speed > 9.5) { item.body.velocity.x *= 9.5 / speed; item.body.velocity.z *= 9.5 / speed; } if (item.body.velocity.y > 4.5) item.body.velocity.y = 4.5;      // squeezed between the pod and a wall it must not shoot out like a bullet
        item.mesh.position.copy(at); item.mesh.quaternion.copy(item.body.quaternion);
        if (at.y > 1.7) return;
        const axis = item.long ? item.body.quaternion.vmult(AHEAD, spare) : null;      // a long thing is three round ones in a row
        item.soft.forEach(function (round, n) {
          const way = n ? n * 2 - 3 : 0;
          round.x = at.x + (axis ? axis.x * item.long * way : 0); round.z = at.z + (axis ? axis.z * item.long * way : 0); round.vx = item.body.velocity.x; round.vz = item.body.velocity.z;
          world.soft.push(round);
        });
        if (item.body.sleepState === 2 || speed < 0.35 || at.y > item.reach + 0.5) return;
        item.body.linearDamping = Math.min(0.97, item.damping * 0.7 + Math.min(4, floor.work(at.x, at.z)) * 0.22);      // dust brakes what rolls through it, a heap stops it; on the clean deck it runs on and on
        floor.plough(at.x, at.z, item.reach * 0.85, item.body.velocity.x / speed, item.body.velocity.z / speed, Math.min(0.5, speed * dt * 0.9));      // and it leaves its track in the dust
      });
      while (stirred.length) puff.apply(null, stirred.pop());
    }
    // Glints: a star of light that flashes where the deck has just come clean.
    const glintLook = texture(paint(64, 64, function (g) { const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32); fade.addColorStop(0, "#ffffff"); fade.addColorStop(0.2, "rgba(220,240,255,.7)"); fade.addColorStop(1, "rgba(200,230,255,0)"); g.fillStyle = fade; g.fillRect(0, 0, 64, 64); g.strokeStyle = "rgba(255,255,255,.95)"; g.lineWidth = 2; g.beginPath(); g.moveTo(32, 2); g.lineTo(32, 62); g.moveTo(2, 32); g.lineTo(62, 32); g.stroke(); }));
    const glints = [];
    for (let n = 0; n < 14; n++) { const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintLook, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 })); flash.visible = false; scene.add(flash); glints.push({ sprite: flash, born: 0 }); }
    let glinted = 0;
    function glint(x, z, now, big) {
      const flash = glints[glinted++ % glints.length];
      flash.sprite.position.set(x, 0.12, z); flash.sprite.visible = true; flash.born = now; flash.size = big ? 1.6 : 0.5 + Math.random() * 0.5;
    }
    function free(group) { scene.remove(group); if (group.userData.tag) group.userData.tag.away(); }
    function remove(list, item) { free(item.group); list.splice(list.indexOf(item), 1); }
    function stands(x, z, room) { return P3.gap(firm, x, z) < room; }      // is something firm here (with a little room around it)?
    function lift(item, low, dt, now) {                           // a drone flies low over the deck and climbs over whatever is in its way: furniture, cargo, the pod
      let high = low;
      if (stands(item.x, item.z, 0.5)) high = 2.5;
      else if (podOver(item.x, item.z, 0.45)) high = 1.7;
      else for (let i = 0; i < world.soft.length; i++) if (Math.hypot(item.x - world.soft[i].x, item.z - world.soft[i].z) < world.soft[i].r + 0.45) { high = 2.3; break; }
      const before = item.high === undefined ? low : item.high;
      item.high = before + (high - before) * Math.min(1, dt * 4);
      return item.high + 0.05 * Math.sin(now / 300 + item.x);
    }
    const rockShape = new THREE.IcosahedronGeometry(0.3, 0), rockLook = solid(0x3a2a22, 0.8, 0, 0xff7a2a, 2.6), emberLook = solid(0x5a463c, 0.85, 0, 0xd8481a, 0.75), emberShape = new THREE.DodecahedronGeometry(0.3, 0);      // a meteor, glowing from its fall, and what is left of it: dark stone that still glows a little

    // ── What lives on the deck by itself ──────────────────────────────────
    const WARM = new THREE.Color(0xffb35a), DUSK = new THREE.Color(0xe08cff), WILD = new THREE.Color(0xff4fc8);
    let paced = performance.now(), frames = 0, share = 0, heartBeat = 0, wild = 0, heat = 0, corner = null, tank = 0;      // share: how much of the deck is clean; wild: how high the gifts have driven the station (0 calm to 1), on its way to heat, which the server says
    const loads = [];                                             // full tanks on their way to the heart
    function sendLoad() {                                         // the tank is full: what is in it flies to the heart of the station as a ball of light
      const ball = put(scene, new THREE.SphereGeometry(0.2, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.5, 1.0) }), rider.x, 1, rider.z, false);
      loads.push({ ball: ball, x: rider.x, z: rider.z, age: 0 });
      SFX.sample("load", { gain: 0.55 });
    }
    function scenery(now, dt, seconds) {
      const level = floor.sum + grains.load;
      share += (Math.max(0, Math.min(1, 1 - level / full)) - share) * Math.min(1, dt * 2);
      heartBeat *= Math.exp(-dt * 1.8);
      kit.dull = share < 0.12;                                    // under all that dust the floor hardly mirrors anything yet
      heartLook.uniforms.time.value += dt * (0.22 + 0.7 * wild); heartLook.uniforms.charge.value = share; heartLook.uniforms.beat.value = heartBeat + 0.10 * Math.sin(seconds * 1.6); heartLook.uniforms.wild.value = wild;
      core.scale.setScalar(0.86 + 0.18 * share + 0.16 * heartBeat + 0.03 * Math.sin(seconds * 1.6));
      Object.assign(scene_, { wild: wild, share: share, beat: heartBeat, floating: lifted });
      deckNow.step(now, dt, seconds, scene_);
      parts.forEach(function (slice, n) {                         // the picture in the deck comes up as its slice gets clean
        const goal = slice.clean ? 1 : 0.35 * Math.max(0, 1 - slice.dirt / slice.full);
        slice.light = (slice.light || 0) + (goal - (slice.light || 0)) * Math.min(1, dt * 2.2);
        inks.slices.value[n] = slice.light;
      });
      ripples.forEach(function (ring) { if (ring.w > 0.004) { ring.z += dt * 12; ring.w *= Math.exp(-dt * 1.15); } else ring.w = 0; });
      loads.slice().forEach(function (item) {                     // in a high bow, faster and faster, into the heart
        item.age += dt / 1.15;
        const t = Math.min(1, item.age), go = t * t * (3 - 2 * t), at = item.ball.position;
        at.set(item.x * (1 - go), 1 + (HEART - 1) * go + Math.sin(go * Math.PI) * 2.6, item.z * (1 - go));
        for (let n = 0; n < 2; n++) sparks.one(at.x, at.y, at.z, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9, [1, 0.8, 0.45], 0.7, 0.4);
        if (t < 1) return;
        scene.remove(item.ball); item.ball.geometry.dispose(); item.ball.material.dispose(); loads.splice(loads.indexOf(item), 1);
        heartBeat = 1; ripple(0, 0, 0.8); SFX.sample("heart", { gain: 0.6, wet: 0.45 }); feel.hit("heart");
        sparks.burst(0, HEART, 0, 26, [1, 0.82, 0.5], 4, 0.9, 1.5);
      });
      // One warm lamp for all corners: it goes to the one the pod is near, and fades before it moves on.
      let nearest = null, least = 81;
      corners.forEach(function (place) { const far_ = (place[0] - rider.x) * (place[0] - rider.x) + (place[1] - rider.z) * (place[1] - rider.z); if (far_ < least) { least = far_; nearest = place; } });
      const wanted = nearest && nearest === corner && now >= dark ? 20 * Math.min(1, (9 - Math.sqrt(least)) / 5) * (0.3 + 0.7 * Math.min(1, Math.max(0, Math.sqrt(least) - 1) / 4)) : 0;      // close by it shines softer, or the white pod would only be a glare
      nook.intensity += (wanted - nook.intensity) * Math.min(1, dt * 3);
      if (nearest !== corner && nook.intensity < 0.5) { corner = nearest; if (corner) { nook.position.set(corner[0], 2.6, corner[1]); nook.color.set(corner[2]); } }
      // The airlock's blades slide back into the frame for as long as the gale blows.
      lockOpen += ((gale || clouds.some(function (cloud) { return cloud.kind === "blast"; }) ? 1 : 0) - lockOpen) * Math.min(1, dt * 6);
      blades.forEach(function (leaf) { const turn = TAU / 12; leaf.position.set(Math.cos(turn) * 1.3 * lockOpen, Math.sin(turn) * 1.3 * lockOpen, 0); leaf.scale.setScalar(1 - 0.8 * lockOpen); });
      // Far out: the gate, and now and then a shuttle on its slow way past the dome.
      veil.material.uniforms.time.value = seconds;
      let opened = 0.22;
      if (now > nextFlight) { const free_ = shuttles.find(function (ship) { return ship.born < 0; }); nextFlight = now + 24000 + Math.random() * 22000; if (free_) { free_.born = now; free_.side = Math.random() < 0.5 ? 1 : -1; free_.high = 14 + Math.random() * 12; } }
      shuttles.forEach(function (ship) {
        if (ship.born < 0) return;
        const t = (now - ship.born) / 21000, way = ship.side > 0 ? t : 1 - t;
        ship.group.visible = t < 1;
        if (t >= 1) { ship.born = -1; return; }
        const on = function (k, to) { const a = (1 - k) * (1 - k), b = 2 * k * (1 - k), c = k * k; return to.set(GATE.x * a - 70 * b + 230 * c, GATE.y * a + ship.high * b + 60 * c, GATE.z * a - 25 * b + 40 * c); };
        on(way, ship.group.position); on(way + 0.01 * ship.side, ahead_); ship.group.lookAt(ahead_);
        opened = Math.max(opened, 1 - Math.min(1, way * 9));
      });
      veil.material.uniforms.open.value += (opened + 0.5 * wild - veil.material.uniforms.open.value) * Math.min(1, dt * 3);
    }

    // ── The round ─────────────────────────────────────────────────────────
    const gaze = new THREE.Vector3(0, 0.6, 0);                    // what the camera looks at
    let before = 0;                                               // which camera the streamer had before the celebration
    let waiting = true;                                           // until the loading screen opens: the scene is drawn behind it, but nothing moves and no time runs
    let state = o.state, playing = false, elapsed = state.elapsed || 0, meter = state.meter, ready = state.ready, turbo = 0, jam = 0, dark = 0, mode = 0, last = performance.now(), shown = -1, written = "";
    const swing = P3.Swing({ hands: { gain: 3.4, most: 2, soft: 11 } });      // how the camera comes round behind the pod; it stands further off than in a house, so it stays closer behind
    let guard = null, seated = 0; const hub_ = [0, 1, 0], seat = [0, 0, 0];      // guard: the camera flies through nothing that stands on the deck; hub_: what it must not lose sight of; seat: where it would like to be
    let handled = -1e9, surveyed = 0, mapped = 0, reports = 0, cranked = 0, tapped = 0, bumped = 0, cleaned = 0, sliced = 0, sweeping = 0, uneven = 0, sticky = 0, brush = null, hum = null, finishing = false, orbit = 0, shake = 0, load = 0, flow = 0, hover = 0, sway = { x: 0, vx: 0, y: 0, vy: 0, z: 0, vz: 0, speed: 0, gain: 0, jolt: 0 }, step = 2, way = 1, float = 0, lifted = false, lifter = null, music = null, finale = 0, tapGoal = 0, tapPower = 0, tappedAt = 0;
    // Viewers who tap: their names rise from the pod, and their tapping powers the brushes for as long as it goes on.
    const cheers = [], named = new Map(), carried = [];
    function cheer(who, count, now) {
      const colour = new THREE.Color().setHSL(hue(who.username) / 360, 0.9, 0.66), turn = Math.random() * TAU;
      sparks.burst(rider.x + Math.cos(turn) * 1.1, 0.9, rider.z + Math.sin(turn) * 1.1, Math.min(9, 2 + Math.ceil(count / 4)), [colour.r, colour.g, colour.b], 3.2, 0.8, 2.5);
      if (cheers.length >= 5 || cheers.some(function (item) { return item.name === who.username; })) return;
      let name = named.get(who.username);
      if (!name) {
        if (named.size >= 60) { const oldest = named.keys().next().value, gone = named.get(oldest); named.delete(oldest); if (gone.material.map) gone.material.map.dispose(); gone.material.dispose(); }
        name = P3.label(THREE, who.nickname, "#" + colour.getHexString());
        named.set(who.username, name);
      }
      const slot = [0, 1, 2, 3, 4].find(function (n) { return !cheers.some(function (item) { return item.slot === n; }); });
      scene.add(name);
      cheers.push({ name: who.username, sprite: name, born: now, slot: slot });
    }
    const input = P3.input(o.pad), feel = SHINE.feel(o.pad), map = o.map.getContext("2d"), chart = document.createElement("canvas");
    chart.width = floor.cols; chart.height = floor.rows;          // the map's picture of the dust: one dot for every square of the count
    const chartPaint = chart.getContext("2d"), chartData = chartPaint.createImageData(floor.cols, floor.rows);
    function clear() {
      badges.forEach(function (item) { item.name.material.map.dispose(); item.name.material.dispose(); });
      [drones, crews, blobs, badges, clouds].forEach(function (list) { list.slice().forEach(function (item) { if (item.group) free(item.group); }); list.length = 0; });
      waves.forEach(function (wave) { if (wave.ring) scene.remove(wave.ring); }); waves.length = 0;
      signs.splice(0).forEach(function (item) { free(item.group); }); rubble.slice().forEach(sweepUp);
      meteors.forEach(function (item) { scene.remove(item.rock); }); meteors.length = 0;
      grains.clear(); mist.clear(); falling = 0; gale = null; storm = 0; lamp.material.emissive.set(0x37ff8b);
      Object.keys(credits).forEach(function (name) { delete credits[name]; });
      if (music) { music.stop(); music = null; }
      turbo = jam = dark = 0; finishing = false; tapGoal = tapPower = 0; flow = tank = 0; finale = 0;
      if (lifted) land(false);
      float = 0;
      loads.forEach(function (item) { scene.remove(item.ball); }); loads.length = 0; ripples.forEach(function (ring) { ring.w = 0; });
      cheers.forEach(function (item) { scene.remove(item.sprite); }); cheers.length = 0;
    }
    /** The brushes at work play a tune: soft notes that go up and down a scale of five, never far from each other. The longer the streamer sweeps
        without a break (flow), the quicker they follow each other and the higher they may climb. Every deck has its own key. */
    function sing(now, x, z) {
      if (now - tapped < 380 - 170 * flow - 40 * wild) return;
      tapped = now;
      const top = 4 + Math.round(3 * flow);
      if (Math.random() < 0.25) way = -way;
      step += way * (Math.random() < 0.3 ? 2 : 1);
      if (step > top) { step = top - 1; way = -1; } else if (step < 0) { step = 1; way = 1; }
      SFX.sample("tick-" + (step % 5 + 1), { gain: 0.24 + 0.12 * flow, rate: (look.colours.key || 1) * (step > 4 ? 2 : 1), pan: (Math.random() - 0.5) * 0.6, wet: 0.4 });
      glint(x + (Math.random() - 0.5) * 1.6, z + (Math.random() - 0.5) * 1.6, now, false);
    }
    // Gift power is full: for a while there is no gravity on the deck. What is loose floats, the dust rises, and the pod draws it in from all around.
    const FLOAT = 12;                                             // seconds
    function rise(who) {
      const now = performance.now();
      float = Math.max(now, float) + FLOAT * 1000; lifter = who; lifted = true; heartBeat = 1;
      ripple(0, 0, 1);
      if (space) space.gravity.set(0, 0, 0);
      loose.forEach(function (item, n) { item.high = 0.9 + (n * 0.618 % 1) * 1.9; item.body.wakeUp(); item.body.velocity.y += 0.8 + Math.random() * 0.8; item.body.angularVelocity.set((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2.4); });
      for (let n = 0; n < 90; n++) { const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * (R - 1.5); sparks.one(Math.cos(turn) * far, 0.1, Math.sin(turn) * far, 0, 1.6 + Math.random() * 2, 0, [0.8, 0.7, 1], 1.8, -0.4); }
    }
    function land(loud) {                                         // gravity is back
      lifted = false;
      if (space) space.gravity.set(0, -9.82, 0);
      if (!loud) return;
      loose.forEach(function (item) { item.body.wakeUp(); item.body.velocity.y = Math.min(item.body.velocity.y, 0) - 5.5; });
      SFX.sample("slam", { gain: 1 }); feel.hit("slam"); shake = performance.now() + 420; rider.jolt = 1; heartBeat = 1;
      waves.push({ x: rider.x, z: rider.z, reach: R * 0.42, age: 0, seconds: 1.1, limit: 4, who: lifter, done: 0, ring: null });
      ripple(rider.x, rider.z, 1.2);
      for (let n = 0; n < 40; n++) { const turn = n / 40 * TAU; billow(rider.x + Math.cos(turn) * 1.4, 0.2, rider.z + Math.sin(turn) * 1.4, Math.cos(turn) * 6, 0.7 + Math.random(), Math.sin(turn) * 6, 1.1 + Math.random() * 0.6, 0.3); }
    }
    /** Where on this deck there is room for a camera: under the dome, and not in what stands there. */
    function* shelter() {
      const all = { visible: true, children: [deck, still, place, core], updateMatrixWorld: function () { scene.updateMatrixWorld(true); } }, quiet = Object.assign({}, scene_, { felt: function () {}, waves: [], rider: Object.assign({}, rider, { x: START.x, z: START.z, vx: 0, vz: 0, speed: 0 }) });      // what moves by itself is moved for half a second, without a sound
      const air = yield* P3.air(THREE, all, { x: [-R, R], y: [-1, R], z: [-R, R], loose: loose.map(function (one) { return { item: one.mesh }; }), nudge: function () { for (let n = 1; n < 11; n++) deckNow.step(performance.now() + n * 50, 0.05, performance.now() / 1000 + n * 0.05, quiet); }, free: [[START.x, 1, START.z], [0, R - 3, 0]], lid: function (x, z) { return R - 0.9 - Math.hypot(x, z); }, roof: function (x, z) { return Math.sqrt(Math.max(0, R * R - x * x - z * z)) - 1; } });
      guard = P3.Guard(THREE, camera, air);
    }
    /** A new shift, step by step (for P3.build): the deck is built if it is another one, gets its picture and its dirt, and everything goes back to where it starts. */
    function* round(next, snapshot) {
      waiting = true; playing = false;
      state = next;
      clear();
      const other = !deckNow || deckNow.key !== next.deck;
      if (other) { yield [0.72, "station"]; arrange(next.deck); }
      yield [0.80, "dust"];
      engrave(next.seed);
      dusty(snapshot);
      elapsed = snapshot ? next.elapsed || 0 : 0;
      Object.assign(rider, { x: START.x, z: START.z, heading: START.heading, speed: 0, vx: 0, vz: 0 }); view.turn = null; view.yaw = view.pitch = 0;
      settle();
      if (mode === 3 && before !== 3) mode = before;
      shown = -1;
      if (other) { yield [0.88, "light"]; yield* shelter(); mirror(); }
      yield [0.94, "light"];
      yield kit.warm();
      playing = next.phase === "play";
      o.hud({ jam: 0 });
    }
    function say_(effect, who, trouble) { o.line(T.said[effect].replace("{0}", who ? who.nickname : T.streamer), trouble ? "#fda4af" : effect === "pulse" ? "#a5f3fc" : "#fde68a"); }

    /** What the server passes on: a gift's effect, the likes' charge, a name. */
    /** A signal of the band in the key of the deck, or a plain sound while the music is off. */
    const chime = function (signal, plain) { if (!music || !music.sting(signal)) SFX.sample(plain, { gain: 0.6 }); };
    function event(data) {
      const who = data.who, times = data.times || 1, now = performance.now();
      if (data.effect === "charge") { meter = data.meter; ready = data.ready; return; }
      if (data.effect === "tap") {                               // viewers are tapping: how hard, and who
        tapGoal = data.power || 0; tappedAt = now;
        if (playing) (data.taps || []).forEach(function (tap) { cheer(tap.who, tap.count, now); });
        return;
      }
      if (data.effect === "heat") { heat = data.heat; return; }   // how high the gifts have driven the station
      if (!playing) return;
      if (finishing) { carried.push(data); return; }              // the last second of a shift: what comes now happens on the next deck
      if (data.effect === "name") { if (who && badges.length < 12) { badge(who); chime("badge", "pop-1"); } return; }
      const trouble = ["dust", "slime", "jam", "blackout", "storm", "airlock"].indexOf(data.effect) >= 0; feel.event(data.effect);
      say_(data.effect, who, trouble);
      if (!TUNED[data.effect] || !music || !music.sting(TUNED[data.effect]) || data.effect === "zero") SFX.sample(SOUND[data.effect], data.support === "tap" ? { gain: 0.5 } : undefined);
      if (!trouble) deckNow.glad(2200);
      if (data.effect === "zero") rise(who);
      else if (data.effect === "drone") { for (let n = 0; n < times; n++) if (!["tap", "gift"].includes(data.support) || drones.length < 10) drone(who, data.support === "tap" ? 10 : data.support ? 15 : 30); }      // a tapper's own drone is a short visit, and ten at once are enough
      else if (data.effect === "turbo") turbo = Math.max(now, turbo) + 20000 * times;
      else if (data.effect === "crew") {
        ripple(0, 0, 0.5);
        for (let run = 0; run < times; run++) {
          const turn = Math.random() * TAU, dx = Math.cos(turn), dz = Math.sin(turn);
          for (let n = -1; n <= 1; n++) { const off = n * R * 0.5, reach = Math.sqrt(Math.max(1, R * R - off * off)) - 0.6; drone(who, 60, { x0: -dx * reach - dz * off, z0: -dz * reach + dx * off, x1: dx * reach - dz * off, z1: dz * reach + dx * off, t: -run * 0.5 - (n + 1) * 0.15 }); }
        }
      } else if (data.effect === "wave" || data.effect === "pulse") { ripple(rider.x, rider.z, data.effect === "wave" ? 1.2 : 0.8); heartBeat = Math.max(heartBeat, 0.6); waves.push({ x: rider.x, z: rider.z, reach: R * (data.effect === "wave" ? 0.48 * Math.sqrt(times) : 0.21), age: 0, seconds: data.effect === "wave" ? 1.6 : 0.8, limit: data.effect === "wave" ? 0 : 2.5, who: who, done: 0, ring: null }); }      // the pulse takes the top off a heap, the wave takes all of it
      else if (data.effect === "dust") for (let n = 0; n < times; n++) clouds.push({ kind: "puff", who: who, at: now + n * 350 });
      else if (data.effect === "slime") for (let n = 0; n < times; n++) blob(who);
      else if (data.effect === "jam") { jam = Math.min(20, jam + 10 * times); cranked = now + 1000; o.hud({ jam: jam }); }
      else if (data.effect === "blackout") { dark = Math.max(now, dark) + 14000 * times; }
      else if (data.effect === "storm") for (let n = 0; n < 26 * times; n++) clouds.push({ kind: "storm", who: who, at: now + n * 160 });
      else if (data.effect === "airlock") { clouds.push({ kind: "blast", who: who, at: now + 500 }); shake = now + 900; lamp.material.emissive.set(0xff3030); }
    }
    function crank() {                                            // one blow against what is tangled in the brushes
      if (!jam) return;
      jam -= 1; cranked = performance.now() + 1000; shake = performance.now() + 160;
      SFX.sample("crank-" + (1 + jam % 3)); feel.crank(jam);
      o.hud({ jam: jam });
      if (!jam) { o.line(T.free, "#a5f3fc"); chime("free", "pop-2"); }
    }
    input.pressed.Space = input.pressed.Enter = function () { if (!playing) return; if (jam) crank(); else if (ready) o.session.post("pulse"); };
    input.pressed.KeyC = function () { mode = (mode + 1) % 4; view.back(); };
    // The camera is the streamer's (P3.view). As soon as they have let go of it and drive on, it swings back behind the pod; nearer or further stays.
    const view = Object.assign(P3.view(o.canvas, o.pad), { turn: null, far: 9, lift: 0.5, x: 0, z: 0 });
    input.pressed.KeyM = function () { o.music(); };
    input.pressed.KeyH = function () { if (o.bare) o.bare(); };      // the display on and off
    input.pressed.KeyQ = function () { o.auto(!state.autopilot); };      // auto mode on and off; the server keeps it, so the tab shows the same
    o.canvas.addEventListener("pointerdown", function () { window.focus(); if (playing && jam) crank(); });

    function drive(now, dt) {
      let steer = input.steer(), throttle = input.throttle();
      const hands = state.lent ? false : !state.autopilot || input.idle() < 2, fast = now < turbo, sweep = power * (fast ? 2.2 : 1) * (1 + 0.5 * tapPower) * (1 + 0.5 * wild) / TRACK, ax = Math.sin(rider.heading), az = Math.cos(rider.heading);      // sweep: the speed at which the brushes leave nothing behind
      if (hands && (state.autopilot || input.busy())) handled = performance.now();
      // Dust is work: the thicker it lies before the brushes, the slower the pod goes, just as slow as they need to take all of it. So one
      // pass leaves the deck clean; over a thin film it is quicker, and on the clean deck it glides at full speed.
      const ahead = (floor.work(rider.x + ax * 2.4, rider.z + az * 2.4) + floor.work(rider.x + ax * 2.3 + az * 0.8, rider.z + az * 2.3 - ax * 0.8) + floor.work(rider.x + ax * 2.3 - az * 0.8, rider.z + az * 2.3 + ax * 0.8)) / 3;      // slime is sticky: it counts for more      // what lies just ahead of the brushes, untouched
      const under = (floor.work(rider.x + ax * 1.5 + az * 0.6, rider.z + az * 1.5 - ax * 0.6) + floor.work(rider.x + ax * 1.5 - az * 0.6, rider.z + az * 1.5 + ax * 0.6)) / 2;      // and what is under them: a heap it is digging into
      load += (Math.min(10, Math.max(ahead, under)) - load) * Math.min(1, dt * 6);
      rider.boost = (fast ? 1.3 : 1) * (jam ? 0.35 : lifted ? 1.15 : load > 0.02 ? Math.max(0.09, Math.min(1, sweep / (load * 5.4 * (fast ? 1.3 : 1)))) : 1);      // dust without weight does not hold it up
      if (!hands) {                                               // auto mode, and the streamer's hands are off the keys: the pod finds the dust by itself
        if (jam && now >= cranked) crank();
        const way = auto.step(now, dt, rider); steer = way.steer; throttle = way.throttle;
      }
      const ran = rider.step(dt, throttle, steer, world); if (rider.blow) { feel.bump(rider.blow, rider.heading); rider.blow = null; }      // the hands feel much lighter ones than one hears
      if (ran && now - bumped > 400) { bumped = now; SFX.sample("bump-" + (1 + Math.floor(Math.random() * 2)), { gain: 0.8 }); }
      return steer;
    }
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const seconds = now / 1000;
      if (!waiting) kit.pace(now - paced);
      paced = now;
      const turn = ++frames % 2 === 0, both = kit.share > 0.6; sun.shadow.needsUpdate = turn || both; beam.shadow.needsUpdate = !turn || both;      // a shadow that comes a picture late hops beside the pod that throws it; only where the graphics card has its hands full do the two lights take turns
      heavens.rotation.y += dt * 0.002; planet.rotation.y += dt * 0.012;
      floor.tick(seconds); stars.step(seconds, kit.renderer.getPixelRatio());
      scenery(now, dt, seconds);
      const cut = now < dark, level = cut ? 0.06 : 1;                // a power cut: the deck's own lights are nearly gone, an alarm light turns
      lit.forEach(function (pair) { pair[0].intensity += (pair[1] * (pair[0] === sun ? (cut ? 0.12 : 1) : level) - pair[0].intensity) * Math.min(1, dt * 4); });
      globeLight.color.set(cut ? 0xff2a2a : look.colours.heart);
      if (!cut) { if (share < 0.5) globeLight.color.lerp(DUSK, share * 2); else globeLight.color.copy(DUSK).lerp(WARM, share * 2 - 1); }
      globeLight.intensity = cut ? 90 * (0.5 + 0.5 * Math.sin(now / 230)) : 30 + 12 * share + 22 * heartBeat;      // a power cut: the heart turns into an alarm light
      look.line.emissiveIntensity = cut ? 0.05 : 1.15; look.warm.emissiveIntensity = cut ? 0.05 : 1.2; inks.breath.value += ((cut ? 0.12 : 1) - inks.breath.value) * Math.min(1, dt * 4);
      let steer = 0;
      if (now - tappedAt > 3000) tapGoal = 0;                     // nobody has been heard for a while: the power runs down
      tapPower += (tapGoal - tapPower) * Math.min(1, dt * 2.5);
      cheers.slice().forEach(function (item) {                    // a tapper's name rises from the pod and fades
        const age = (now - item.born) / 1500;
        if (age >= 1) { scene.remove(item.sprite); cheers.splice(cheers.indexOf(item), 1); return; }
        P3.names.climb(item.sprite, item.slot, age, rider, camera);
      });
      wild += ((lifted ? 1 : heat) - wild) * Math.min(1, dt * 1.1);
      if (playing && state.enabled && !waiting) {
        if (!finishing) elapsed += dt;
        steer = drive(now, dt);
        const fast = now < turbo, fx = Math.sin(rider.heading), fz = Math.cos(rider.heading);
        intake.x = rider.x + fx * 0.78; intake.z = rider.z + fz * 0.78;
        if (!jam) {                                               // the brushes: most of what they loosen is sucked into the pod; a little they throw ahead, and it lands again
          uneven += (floor.uneven(rider.x + fx * 1.02, rider.z + fz * 1.02, rider.heading, 1.22) - uneven) * Math.min(1, dt * 9);      // the hands feel on which side there is more
          const bx = rider.x + fx * 1.02, bz = rider.z + fz * 1.02, removed = floor.clean(bx, bz, fast || lifted ? 1.6 : 1.22, power * (fast ? 2.2 : 1) * (lifted ? 2 : 1) * (1 + 0.5 * tapPower) * (1 + 0.5 * wild) * dt / (floor.cell * floor.cell));      // tapping gives the brushes up to half as much again, and so do the gifts
          const dust = floor.took[0], slime = floor.took[1], thrown = dust * Math.min(0.25, 0.08 + 0.02 * Math.abs(rider.speed)), flung = slime * 0.15, rx = fz, rz = -fx;
          if (dust + slime > 0) sticky += (slime / (dust + slime) - sticky) * Math.min(1, dt * 8); else sticky *= Math.exp(-dt * 6);
          sweeping += (removed / dt - sweeping) * Math.min(1, dt * 5);      // how hard the brushes are working right now
          if (thrown > 0.2) {                                     // a bow of dust ahead of the brushes: the faster the pod, the more
            const many = Math.min(3, Math.ceil(thrown / 0.7));
            for (let n = 0; n < many; n++) {
              const across = (Math.random() - 0.5) * 2.2, ahead = 1.4 + Math.random() * 2.2;
              if (!grains.one({ x: bx + rx * across * 0.5 + fx * 0.5, y: 0.08, z: bz + rz * across * 0.5 + fz * 0.5, vx: rider.vx + fx * ahead + rx * across * 0.6, vy: 1.3 + Math.random() * 1.5, vz: rider.vz + fz * ahead + rz * across * 0.6, colour: DUST, drag: 1.1, load: thrown / many })) floor.drop(bx + fx * 1.6, bz + fz * 1.6, thrown / many, 0);
              billow(bx + rx * across * 0.6 + fx * 0.5, 0.18, bz + rz * across * 0.6 + fz * 0.5, rider.vx * 0.8 + fx * ahead * 0.5 + rx * across * 0.6, 0.35 + Math.random() * 0.5, rider.vz * 0.8 + fz * ahead * 0.5 + rz * across * 0.6, 0.7 + Math.random() * 0.5);      // and the fine dust that hangs over it for a moment
            }
          }
          if (flung > 0.15) {                                     // slime sticks: the brushes fling drops of it out to the sides
            const way = Math.random() < 0.5 ? -1 : 1, out = 2.2 + Math.random() * 2.2;
            if (!grains.one({ x: bx + rx * way, y: 0.12, z: bz + rz * way, vx: rider.vx * 0.6 + rx * way * out, vy: 1.6 + Math.random() * 1.4, vz: rider.vz * 0.6 + rz * way * out, colour: SLIME, fall: 1.2, drag: 0.3, bounces: 0, load: flung, kind: 1 })) floor.drop(bx, bz, flung, 1);
          }
          if (removed > 0.4) {                                    // what is sucked in: grains that swirl under the brushes and into the pod
            for (let n = 0; n < Math.min(3, Math.ceil(removed / 2.5)); n++) {
              const turn = Math.random() * TAU, far = 0.45 + Math.random() * 0.65;
              grains.one({ x: bx + Math.cos(turn) * far, y: 0.05, z: bz + Math.sin(turn) * far, vx: rider.vx - Math.sin(turn) * 2.4, vy: 0.9, vz: rider.vz + Math.cos(turn) * 2.4, colour: slime > dust ? SLIME : fast ? [1, 0.75, 0.45] : DUST, life: 0.6, pull: intake });
            }
            if (Math.random() < 0.35) { const turn = Math.random() * TAU; sparks.one(bx + Math.cos(turn) * 0.9, 0.08, bz + Math.sin(turn) * 0.9, -Math.cos(turn) * 2.2, 1.4, -Math.sin(turn) * 2.2, fast ? [1, 0.6, 0.2] : [0.5, 0.9, 1], 0.4, 0); }      // stardust glitters
            sing(now, bx, bz);
          }
          flow += ((removed > 0.4 ? 1 : 0) - flow) * Math.min(1, dt * (removed > 0.4 ? 0.12 : 0.5));      // it takes a while to get into it, and a moment to lose it
          tank += removed;
          if (lifted) {                                           // without gravity the dust comes to the pod from all around, for whoever filled the gift power
            const drawn = floor.clean(rider.x, rider.z, 4.2, power * 2.4 * dt / (floor.cell * floor.cell));
            credit(lifter, drawn, 0); tank += drawn;
            for (let n = 0; n < Math.min(5, Math.ceil(drawn / 1.5)); n++) { const turn = Math.random() * TAU, far = 1.2 + Math.random() * 3; grains.one({ x: rider.x + Math.cos(turn) * far, y: 0.1 + Math.random() * 0.8, z: rider.z + Math.sin(turn) * far, vx: -Math.sin(turn) * 3, vy: 1.4, vz: Math.cos(turn) * 3, colour: DUST, fall: 0, life: 1.1, pull: intake }); }
          }
          if (lifted) for (let n = 0; n < 2; n++) { const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * (R - 1.5); mist.one({ x: Math.cos(turn) * far, y: 0.1, z: Math.sin(turn) * far, vx: 0, vy: 0.5 + Math.random() * 0.5, vz: 0, colour: [DUST[0], DUST[1], DUST[2], 0.25], fall: 0, drag: 0.1, bounces: 0, life: 5 }); }      // fine dust rises everywhere
          if (tank >= full * 0.045) { tank -= full * 0.045; feel.load(); sendLoad(); }
        } else if (rider.speed > 0.4) floor.plough(rider.x + fx * 1.05, rider.z + fz * 1.05, 1.15, fx, fz, Math.min(0.5, rider.speed * dt * 0.9));      // jammed brushes clean nothing: they shove the dust ahead and aside
        drones.slice().forEach(function (item) {                  // a drone flies to the nearest dust and cleans it; it rises over what stands in its way
          if (now >= item.until) { sparks.burst(item.x, 0.5, item.z, 14, item.colour, 3, 0.6, 2); remove(drones, item); return; }
          if (!item.aim || floor.at(item.aim.x, item.aim.z) < 0.05) {
            let best = -1, score = 0;
            for (let index = 0; index < nav.worth.length; index++) if (nav.worth[index] > 1) { const worth = nav.worth[index] / (Math.hypot(nav.x(index) - item.x, nav.z(index) - item.z) + 3) * (drones.some(function (other) { return other !== item && other.aim && other.aim.index === index; }) ? 0.2 : 1); if (worth > score) { score = worth; best = index; } }
            item.aim = best < 0 ? null : { index: best, x: nav.x(best) + (Math.random() - 0.5) * 0.6, z: nav.z(best) + (Math.random() - 0.5) * 0.6 };
          }
          if (item.aim) { const dx = item.aim.x - item.x, dz = item.aim.z - item.z, far = Math.hypot(dx, dz) || 1, pace = far > 1.6 ? 4.5 : 0.9; item.x += dx / far * Math.min(far, pace * dt); item.z += dz / far * Math.min(far, pace * dt); }
          if (item.high < 1) credit(item.who, floor.clean(item.x, item.z, 0.75, full * 0.001 * dt), 0);      // three in a hundred of the deck in its thirty seconds; it cleans while it is down at the floor
          item.group.position.set(item.x, lift(item, 0.45, dt, now), item.z);
          item.ring.rotation.z += dt * 9;
        });
        crews.slice().forEach(function (item) {                   // a crew member crosses the deck once on its lane and leaves it clean
          item.lane.t += dt / 4.2;
          if (item.lane.t >= 1) { remove(crews, item); return; }
          const t = Math.max(0, item.lane.t);
          item.x = item.lane.x0 + (item.lane.x1 - item.lane.x0) * t; item.z = item.lane.z0 + (item.lane.z1 - item.lane.z0) * t;
          if (item.lane.t > 0) {                                  // a plain layer is gone where it passes; of a heap it takes the top
            const fromX = item.wasX === undefined ? item.x : item.wasX, fromZ = item.wasZ === undefined ? item.z : item.wasZ, steps = Math.max(1, Math.ceil(Math.hypot(item.x - fromX, item.z - fromZ) / 0.2));
            for (let step = 1; step <= steps; step++) credit(item.who, floor.clean(fromX + (item.x - fromX) * step / steps, fromZ + (item.z - fromZ) * step / steps, 1.0, 22 * dt / steps / (floor.cell * floor.cell)), 0);      // it is fast: it cleans all along its way, not only where a picture shows it, so its lane has a straight edge at any frame rate
            item.wasX = item.x; item.wasZ = item.z;
          }
          item.group.position.set(item.x, lift(item, 0.5, dt, now), item.z); item.group.scale.setScalar(1.5); item.ring.rotation.z += dt * 14;
        });
        waves.slice().forEach(function (wave) {                   // a ring of light that leaves the deck clean where it has passed
          wave.age += dt;
          const part = Math.min(1, wave.age / wave.seconds), reach = wave.reach * part;
          if (!wave.ring) { wave.ring = put(scene, new THREE.RingGeometry(0.93, 1, 128), new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, depthWrite: false, side: THREE.DoubleSide }), wave.x, 0.12, wave.z, false); wave.ring.rotation.x = -Math.PI / 2; wave.ring.renderOrder = 6; }
          wave.ring.scale.set(Math.max(0.01, reach), Math.max(0.01, reach), 1); wave.ring.material.opacity = 1 - part * 0.8;
          if (reach - wave.done > 0.25 || part >= 1) { credit(wave.who, floor.wipe(wave.x, wave.z, reach, wave.limit, wave.done), 0); kick(wave.x, wave.z, wave.done, reach, 3.2); wave.done = reach; for (let n = 0; n < 10; n++) { const turn = Math.random() * TAU; sparks.one(wave.x + Math.cos(turn) * reach, 0.1, wave.z + Math.sin(turn) * reach, 0, 2.5, 0, [1, 0.9, 0.5], 0.6, 2); } }
          if (part >= 1) { scene.remove(wave.ring); waves.splice(waves.indexOf(wave), 1); }
        });
        blobs.slice().forEach(function (item) {
          if (now >= item.until) {                                // nobody ran it over: it melts into a thick puddle where it is
            credit(item.who, 0, floor.add(item.x, item.z, 1.2, 2.6, 1, true));
            sparks.burst(item.x, 0.3, item.z, 14, [0.6, 1, 0.2], 2.5, 0.7, 4); SFX.sample("pop-" + (1 + Math.floor(Math.random() * 3)), { gain: 0.6, rate: 0.6 });
            remove(blobs, item); return;
          }
          if (now >= item.next) { item.turn += (Math.random() - 0.5) * 2.2; item.next = now + 1500; SFX.sample("pop-" + (1 + Math.floor(Math.random() * 3)), { gain: 0.3, rate: 0.8 + Math.random() * 0.5 }); }
          if (Math.hypot(item.x, item.z) > R - 2.5) item.turn = Math.atan2(-item.z, -item.x);
          const bx = item.x + Math.cos(item.turn) * 1.5 * dt, bz = item.z + Math.sin(item.turn) * 1.5 * dt;
          if (stands(bx, bz, 0.75) || world.soft.some(function (thing) { return Math.hypot(bx - thing.x, bz - thing.z) < thing.r + 0.6; })) { item.turn += 1.6 + Math.random(); item.next = now + 900; }      // the blob crawls around what stands or lies in its way, not through it
          else { item.x = bx; item.z = bz; }
          credit(item.who, 0, floor.add(item.x, item.z, 0.7, 1.1 * dt, 1, true));      // its trail lies on what is there: where trails cross, and where a blob lingers, the slime gets thick
          item.group.position.set(item.x, 0, item.z); item.group.rotation.y = -item.turn + Math.PI / 2;
          item.group.scale.set(1 + 0.1 * Math.sin(now / 130), 1 - 0.1 * Math.sin(now / 130), 1 + 0.1 * Math.sin(now / 130));
          if (podOver(item.x, item.z, 0.5)) {                     // run over: it bursts, and drops of it fly and stick where they land
            for (let n = 0; n < 18; n++) { const turn = Math.random() * TAU, out = 1.8 + Math.random() * 3.4; if (!grains.one({ x: item.x, y: 0.4, z: item.z, vx: Math.cos(turn) * out, vy: 2 + Math.random() * 2.5, vz: Math.sin(turn) * out, colour: SLIME, fall: 1.2, drag: 0.3, bounces: 0, load: 1.1, kind: 1 })) break; }
            sparks.burst(item.x, 0.5, item.z, 22, [0.6, 1, 0.2], 5, 0.8, 6); o.line(T.splat, "#bef264"); SFX.sample("splat"); feel.hit("splat", 1, item.x, item.z); SFX.sample("pop-" + (1 + Math.floor(Math.random() * 3)), { gain: 0.9 }); remove(blobs, item); }
        });
        clouds.slice().forEach(function (cloud) {                 // what a gift has sent on its way arrives
          if (now < cloud.at) return;
          clouds.splice(clouds.indexOf(cloud), 1);
          if (cloud.kind === "blast") { gale = { who: cloud.who, from: now, reach: 0 }; sparks.burst(lock.x, 1.4, lock.z + 1, 120, [0.8, 0.75, 0.9], 16, 1.2, 3); return; }
          let x = 0, z = 0;
          for (let tries = 0; tries < 8; tries++) { const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * (R - 4.5); x = Math.cos(turn) * far; z = Math.sin(turn) * far; if (P3.gap(firm, x, z) > 1) break; }
          if (cloud.kind === "puff") { meteors.push({ who: cloud.who, x: x, z: z, age: 0, rock: put(scene, rockShape, rockLook, x + 7, 15, z + 4, false) }); return; }
          storm = now + 2600;                                     // a squall of the storm: dust that falls through the air and drifts with the wind before it lies
          for (let n = 0; n < 22; n++) {
            const turn = Math.random() * TAU, far = Math.sqrt(Math.random()) * 2, gx = x + Math.cos(turn) * far, gz = z + Math.sin(turn) * far;
            falling += 1;
            if (!grains.one({ x: gx, y: 6 + Math.random() * 3.5, z: gz, vx: grains.wind.x, vy: -1.5, vz: grains.wind.z, colour: DUST, fall: 0.6, drag: 1.4, bounces: 0, life: 6, who: cloud.who, spot: [0.62, 0.28] })) { falling -= 1; credit(cloud.who, 0, floor.add(gx, gz, 0.62, 0.28, 0, true)); }
          }
        });
        meteors.slice().forEach(function (item) {                 // a meteor comes down through the dome and bursts into dust where it hits the deck
          item.age += dt / 0.6;
          const left = Math.max(0, 1 - item.age);
          item.rock.position.set(item.x + 7 * left, 15 * left + 0.2, item.z + 4 * left); item.rock.rotation.x += dt * 9; item.rock.rotation.z += dt * 7;
          sparks.one(item.rock.position.x, item.rock.position.y, item.rock.position.z, 0, 0.5, 0, [1, 0.6, 0.25], 0.35, 0);
          if (left > 0) return;
          scene.remove(item.rock); meteors.splice(meteors.indexOf(item), 1);
          credit(item.who, 0, floor.add(item.x, item.z, 1.3, 3.2, 0, true));      // a heap where it struck, on top of what lay there, and what it throws out lands all around
          for (let n = 0; n < 46; n++) {
            const turn = Math.random() * TAU, out = 2.2 + Math.random() * 3.6;
            falling += 1;
            if (!grains.one({ x: item.x + Math.cos(turn) * 0.4, y: 0.15, z: item.z + Math.sin(turn) * 0.4, vx: Math.cos(turn) * out, vy: 1.6 + Math.random() * 3.2, vz: Math.sin(turn) * out, colour: DUST, drag: 0.5, who: item.who, spot: [0.6, 0.3] })) { falling -= 1; credit(item.who, 0, floor.add(item.x + Math.cos(turn) * out * 0.5, item.z + Math.sin(turn) * out * 0.5, 0.6, 0.3, 0, true)); }
          }
          kick(item.x, item.z, 0, 4.5, 5);
          sign(item.who, item.x, item.z); crumble(item.x, item.z);
          for (let n = 0; n < 22; n++) { const turn = Math.random() * TAU, out = 0.8 + Math.random() * 3; billow(item.x + Math.cos(turn) * 0.5, 0.3, item.z + Math.sin(turn) * 0.5, Math.cos(turn) * out, 0.6 + Math.random() * 1.6, Math.sin(turn) * out, 1.2 + Math.random() * 0.9, 0.3); }
          sparks.burst(item.x, 0.3, item.z, 26, [1, 0.7, 0.4], 5, 0.5, 4);
          SFX.sample("bump-1", { gain: 0.9, rate: 0.55 }); feel.hit("meteor", 1, item.x, item.z);
          if (Math.hypot(item.x - rider.x, item.z - rider.z) < 6) { rider.jolt = 1; shake = now + 220; }
        });
        rubble.slice().forEach(function (piece) { const left = (piece.until - now) / 900; if (left <= 0) sweepUp(piece); else if (left < 1) piece.item.mesh.scale.setScalar(piece.size * left); });
        signs.slice().forEach(function (item) {                   // it stands over the heap for a moment, then it rises and is gone
          const age = (now - item.born) / 1000;
          if (age > 5) { free(item.group); signs.splice(signs.indexOf(item), 1); return; }
          item.group.position.set(item.x, 2 + Math.max(0, age - 3.4) * 0.8, item.z); item.tag.material.opacity = Math.min(1, age * 5, (5 - age) / 1.2);
        });
        if (gale) {                                               // the airlock is open: a gale comes in at the door and carries dust across the whole deck
          const blown = (now - gale.from) / 1000, front = Math.min(R * 2 + 1, blown * R * 2 / 2.4), blow = Math.max(0, 1 - blown / 2.6);
          credit(gale.who, 0, floor.flood(lock.x, lock.z, gale.reach, front, 0.93));
          gale.reach = front;
          grains.wind.x = mist.wind.x = 0; grains.wind.z = mist.wind.z = 11 * blow;
          if (blown < 1.7) {
            for (let n = 0; n < 7; n++) grains.one({ x: lock.x + (Math.random() - 0.5) * 3.4, y: 0.15 + Math.random() * 2.6, z: lock.z + 0.9, vx: (Math.random() - 0.5) * 9, vy: Math.random() * 2, vz: 8 + Math.random() * 8, colour: DUST, fall: 0.22, drag: 0.8, bounces: 0, life: 1.6 + Math.random() * 1.4 });
            for (let n = 0; n < 3; n++) billow(lock.x + (Math.random() - 0.5) * 3.6, 0.3 + Math.random() * 2.2, lock.z + 1, (Math.random() - 0.5) * 7, Math.random() * 1.2, 9 + Math.random() * 7, 1.4 + Math.random() * 1.2, 0.26);
          }
          loose.forEach(function (item) {                         // what lies loose is blown away from the door as the gale reaches it
            const dx = item.body.position.x - lock.x, dz = item.body.position.z - lock.z, far = Math.hypot(dx, dz) || 1;
            if (far > front || far < front - 9) return;
            const go = 16 * blow * dt * item.light;
            item.body.wakeUp(); item.body.velocity.x += dx / far * go; item.body.velocity.z += dz / far * go;
          });
          const px = rider.x - lock.x, pz = rider.z - lock.z, away = Math.hypot(px, pz) || 1;
          if (away < front && away > front - 9) { rider.vx += px / away * 9 * blow * dt; rider.vz += pz / away * 9 * blow * dt; rider.jolt = Math.max(rider.jolt, 0.5 * blow); }      // the pod feels it too
          if (blown > 3) { gale = null; lamp.material.emissive.set(0x37ff8b); }
        } else if (now < storm) { grains.wind.x = mist.wind.x = Math.cos(now / 2300) * 1.2; grains.wind.z = mist.wind.z = Math.sin(now / 2300) * 1.2; }      // the storm's wind turns slowly
        else grains.wind.x = grains.wind.z = mist.wind.x = mist.wind.z = 0;
        badges.forEach(function (item) {
          if (!item.found && floor.at(item.x, item.z) < 0.08) { item.found = now; sparks.burst(item.x, 0.3, item.z, 36, [0.65, 0.95, 1], 4, 0.9, 3); o.line(T.found.replace("{0}", item.who.nickname), "#a5f3fc"); chime("found", "pop-3"); }
          item.name.position.y = item.found ? 0.9 + Math.min(1.2, (now - item.found) / 1500) : 0.9 + 0.08 * Math.sin(now / 400 + item.x);
          item.name.material.opacity = item.found ? Math.max(0, 1 - (now - item.found) / 6000) : 1;
        });
        floor.settle(0.9, 0.22);                                 // heaps slide until they lie no steeper than dust can
        floor.ooze(0.3, 0.05);                                   // and thick slime creeps outwards: a puddle spreads
        if (now - surveyed > 400) { surveyed = now; nav.survey(); }
        tumble(dt);
        if (now - sliced > 500) {                                 // a part of the deck that has come clean: its lamp on the rim, a note that climbs with every part, a flash along it
          sliced = now;
          survey(false);
          parts.forEach(function (slice, n) {
            const clean = slice.clean ? slice.dirt < slice.full * 0.06 : slice.dirt < slice.full * 0.012;
            if (clean === slice.clean) return;
            slice.clean = clean;
            post(n); deckNow.slice(n, clean);
            cleaned += clean ? 1 : -1;
            if (!clean || finishing) return;
            deckNow.glad(2600);
            const turn = (n + 0.5) / 16 * TAU + 0.196;
            ripple(Math.cos(turn) * R * 0.7, Math.sin(turn) * R * 0.7, 0.7);
            feel.hit("part"); if (!music || !music.part((cleaned - 1) % 8)) SFX.sample("pop-1", { gain: 0.5, rate: 0.8 + cleaned % 8 * 0.06 });
            for (let step = 1; step <= 6; step++) setTimeout(function () { glint(Math.cos(turn) * R * step / 6.6, Math.sin(turn) * R * step / 6.6, performance.now(), true); }, step * 70);
          });
        }
        if (lifted && now >= float) land(true);
        // The last crumbs do not have to be hunted for: the heart of the station sends out a wave that takes it, and the shift is won.
        if (!finishing && floor.sum + grains.load <= full * 0.015 && !clouds.length && !blobs.length && !meteors.length && !falling && !gale && !lifted) {
          finishing = true; finale = now + 2100; heartBeat = 1;
          waves.push({ x: 0, z: 0, reach: R + 1, age: 0, seconds: 1.9, limit: 0, who: null, done: 0, ring: null });
          ripple(0, 0, 1.6); chime("bubbles", "pop-2"); feel.finale(); deckNow.glad(9000);
          o.session.post("report", { dirt: Math.round((floor.sum + grains.load) * unit), total: TOTAL, elapsed: elapsed, credits: credits });
        } else if (finishing && finale && now >= finale) { finale = 0; floor.wipe(0, 0, R + 1); o.session.post("won", { seconds: elapsed, credits: credits }).then(function (answer) { if (!answer.success && finishing && state.phase === "play") finale = performance.now() + 2500; }); }      // not heard (the server was started again, say): once more
      }
      if (!brush && SFX.state() === "running") { brush = SFX.voice("brush"); hum = SFX.voice("hum"); }      // the two sounds that run on, once the window may be heard
      if (brush) {
        const busy = playing && state.enabled, most = power * 2.2 / (floor.cell * floor.cell), pace = Math.abs(rider.speed) / 5.4;
        if (!busy || jam) sweeping *= Math.exp(-dt * 6);
        brush.set(busy ? Math.min(0.5, Math.sqrt(sweeping / most) * 0.62) : 0, 0.92 + pace * 0.2 + (now < turbo ? 0.12 : 0));
        if (music) music.step({ share: Math.max(0, Math.min(1, 1 - (floor.sum + grains.load) / Math.max(1, full))), power: busy && wild > 0.25 ? (wild - 0.25) / 0.75 : 0, muffled: !!jam || now < dark });
        hum.set(busy ? 0.05 + pace * 0.16 : 0, 0.82 + pace * 0.45);
      }
      const tone = brushLook.emissive.getHex();
      feel.step(now, dt, { playing: playing && state.enabled && !waiting, x: rider.x, z: rider.z, heading: rider.heading, along: rider.along, heap: Math.min(1, Math.max(0, load - 1) / 5), slimy: sticky, dark: now < dark, storm: now < storm, speed: rider.speed, uneven: uneven, work: jam ? 0 : Math.min(1, Math.sqrt(Math.max(0, sweeping) / (power * 2.2 / (floor.cell * floor.cell)))), full: Math.min(1, tank / (full * 0.045)), jam: jam > 0, turbo: now < turbo, floats: !!lifted, wild: wild,
        light: [(tone >> 16) / 255, (tone >> 8 & 255) / 255, (tone & 255) / 255] });
      floor.flush();
      sparks.step(dt);
      grains.light = mist.light = cut ? 0.35 : 1;
      grains.step(dt); mist.step(dt);
      glints.forEach(function (flash) {                           // each flashes up and is gone within half a second
        if (!flash.sprite.visible) return;
        const age = (now - flash.born) / 520;
        if (age >= 1) { flash.sprite.visible = false; return; }
        const swell = Math.sin(age * Math.PI);
        flash.sprite.scale.setScalar(flash.size * (0.4 + swell)); flash.sprite.material.opacity = swell; flash.sprite.material.rotation = age * 0.8;
      });

      // The pod: it hovers, leans into its turns, and its brushes spin unless they are jammed.
      rider.jolt *= Math.exp(-dt * 5);
      const jolt = (now < shake ? Math.sin(now / 14) * 0.05 : 0) + Math.sin(now / 38) * 0.06 * rider.jolt;
      hover += ((lifted ? 0.55 : 0) - hover) * Math.min(1, dt * (lifted ? 1.4 : 9));
      pod.position.set(rider.x + jolt, 0.16 + hover + (0.03 + 0.14 * hover) * Math.sin(now / 330), rider.z);
      pod.rotation.y = rider.heading;
      // The body sits on springs: the nose rises as the pod speeds up and dips as it brakes, it leans into a turn and swings back, and a knock makes it bob.
      const gain = Math.max(-14, Math.min(14, (rider.speed - sway.speed) / Math.max(dt, 0.004)));
      sway.speed = rider.speed; sway.gain += (gain - sway.gain) * Math.min(1, dt * 9);
      if (rider.jolt > sway.jolt + 0.15) { sway.vy -= 1.5 * rider.jolt; sway.vz += (Math.random() - 0.5) * 2.4 * rider.jolt; sway.vx += 1.1 * rider.jolt; }
      sway.jolt = rider.jolt;
      const spring = function (at, speed, goal, stiff, soft) { sway[speed] += ((goal - sway[at]) * stiff - sway[speed] * soft) * dt; sway[at] += sway[speed] * dt; };
      spring("x", "vx", -sway.gain * 0.017 - rider.speed * 0.008, 95, 9); spring("z", "vz", steer * 0.17 * Math.min(1, Math.abs(rider.speed) / 3), 80, 9); spring("y", "vy", 0, 130, 9);
      body.rotation.x = Math.max(-0.28, Math.min(0.28, sway.x)); body.rotation.z = Math.max(-0.3, Math.min(0.3, sway.z)); body.position.y = Math.max(-0.09, Math.min(0.12, sway.y));
      brushes.forEach(function (brush, n) { if (!jam) brush.rotation.y += dt * (n ? -16 : 16) * (now < turbo ? 1.8 : 1) * (1 + tapPower); });
      brushLook.emissive.set(jam ? 0xff3030 : now < turbo ? 0xff9a2e : 0x38e8ff);
      under.color.set(now < turbo ? 0xff9a2e : 0x38e8ff).lerp(WILD, 0.8 * wild); under.intensity = 8 + 12 * tapPower + 9 * wild;      // tap power is seen: the glow under the pod swells
      tip.material.emissiveIntensity = Math.sin(now / 260) > 0.6 ? 4 : 0.3;
      jets.forEach(function (jet, n) { const push = Math.max(0.15, Math.min(1.6, rider.speed / 3.2)) * (1 + 0.12 * Math.sin(now / 40 + n)); jet.scale.set(1, push, 1); jet.position.z = -1.1 - 0.45 * push; jet.material.color.set(now < turbo ? 0xffb347 : 0x6fdcff); });
      bar.scale.x = 1 + 0.04 * Math.sin(now / 150);
      haze.rotation.y += dt * 0.012;
      exhaust.emissiveIntensity = 0.35 + Math.min(1.3, Math.abs(rider.speed) * 0.28); loadLook.uniforms.time.value = seconds; loadLook.uniforms.heat.value = now < turbo ? 1 : 0; loadLook.uniforms.level.value += (Math.min(1, tank / (full * 0.045)) - loadLook.uniforms.level.value) * Math.min(1, dt * 5);

      // The camera: behind the pod, close to its brushes, above it, or circling the whole deck; turned and moved as the streamer likes (view).
      const tall = kit.tall;
      camera.fov += ((tall ? 62 : 52) + 2.5 * wild - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
      const fx = Math.sin(rider.heading), fz = Math.cos(rider.heading), dragged = view.free(), wait = input.busy() ? 700 : 3500;
      view.home(!dragged && now - view.at > wait && Math.abs(rider.speed) > 0.4 ? dt : 0);
      const ease = 1 - Math.exp(-dt * 3.2);
      if (view.turn === null || mode !== seated && mode + seated !== 1) guard.begin(); const other = mode !== seated; seated = mode;
      if (view.turn === null) { view.turn = swing.set(rider.heading + Math.PI); view.x = rider.x; view.z = rider.z; }
      view.turn = swing.step(dt, rider.heading + Math.PI, now - handled > 1500);
      if (mode === 0 || mode === 1) {                             // behind the pod, always: the camera goes round with it, it does not trail after it
        const close = mode === 1, back = close ? (tall ? 5.2 : 4.1) : tall ? 10.5 : 8.2, high = close ? (tall ? 3.4 : 2.5) : tall ? 9 : 4.7, ahead = close ? 1.3 : tall ? 1.5 : 3.2;
        view.far += (Math.hypot(back, high - 0.5) * view.zoom - view.far) * (1 - Math.exp(-dt * 6)); view.lift += (Math.atan2(high - 0.5, back) - view.lift) * ease;
        view.x += (rider.x - view.x) * (1 - Math.exp(-dt * 14)); view.z += (rider.z - view.z) * (1 - Math.exp(-dt * 14));
        const turn = view.turn + view.yaw, pitch = Math.max(0.05, Math.min(1.5, view.lift + view.pitch)), lead = ahead * Math.max(0, Math.cos(view.yaw)), ax = -Math.sin(view.turn), az = -Math.cos(view.turn);
        let cx = view.x + Math.sin(turn) * Math.cos(pitch) * view.far, cz = view.z + Math.cos(turn) * Math.cos(pitch) * view.far, cy = Math.min(R - 2, 0.5 + Math.sin(pitch) * view.far);
        gaze.set(view.x + ax * lead, close ? 0.35 : 0.6, view.z + az * lead); camera.up.set(0, 1, 0); camera.position.set(cx, cy, cz); camera.lookAt(gaze);      // the way it looks is that of the open deck
        const room = Math.sqrt(Math.max(9, R * R - cy * cy)) - 1.6, out = Math.hypot(cx, cz);      // the camera stays under the dome, also when the pod is at the rim
        if (out > room) { cx *= room / out; cz *= room / out; cy += (out - room) * 0.55; }
        const gap = cy < 3.2 ? P3.gap(firm, cx, cz) : 9;
        view.over = (view.over || 0) + ((gap < 0.8 ? Math.max(0, 3.2 - cy) * Math.min(1, (0.8 - gap) / 0.6) : 0) - (view.over || 0)) * ease;      // over what stands in its way, not through it
        hub_[0] = rider.x; hub_[1] = 1.05; hub_[2] = rider.z; seat[0] = cx; seat[1] = cy + view.over; seat[2] = cz; guard.step(dt, hub_, 1, seat);
      } else if (mode === 2) {
        const turn = view.turn + Math.PI + view.yaw;
        camera.up.set(Math.sin(turn), 0, Math.cos(turn));
        const high = Math.max(5, Math.min((tall ? 30 : 21) * view.zoom, Math.sqrt(Math.max(9, R * R - rider.x * rider.x - rider.z * rider.z)) - 1.6));      // above the pod, but under the dome
        if (other) { const flies = guard.clear(rider.x, high, rider.z); seat[0] = flies ? camera.position.x : rider.x; seat[1] = flies ? camera.position.y : high; seat[2] = flies ? camera.position.z : rider.z; }      // where something hangs in between it does not fly up through that, it is there at once
        seat[0] += (rider.x - seat[0]) * ease; seat[1] += (high - seat[1]) * ease; seat[2] += (rider.z - seat[2]) * ease; camera.position.set(seat[0], seat[1], seat[2]);
        guard.step(dt, null, 0); camera.lookAt(camera.position.x, 0, camera.position.z);
      } else {
        if (!dragged) orbit += dt * 0.07;
        const lift = Math.max(0.12, Math.min(1.35, 0.576 + view.pitch)), far = Math.min(R - 1.8, R * 0.954 * view.zoom), turn = orbit + view.yaw;
        camera.up.set(0, 1, 0);
        camera.position.set(Math.cos(turn) * far * Math.cos(lift), Math.max(1.2, far * Math.sin(lift)), Math.sin(turn) * far * Math.cos(lift));      // a slow round under the dome, looking across the whole deck
        guard.step(dt, null, 0); camera.lookAt(-Math.cos(turn) * R * 0.15, 0, -Math.sin(turn) * R * 0.15);
      }
      if (window.SHINE.live && window.SHINE.live.look) { const look = window.SHINE.live.look; camera.up.set(0, 1, 0); camera.position.set(look[0], look[1], look[2]); camera.lookAt(look[3], look[4], look[5]); }      // a check looks at something from where it likes
      kit.draw();

      // The panels: the big number runs to where it should be.
      const dirt = (floor.sum + grains.load) * unit;             // what is in the air has not gone: it counts until it is sucked in
      if (shown < 0) shown = dirt;
      shown += (dirt - shown) * Math.min(1, dt * 7);
      const number = TN.format(Math.max(0, Math.round(shown)));
      if (number !== written) { written = number; o.count(number); }
      if (now - mapped > 200) {
        mapped = now;
        o.hud({ share: Math.max(0, 1 - (floor.sum + grains.load) / full), elapsed: elapsed, meter: ready ? 1 : meter, ready: ready && playing, jam: jam, turbo: now < turbo, tap: tapPower, heat: wild });
        // The map: the dust as it really lies, square by square of the count, with what stands on the deck and all that moves on it.
        const pixels = chartData.data;
        for (let index = 0; index < part.length; index++) {
          const slimy = floor.slime[index], at = index * 4;
          if (slimy > 0.04) { const pool = Math.min(1, Math.max(0, slimy - 1) / 4); pixels[at] = 190 - 168 * pool; pixels[at + 1] = 242 - 79 * pool; pixels[at + 2] = 100 - 26 * pool; pixels[at + 3] = Math.min(255, 110 + slimy * 240); }      // slime: light green where it is thin, deep green where it is a puddle
          else {                                                  // dust: a plain layer is lilac, and a heap shows like heat, from yellow through orange to red for the highest
            const lies = floor.dust[index], high = Math.min(1, Math.max(0, lies - 1) / 9), step = high <= 0 ? 0 : high < 0.25 ? 1 : high < 0.6 ? 2 : 3, part = high <= 0 ? 0 : step === 1 ? high / 0.25 : step === 2 ? (high - 0.25) / 0.35 : (high - 0.6) / 0.4;
            const from = HEAT[Math.max(0, step - 1)], to = HEAT[step];
            pixels[at] = from[0] + (to[0] - from[0]) * part; pixels[at + 1] = from[1] + (to[1] - from[1]) * part; pixels[at + 2] = from[2] + (to[2] - from[2]) * part; pixels[at + 3] = Math.min(lies > 1 ? 255 : 232, lies * 460);
          }
        }
        chartPaint.putImageData(chartData, 0, 0);
        const size = o.map.width, scale = size / (R * 2 + 1);
        map.setTransform(1, 0, 0, 1, 0, 0);
        map.clearRect(0, 0, size, size);
        map.setTransform(scale, 0, 0, scale, size / 2, size / 2);  // from here on in metres: x to the right, z down
        map.save();
        map.beginPath(); map.arc(0, 0, R, 0, TAU); map.clip();
        map.fillStyle = "rgba(9, 11, 38, .88)"; map.fillRect(-R, -R, R * 2, R * 2);
        map.imageSmoothingEnabled = true; map.imageSmoothingQuality = "high";
        map.scale(1, -1); map.drawImage(chart, -side / 2, -side / 2, side, side); map.scale(1, -1);      // the first row of the count is the far side of the deck
        map.fillStyle = "rgba(129, 140, 248, .8)";                 // what stands on the deck
        world.rounds.forEach(function (thing) { map.beginPath(); map.arc(thing.x, thing.z, thing.r, 0, TAU); map.fill(); });
        world.boxes.forEach(function (box) { map.save(); map.translate(box.x, box.z); map.rotate(-box.turn); map.fillRect(-box.hx, -box.hz, box.hx * 2, box.hz * 2); map.restore(); });
        map.fillStyle = "rgba(226, 232, 240, .85)";                // what lies loose
        world.soft.forEach(function (thing) { map.beginPath(); map.arc(thing.x, thing.z, thing.r, 0, TAU); map.fill(); });
        map.restore();
        map.strokeStyle = "rgba(129, 140, 248, .9)"; map.lineWidth = 0.28; map.beginPath(); map.arc(0, 0, R - 0.14, 0, TAU); map.stroke();
        const dot = function (x, z, colour, radius) { map.fillStyle = colour; map.beginPath(); map.arc(x, z, radius, 0, TAU); map.fill(); };
        badges.forEach(function (item) { if (!item.found) dot(item.x, item.z, "#67e8f9", 0.45); });
        drones.concat(crews).forEach(function (item) { dot(item.x, item.z, "#fde047", 0.5); });
        blobs.forEach(function (item) { dot(item.x, item.z, "#a3e635", 0.7); });
        meteors.forEach(function (item) { dot(item.x, item.z, "#fb923c", 0.6); });
        dot(rider.x, rider.z, "rgba(56, 232, 255, .28)", 2.3);    // the pod: a glow, and an arrow as long as the pod that points where it is heading
        map.save(); map.translate(rider.x, rider.z); map.rotate(-rider.heading);
        map.fillStyle = "#ffffff"; map.beginPath(); map.moveTo(0, 1.9); map.lineTo(1.3, -1.25); map.lineTo(0, -0.55); map.lineTo(-1.3, -1.25); map.closePath(); map.fill();
        map.restore();
      }
    }

    setInterval(function () {                                     // every two seconds the server hears how the round stands; a timer, so it also hears it while the window is covered
      if (!playing || waiting || finishing || !state.enabled) { o.session.post("report", {}); return; }
      reports += 1;
      o.session.post("report", { dirt: Math.round((floor.sum + grains.load) * unit), total: TOTAL, elapsed: elapsed, credits: credits, snapshot: reports % 5 === 0 ? floor.pack() : undefined })
        .then(function (answer) { if (!answer.success) o.session.post("seat"); });      // the server was restarted and has forgotten this window: it sits down again
    }, 2000);
    yield* round(state, state.snapshot);
    requestAnimationFrame(frame);
    yield [0.97, "light"];
    window.SHINE.live = { kit: kit, rider: rider, world: world, firm: firm, loose: loose, floor: floor, grains: grains, reach: reach, camera: camera, look: null };      // look: [x, y, z, to x, to y, to z] holds the camera there      // for the checks that drive the pod into everything (tests, the console)
    return {
      event: event,
      /** The loading screen opens: from here on the time runs. */
      open: function () { waiting = false; if (music) music.stop(); music = window.MUSIC(window.SHINE_TUNES[state.deck] || window.SHINE_TUNES.observatory); last = paced = performance.now(); kit.afresh(); carried.splice(0).forEach(event); },
      /** A new shift: a generator for P3.build, like the start. */
      round: function (next) { return round(next, ""); },
      /** The server says how it stands: settings, the best helpers, whether the game is switched on. */
      state: function (next) { const size = state.size, quality = state.quality; state = Object.assign(next, { snapshot: undefined }); playing = next.phase === "play"; return size !== next.size || quality !== next.quality; },
      won: function () { playing = false; if (!music || !music.won()) SFX.sample("shift", { gain: 0.5 }); for (let n = 0; n < 6; n++) setTimeout(function () { sparks.burst((Math.random() - 0.5) * R, 3 + Math.random() * 4, (Math.random() - 0.5) * R, 60, [1, 0.8 + Math.random() * 0.2, 0.3 + Math.random() * 0.5], 9, 1.4, 5); }, n * 420); before = mode; mode = 3; },
      playing: function () { return playing; },
    };
  }
  window.SHINE = Object.assign(window.SHINE || {}, { start: start });      // SHINE.feel is there already (shine_feel.js)
})();
