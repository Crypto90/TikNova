/* Six more decks of Station Shine, built with the makers of static/js/games/shine_decks.js (t): a lagoon, an ice cave, a candy
   kitchen, a zen garden, a music hall and a crystal mine. The same rules hold here: what stands is registered as big as it looks, the start,
   the airlock and the lane along the rim stay free (tests/shine_decks_check.mjs looks after it), and every deck answers when one
   of its sixteen parts comes clean. */
(function () {
  "use strict";
  const TAU = Math.PI * 2;
  const LOOKS = {
    lagoon: { dust: 0xf3dfb4, grain: [1, 0.93, 0.76], hemi: [0xa8f0ff, 0x0d2f4a, 0.62], sun: [0xe8fbff, 2.3], line: 0x3df0e0, warm: 0xff9a78, shell: 0xf4f8ff, accent: 0xff6f61, second: 0x18a7b5, metal: 0x1f4a66, glass: ["#14708c", "#0d4c6c", "#08304c"], dome: 0x5fe0ff, motes: 0xc8fff6, heart: 0x7ff0ff, key: 1.122,
      inks: [["#7dfff0", "#ffd9a0", "#ffffff"], ["#8fe0ff", "#ff9f8a", "#fff4dc"], ["#a0ffd0", "#ffe08a", "#e8ffff"]] },
    ice: { dust: 0xf2f7ff, grain: [1, 1, 1], hemi: [0xcfe4ff, 0x1c2c55, 0.55], sun: [0xe2edff, 2.0], line: 0x7fe0ff, warm: 0xffb066, shell: 0xf0f6ff, accent: 0xff5d73, second: 0x4f8dff, metal: 0x34507f, glass: ["#3a6ab0", "#234a88", "#142f62"], dome: 0x9fd8ff, motes: 0xffffff, heart: 0x9fe4ff, key: 1.26,
      inks: [["#c8f4ff", "#9fb8ff", "#ffffff"], ["#a0f0ff", "#ffd0f0", "#ffffff"], ["#d8e8ff", "#7fd8ff", "#fff0d0"]] },
    candy: { dust: 0xfff2f8, grain: [1, 0.96, 0.98], hemi: [0xffd9ec, 0x4a2038, 0.6], sun: [0xfff0e0, 2.1], line: 0xff7fc0, warm: 0xffd166, shell: 0xfff6ee, accent: 0xff5f9e, second: 0x46cfc0, metal: 0x7a4030, glass: ["#8a3468", "#652453", "#42163c"], dome: 0xffb0d8, motes: 0xfff0f8, heart: 0xff9fd0, key: 1.335,
      inks: [["#ffd1e8", "#8ff0e0", "#fff6c8"], ["#ffe08a", "#ff9fc8", "#ffffff"], ["#a8f0ff", "#ffb0d0", "#fff0b0"]] },
    zen: { dust: 0xeadcbd, grain: [1, 0.95, 0.84], hemi: [0xffdccb, 0x2a2438, 0.56], sun: [0xffcf9c, 2.5], line: 0xffc27a, warm: 0xff7a4a, shell: 0xf4ece0, accent: 0xd8412f, second: 0x4a9a72, metal: 0x35303c, glass: ["#3a4668", "#28304e", "#181c32"], dome: 0xffc0a0, motes: 0xffd0dc, heart: 0xa8d4ff, key: 0.891,
      inks: [["#ffd9a0", "#ffb0b8", "#fff4e0"], ["#ffc27a", "#a8e0c8", "#ffffff"], ["#ffb8a0", "#c0d0ff", "#fff0d8"]] },
    music: { dust: 0xb4c0e8, grain: [0.90, 0.93, 1], hemi: [0xa0b0ff, 0x1a1040, 0.55], sun: [0xffe4f2, 2.2], line: 0x7f95ff, warm: 0xffc24d, shell: 0xf4f4ff, accent: 0xffb020, second: 0x7a4dff, metal: 0x24233f, glass: ["#33378c", "#232668", "#151742"], dome: 0x8fa0ff, motes: 0xd8dcff, heart: 0x8fa4ff, key: 1,
      inks: [["#8fa8ff", "#ffc86a", "#ffffff"], ["#c08fff", "#7fe8ff", "#ffe9b0"], ["#ff9fe0", "#8fb0ff", "#fff2c0"]] },
    mine: { dust: 0x6f6474, grain: [0.70, 0.64, 0.72], hemi: [0xffc890, 0x1e1430, 0.5], sun: [0xffd2a4, 2.1], line: 0xffa648, warm: 0xff6a2a, shell: 0xe0dae2, accent: 0xffb020, second: 0x8f5cff, metal: 0x4a4454, glass: ["#5c3524", "#40241e", "#271518"], dome: 0xff9a60, motes: 0xffc890, heart: 0xb98aff, key: 0.749,
      inks: [["#ffb84a", "#c08fff", "#ffe9c0"], ["#ff8a4a", "#6fe8ff", "#ffe0a0"], ["#ffd36b", "#ff7ab0", "#ffffff"]] },
  };

  function build(t) {
    const THREE = t.THREE, R = t.R, HEART = t.HEART, put = t.put, block = t.block, turned = t.turned, solid = t.solid, at = t.at, beside = t.beside, firmly = t.firmly, place = t.place, glows = t.glows, airy = t.airy, look = t.look;
    const SHELL = look.shell, METAL = look.metal, ACCENT = look.accent, SECOND = look.second, LINE = look.line, WARM = look.warm, joint = new THREE.Object3D();
    const cool = function (colour, opacity, glow) { return new THREE.MeshStandardMaterial({ color: colour, roughness: 0.06, metalness: 0.1, transparent: true, opacity: opacity, emissive: colour, emissiveIntensity: glow || 0, depthWrite: false }); };
    /** Small things that fall slowly through the whole dome and sway as they do: snow, petals. The graphics card moves them by itself. */
    const flurry = function (colour, count, size, fall, sway) {
      const many = Math.round(count * 1.55), shape = new THREE.BufferGeometry(), spots = new Float32Array(many * 3), chance = new Float32Array(many);      // sown in a square, so that the wind may carry them round; what is in its corners is not drawn
      for (let n = 0; n < many; n++) { const roll = n < count ? t.roll : Math.random; spots.set([(roll() * 2 - 1) * R, roll() * 10, (roll() * 2 - 1) * R], n * 3); chance[n] = roll(); }
      shape.setAttribute("position", new THREE.BufferAttribute(spots, 3)); shape.setAttribute("chance", new THREE.BufferAttribute(chance, 1));
      const flakes = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, tint: { value: new THREE.Color(colour) }, size: { value: size }, wind: { value: new THREE.Vector2() } }, transparent: true, depthWrite: false,
        vertexShader: "attribute float chance; uniform float time; uniform float size; uniform vec2 wind; varying float vChance; varying float vTurn; void main() { float t = time * " + fall.toFixed(2) + " * (0.7 + 0.6 * chance); vec3 p = position; p.y = mod(p.y - t, 10.0); p.x += " + sway.toFixed(2) + " * sin(time * (0.5 + chance) + chance * 40.0) + wind.x; p.z += " + sway.toFixed(2) + " * cos(time * (0.4 + chance) + chance * 70.0) + wind.y; p.xz = mod(p.xz + " + R.toFixed(2) + ", " + (2 * R).toFixed(2) + ") - " + R.toFixed(2) + "; vChance = chance; vTurn = time * (0.6 + chance) + chance * 30.0; vec4 eye = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * eye; gl_PointSize = size * (0.6 + 0.8 * chance) * 620.0 / max(1.0, -eye.z); if (length(p.xz) > " + (R - 1.2).toFixed(2) + ") gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }",
        fragmentShader: "uniform vec3 tint; varying float vChance; varying float vTurn; void main() { vec2 p = gl_PointCoord - 0.5; p = mat2(cos(vTurn), -sin(vTurn), sin(vTurn), cos(vTurn)) * p; p.y *= 1.0 + 0.9 * abs(sin(vTurn * 0.7)); float soft = smoothstep(0.5, 0.28, length(p)); if (soft < 0.05) discard; gl_FragColor = vec4(tint * (0.75 + 0.35 * vChance), soft * 0.85); #include <colorspace_fragment>\n }".replace(" #include", "\n#include") });
      const points = new THREE.Points(shape, flakes); points.frustumCulled = false; points.renderOrder = 6; place.add(points);
      t.move(function (now, dt, seconds, game) { const blown = flakes.uniforms.wind.value; flakes.uniforms.time.value = seconds % 5000; blown.x = (blown.x + game.wind.x * dt * 0.4) % (2 * R); blown.y = (blown.y + game.wind.z * dt * 0.4) % (2 * R); });
    };
    /** A gate: two posts the pod fits between, and what goes across above it. Returns the group (x is across the way) for the game to build on. */
    const gate = function (turn, far, across, half, post) {
      const spot = at(turn, far), group = new THREE.Group(), angle = -turn + (across ? Math.PI / 2 : 0);
      group.position.set(spot.x, 0, spot.z); group.rotation.y = angle;
      t.still().add(group);
      [-1, 1].forEach(function (way) { firmly(spot.x + Math.cos(angle) * half * way, spot.z - Math.sin(angle) * half * way, post); });
      return group;
    };
    /** Pointed crystals that grow out of one place. */
    const crystalShape = (function () { const shape = new THREE.LatheGeometry([[0, 0], [0.9, 0], [1, 0.12], [0.82, 0.74], [0, 1]].map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 6).toNonIndexed(); shape.computeVertexNormals(); return shape; })();
    const crystals = function (parent, x, y, z, count, tall, wide, material, lean) {
      for (let n = 0; n < count; n++) {
        const turn = n * 2.4 + x, out = n ? 0.2 + 0.5 * t.roll() : 0, one = put(parent, crystalShape, Array.isArray(material) ? material[n % material.length] : material, x + Math.cos(turn) * out * wide * 2, y, z + Math.sin(turn) * out * wide * 2), high = tall * (n ? 0.42 + 0.4 * t.roll() : 1), thick = wide * (n ? 0.5 + 0.35 * t.roll() : 0.8);
        one.scale.set(thick * 0.55, high, thick * 0.55); one.rotation.set(Math.sin(turn) * out * lean, turn, -Math.cos(turn) * out * lean);
      }
    };
    const rock = function (size, seed) {                          // a boulder: a round thing with dents
      const shape = new THREE.SphereGeometry(size, 40, 26), spots = shape.attributes.position, p = new THREE.Vector3();
      for (let n = 0; n < spots.count; n++) { p.fromBufferAttribute(spots, n); const q = p.clone().multiplyScalar(2.1 / size); p.multiplyScalar(1 + 0.11 * Math.sin(q.x * 1.7 + seed) * Math.cos(q.z * 1.9 - seed) + 0.07 * Math.sin(q.y * 2.6 + seed * 2)); spots.setXYZ(n, p.x, p.y, p.z); }
      shape.computeVertexNormals();
      return shape;
    };

    return {
      /** The lagoon: the heart is the pearl in a giant shell that opens the cleaner the deck gets. Fish swim in a ring of glass under the dome,
          jellyfish drift, corals light up one by one, and beach balls lie about in the sand. */
      lagoon: function () {
        const frill = function (points, ribs, much) {             // a lathe with ribs, like a scallop
          const shape = turned(points, 216), spots = shape.attributes.position;
          for (let n = 0; n < spots.count; n++) { const x = spots.getX(n), z = spots.getZ(n), far = Math.hypot(x, z), wave = Math.pow(Math.abs(Math.cos(Math.atan2(z, x) * ribs / 2)), 0.8) * 2 - 1.2, k = far / 2.1; spots.setXYZ(n, x * (1 + much * 0.5 * wave * k), spots.getY(n) + much * wave * k * k, z * (1 + much * 0.5 * wave * k)); }
          shape.computeVertexNormals();
          return shape;
        };
        const nacre = new THREE.MeshStandardMaterial({ color: 0x9c6f7c, roughness: 0.5, metalness: 0, side: THREE.DoubleSide })      /* deeper than it looks: the heart's lamp is right inside it */, bowl = [[0, 0], [0.6, 0.04], [1.2, 0.2], [1.75, 0.52], [2.1, 1.0]];
        put(t.still(), rock(1.5, 3), METAL, 0, 0.1, 0).scale.set(1.25, 0.62, 1.25);
        put(t.still(), frill(bowl, 18, 0.13), nacre, 0, 0.92, 0);
        put(t.still(), new THREE.TorusGeometry(1.62, 0.04, 8, 64), LINE, 0, 0.16, 0, false).rotation.x = Math.PI / 2;
        const lid = new THREE.Group(), top = put(lid, frill(bowl.map(function (p) { return [p[0], p[1] * 1.25]; }), 18, 0.13), nacre, 0, 1.2, 1.95); top.rotation.x = Math.PI; lid.position.set(0, 1.9, -1.95); place.add(lid);
        firmly(0, 0, 2.2);
        const hinge = P3.Spring(16, 5);
        // The ring of glass under the dome, and the fish in it.
        const ringFar = R * 0.70, ringHigh = 7.0;
        put(place, new THREE.TorusGeometry(ringFar, 1.05, 20, 120), new THREE.ShaderMaterial({ uniforms: { time: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: "varying vec3 vN; varying vec3 vP; void main() { vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * p; }", fragmentShader: "varying vec3 vN; varying vec3 vP; void main() { float edge = max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vP)))); gl_FragColor = vec4(mix(vec3(0.05, 0.36, 0.48), vec3(0.62, 0.98, 1.0), pow(edge, 2.5)), 0.07 + 0.42 * pow(edge, 3.0)); }" }), 0, ringHigh, 0, false).rotation.x = Math.PI / 2;
        for (let n = 0; n < 16; n++) { const turn = n / 16 * TAU, spot = at(turn, ringFar), hoop = put(t.still(), new THREE.TorusGeometry(1.09, 0.05, 8, 36), n % 4 ? METAL : ACCENT, spot.x, ringHigh, spot.z, false); hoop.rotation.y = -turn; }
        const fishShape = (function () { const group = new THREE.Group(); put(group, new THREE.SphereGeometry(0.2, 14, 10), SHELL, 0, 0, 0).scale.set(0.42, 0.72, 1.25); const tail = put(group, new THREE.ConeGeometry(0.15, 0.2, 4), SHELL, 0, 0, -0.31); tail.scale.set(0.25, 1, 1); tail.rotation.x = Math.PI / 2; const fin = put(group, new THREE.ConeGeometry(0.09, 0.16, 4), SHELL, 0, 0.17, -0.03); fin.scale.set(0.25, 1, 1); fin.rotation.x = -0.5; P3.weld(THREE, group); return group.children[0].geometry; })();
        const many = 54, fish = new THREE.InstancedMesh(fishShape, solid(0xffffff, 0.35, 0.1, 0x222222, 0.6), many), swim = [];
        for (let n = 0; n < many; n++) { const school = n % 3; swim.push({ turn: school * 2.1 + t.roll() * 1.3, out: (t.roll() - 0.5) * 1.15, high: (t.roll() - 0.5) * 1.1, pace: 0.10 + school * 0.03 + t.roll() * 0.02, way: school === 1 ? -1 : 1, size: 0.75 + t.roll() * 0.8 }); fish.setColorAt(n, new THREE.Color([0xff8a3d, 0xffd23d, 0x5fd8ff][school]).offsetHSL((t.roll() - 0.5) * 0.05, 0, (t.roll() - 0.5) * 0.12)); }
        fish.frustumCulled = false; place.add(fish);
        const jellies = [0, 1, 2, 3, 4, 5].map(function (n) {     // lamps that drift through the room, well above the pod
          const group = new THREE.Group(), tint = [0xff9fe0, 0x8fe8ff, 0xffd08a][n % 3], bell = put(group, turned([[0.62, 0], [0.66, 0.1], [0.56, 0.36], [0.32, 0.56], [0, 0.63]], 32), cool(tint, 0.42, 0.8), 0, 0, 0, false), arms = [];
          bell.material.side = THREE.DoubleSide; put(group, new THREE.SphereGeometry(0.2, 16, 12), glows(tint, 1.2), 0, 0.26, 0, false);
          for (let k = 0; k < 7; k++) { const arm = put(group, new THREE.CylinderGeometry(0.018, 0.006, 1.3, 5).translate(0, -0.65, 0), glows(tint, 0.9), Math.cos(k * 0.9) * 0.36, 0.04, Math.sin(k * 0.9) * 0.36, false); arms.push(arm); }
          place.add(group);
          return { group: group, bell: bell, arms: arms, turn: n * 1.05, far: (0.36 + (n % 3) * 0.17) * R, high: 3.4 + (n % 2) * 0.9 };
        });
        const tube = turned([[0, 0], [0.13, 0], [0.11, 0.5], [0.15, 0.92], [0.19, 1], [0.15, 0.97], [0.09, 0.9], [0, 0.88]], 16), reef = [0xff6f8f, 0xff9a4d, 0xb07cff, 0x4de0c0], corals = [[0.02, 0.6], [0.52, 0.72], [1.66, 0.62], [2.12, 0.42], [2.62, 0.72], [3.5, 0.44], [4.12, 0.68], [5.28, 0.66], [5.72, 0.42]];
        corals.forEach(function (spec, n) {
          const spot = beside(spec[0], spec[1] * R, 0.95), tint = reef[n % 4], live = solid(tint, 0.5, 0, tint, 0.12);
          put(t.still(), rock(0.72, n), METAL, spot.x, 0.05, spot.z).scale.set(1.2, 0.55, 1.2);
          for (let k = 0; k < 9; k++) { const turn = k * 2.4, out = 0.12 + 0.055 * k, one = put(t.still(), tube, live, spot.x + Math.cos(turn) * out, 0.22, spot.z + Math.sin(turn) * out); one.scale.set(1, 0.7 + t.roll() * 1.3, 1); one.rotation.set(Math.sin(turn) * out * 0.7, 0, -Math.cos(turn) * out * 0.7); }
          firmly(spot.x, spot.z, 0.9); t.wakes(spec[0], live, 0.12, 0.95, n);
        });
        const arch = gate(3.0, R * 0.62, true, 2.45, 0.72); put(arch, new THREE.TorusGeometry(2.45, 0.62, 12, 40, Math.PI), METAL, 0, 0.15, 0).scale.set(1, 1.15, 1); [-1, 1].forEach(function (way) { put(arch, rock(0.75, way + 4), METAL, way * 2.45, 0.1, 0).scale.set(1, 0.7, 1); });
        const stripes = [ACCENT, SHELL, solid(0xffd23d, 0.3), SHELL, SECOND, SHELL].map(function (material, n) { return [new THREE.SphereGeometry(0.55, 8, 20, n / 6 * TAU, TAU / 6), material]; });
        [[0.3, 0.42], [1.7, 0.34], [2.5, 0.52], [3.25, 0.30], [4.35, 0.46], [5.0, 0.36], [5.95, 0.62]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); t.loosely(stripes, spot.x, 0.55, spot.z, n, { ball: 0.55, mass: 0.6, sound: "pop-", damp: 0.16 }); });
        [0, 1, 2, 3, 4].forEach(function (n) { const spot = at(3.55 + n * 0.21, R * 0.3 + (n % 2) * 0.55); t.glassBall(spot.x, spot.z, [0xffc8e0, 0xc8f4ff, 0xfff0c0][n % 3], 0.36); });
        t.crate(at(5.28, R * 0.52).x, 0.41, at(5.28, R * 0.52).z, 0.5, 1.0, ACCENT); t.helperBot(at(4.0, R * 0.52).x, at(4.0, R * 0.52).z, 2.2, 0); t.helperBot(at(0.42, R * 0.50).x, at(0.42, R * 0.50).z, 4.4, 1);
        [[2.6, 0.55], [0.1, 0.5], [4.1, 0.55], [5.6, 0.55]].forEach(function (spec) { const spot = at(spec[0], spec[1] * R); t.corner(spot.x, spot.z, 0x8ff0ff); });
        const foam = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 10, 8), cool(0xdffcff, 0.4, 0.25), 60); foam.frustumCulled = false; place.add(foam);
        const rising = Array.from({ length: 60 }, function (_none, n) { const from = corals[n % corals.length], spot = beside(from[0], from[1] * R, 0.95); return { x: spot.x + (t.roll() - 0.5) * 0.7, z: spot.z + (t.roll() - 0.5) * 0.7, off: t.roll(), pace: 0.09 + t.roll() * 0.07, size: 0.5 + t.roll() * 1.3 }; });
        t.move(function (now, dt, seconds, game) {
          lid.rotation.x = -hinge.step(0.42 + 0.72 * game.share + 0.25 * game.beat + 0.05 * Math.sin(seconds * 0.8), dt);
          swim.forEach(function (one, n) {
            one.turn += dt * one.pace * one.way * (1 + 3 * game.wild);
            const far = ringFar + one.out * 0.62 + 0.10 * Math.sin(seconds * 1.3 + n), high = ringHigh + one.high * 0.62 + 0.10 * Math.sin(seconds * 0.9 + n * 2);
            joint.position.set(Math.cos(one.turn) * far, high, Math.sin(one.turn) * far); joint.rotation.set(0, (one.way > 0 ? 0 : Math.PI) - one.turn + 0.28 * Math.sin(seconds * 7 + n), 0); joint.scale.setScalar(one.size); joint.updateMatrix(); fish.setMatrixAt(n, joint.matrix);
          });
          fish.instanceMatrix.needsUpdate = true;
          jellies.forEach(function (one, n) {                     // each beat of the bell pushes it up a little, then it sinks
            const beat = Math.sin(seconds * 1.5 + n), turn = one.turn + seconds * 0.045 * (n % 2 ? 1 : -1);
            one.group.position.set(Math.cos(turn) * one.far, one.high - 0.35 * Math.sin(seconds * 1.5 + n - 0.9) + 0.4 * Math.sin(seconds * 0.23 + n * 2), Math.sin(turn) * one.far); one.bell.scale.set(1 + 0.10 * beat, 1 - 0.13 * beat, 1 + 0.10 * beat);
            one.arms.forEach(function (arm, k) { arm.rotation.x = 0.16 * Math.sin(seconds * 1.5 + n - 1.2 - k * 0.5) - game.wind.z * 0.05; arm.rotation.z = 0.16 * Math.cos(seconds * 1.3 + n + k * 0.8) + game.wind.x * 0.05; });
          });
          rising.forEach(function (one, n) { const part = (one.off + seconds * one.pace) % 1; joint.position.set(one.x + 0.12 * Math.sin(seconds * 2 + n), 0.8 + part * 4.6, one.z + 0.12 * Math.cos(seconds * 1.7 + n)); joint.rotation.set(0, 0, 0); joint.scale.setScalar(one.size * Math.min(1, part * 8) * (part > 0.96 ? 1.5 : 1)); joint.updateMatrix(); foam.setMatrixAt(n, joint.matrix); });
          foam.instanceMatrix.needsUpdate = true;
        });
      },

      /** The ice cave: the heart hangs in a crown of ice, northern lights move under the dome, snow falls. Crystals begin to shine, penguins hop,
          snowmen wait to be bowled over, and curling stones glide for ever on the clean deck. */
      ice: function () {
        const ice = new THREE.MeshStandardMaterial({ color: 0xbfe8ff, roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.62, emissive: 0x3f9fe0, emissiveIntensity: 0.35 }), snow = solid(0xf8fbff, 0.85);
        t.pedestal(2.0);
        for (let n = 0; n < 13; n++) { const turn = n / 13 * TAU, high = 1.9 + (n * 5 % 4) * 0.42, one = put(t.still(), crystalShape, ice, Math.cos(turn) * 1.5, 0.35, Math.sin(turn) * 1.5); one.scale.set(0.34, high, 0.34); one.rotation.set(Math.sin(turn) * 0.34, turn, -Math.cos(turn) * 0.34); }
        const aurora = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, wild: { value: 0 }, much: { value: 0.4 }, unrest: { value: P3.unrest(THREE) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          vertexShader: "uniform float time; varying vec2 vAt; void main() { vAt = uv; vec3 p = position; float turn = atan(p.z, p.x); float out_ = 1.0 + 0.10 * sin(turn * 3.0 + time * 0.13) + 0.06 * sin(turn * 7.0 - time * 0.21); p.x *= out_; p.z *= out_; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }",
          fragmentShader: "uniform float time; uniform float wild; uniform float much; uniform sampler2D unrest; varying vec2 vAt; void main() { float fold = texture2D(unrest, vec2(vAt.x * 0.9 + time * 0.004, time * 0.006)).r; float ray = texture2D(unrest, vec2(vAt.x * 5.0 + fold * 0.6, time * 0.012)).r; float light = smoothstep(0.35, 0.8, fold) * (0.35 + 0.9 * ray); float fade = pow(1.0 - vAt.y, 1.7) * smoothstep(0.0, 0.10, vAt.y); vec3 tint = mix(vec3(0.15, 1.0, 0.62), mix(vec3(0.35, 0.45, 1.0), vec3(1.0, 0.3, 0.7), wild), smoothstep(0.05, 0.75, vAt.y + 0.25 * fold)); gl_FragColor = vec4(tint * light * fade * much, 1.0); }" });
        [[0.66, 5.2, 5.5], [0.50, 6.4, 5]].forEach(function (spec) { put(place, new THREE.CylinderGeometry(R * spec[0], R * spec[0], spec[2], 140, 1, true), aurora, 0, spec[1] + spec[2] / 2, 0, false).renderOrder = 6; });
        [[0.06, 0.66], [0.6, 0.50], [1.72, 0.66], [2.35, 0.46], [2.95, 0.72], [3.62, 0.48], [4.18, 0.74], [5.12, 0.78], [5.8, 0.40]].forEach(function (spec, n) {
          const spot = beside(spec[0], spec[1] * R, 0.95), tint = [0x4fc8ff, 0x9f8fff, 0x5fffd8][n % 3], live = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.08, metalness: 0.2, emissive: tint, emissiveIntensity: 0.12 });
          crystals(t.still(), spot.x, 0, spot.z, 8, 2.3 + (n % 3) * 0.5, 0.62, live, 1.0); put(t.still(), new THREE.SphereGeometry(0.95, 24, 12, 0, TAU, 0, Math.PI / 2), snow, spot.x, 0, spot.z).scale.y = 0.26;
          firmly(spot.x, spot.z, 0.95); t.wakes(spec[0], live, 0.12, 1.0, n);
        });
        [[2.62, 0.62], [5.5, 0.72]].forEach(function (spec, n) {      // igloos, with their doors to the middle
          const spot = beside(spec[0], spec[1] * R, 1.75), group = new THREE.Group(); group.position.set(spot.x, 0, spot.z); group.rotation.y = Math.atan2(-spot.x, -spot.z);
          put(group, new THREE.SphereGeometry(1.65, 36, 18, 0, TAU, 0, Math.PI / 2), snow, 0, 0, 0); [0.42, 0.82, 1.16].forEach(function (high) { put(group, new THREE.TorusGeometry(Math.sqrt(1.65 * 1.65 - high * high) + 0.005, 0.018, 5, 48), look.second, 0, high, 0, false).rotation.x = Math.PI / 2; });
          put(group, new THREE.CylinderGeometry(0.62, 0.62, 0.9, 28, 1, false, -Math.PI / 2, Math.PI), snow, 0, 0, 1.62).rotation.set(-Math.PI / 2, 0, 0); const door = put(group, new THREE.CircleGeometry(0.48, 24, 0, Math.PI), WARM, 0, 0.02, 2.085, false); door.scale.y = 1.05;
          t.still().add(group); firmly(spot.x, spot.z, 1.7); const mouth = [spot.x + Math.sin(group.rotation.y) * 1.62, spot.z + Math.cos(group.rotation.y) * 1.62]; firmly(mouth[0], mouth[1], 0.66); t.corner(mouth[0] * 0.92, mouth[1] * 0.92, 0xffc080);
          if (n) t.helperBot(at(spec[0] + 0.3, spec[1] * R * 0.74).x, at(spec[0] + 0.3, spec[1] * R * 0.74).z, 1, 1, "penguin");
        });
        [[2.05, 0.60, 0.4], [2.18, 0.70, 0.9], [4.58, 0.36, 5.5], [3.3, 0.62, 1.7]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); t.helperBot(spot.x, spot.z, spec[2], n, "penguin"); });
        const coal = solid(0x16181f, 0.7), carrot = solid(0xff8a2a, 0.6), sizes = [0.52, 0.38, 0.27];
        [[0.32, 0.36], [3.05, 0.36], [4.95, 0.42], [6.0, 0.62], [1.95, 0.44]].forEach(function (spec, n) {      // snowmen: three snowballs on top of each other, and nothing holds them
          const spot = at(spec[0], spec[1] * R), facing = Math.atan2(-spot.x, -spot.z); let high = 0;
          sizes.forEach(function (size, k) {
            const parts = [[new THREE.SphereGeometry(size, 26, 18), snow]];
            if (k === 1) parts.push([new THREE.TorusGeometry(0.24, 0.07, 8, 24), [ACCENT, SECOND][n % 2], 0.31, Math.PI / 2]);
            if (k === 2) { parts.push([new THREE.ConeGeometry(0.05, 0.26, 10).translate(0, 0.36, 0), carrot, 0, Math.PI / 2], [new THREE.CylinderGeometry(0.17, 0.19, 0.26, 20).translate(0, 0.32, 0), coal], [new THREE.CylinderGeometry(0.29, 0.29, 0.03, 24).translate(0, 0.2, 0), coal]); [-0.1, 0.1].forEach(function (x) { parts.push([new THREE.SphereGeometry(0.034, 10, 8).translate(x, 0.09, 0.235), coal]); }); }
            high += size; t.loosely(parts, spot.x, high, spot.z, facing, { ball: size, mass: 9 * size * size, sound: "pop-", damp: 0.34 }); high += size - 0.012;
          });
        });
        const stone = turned([[0, -0.14], [0.3, -0.14], [0.38, -0.07], [0.38, 0.05], [0.3, 0.13], [0, 0.13]], 32), grip = new THREE.CapsuleGeometry(0.035, 0.24, 4, 10).rotateZ(Math.PI / 2).translate(0, 0.27, 0), stem = new THREE.CylinderGeometry(0.04, 0.05, 0.14, 12).translate(0, 0.19, 0), granite = solid(0x8d99ad, 0.35, 0.1);
        for (let n = 0; n < 8; n++) { const spot = at(3.85 + (n % 4) * 2.5 / R, R * 0.32 + Math.floor(n / 4) * 1.05); t.loosely([[stone, granite], [grip, n % 2 ? ACCENT : SECOND], [stem, n % 2 ? ACCENT : SECOND]], spot.x, 0.142, spot.z, n, { drum: [0.38, 0.28], mass: 3.4, sound: "bump-", damp: 0.015 }); }
        for (let n = 0; n < 10; n++) { const spot = at(5.02 + (n % 5) * 1.0 / R, R * 0.52 + Math.floor(n / 5) * 0.62); t.loosely([[block(0.5, 0.5, 0.5, 0.05), cool(0xbfe8ff, 0.72, 0.12)]], spot.x, 0.25, spot.z, n, { box: [0.25, 0.25, 0.25], mass: 1.5, sound: "glass-", damp: 0.03 }); }      // blocks of ice
        flurry(0xffffff, 700, 0.075, 0.55, 0.35);
        t.move(function (now, dt, seconds, game) { aurora.uniforms.time.value = seconds; aurora.uniforms.wild.value = game.wild; aurora.uniforms.much.value = 0.30 + 0.45 * game.share + 0.5 * game.wild; });
      },

      /** The candy kitchen: a cake with sixteen candles, one for every part of the deck: each is lit when its part is clean. Lollies turn, cupcakes
          stand about, doughnuts are stacked, sugar lies everywhere. */
      candy: function () {
        const cream = solid(0xfffaf2, 0.4), pink = solid(0xff9cc6, 0.42), brown = solid(0x7b452d, 0.5), biscuit = solid(0xe3ab6b, 0.75), red = solid(0xe32b4a, 0.12, 0.1), mint = solid(0x8df0dc, 0.4), lemon = solid(0xffe27a, 0.4), lilac = solid(0xc9a8ff, 0.4), sweets = [pink, mint, lemon, lilac, solid(0xff8a5c, 0.4), solid(0x7cc8ff, 0.4)];
        const drip = function (far, high, count, long, material) {      // icing that has run down over the edge
          put(t.still(), new THREE.TorusGeometry(far, 0.09, 10, 72), material, 0, high, 0).rotation.x = Math.PI / 2;
          for (let n = 0; n < count; n++) { const turn = n / count * TAU, deep = long * (0.45 + 0.55 * Math.abs(Math.sin(n * 2.3))); put(t.still(), new THREE.CapsuleGeometry(0.075, deep, 4, 10), material, Math.cos(turn) * (far + 0.02), high - deep / 2, Math.sin(turn) * (far + 0.02)); }
        };
        put(t.still(), turned([[0, 0], [2.29, 0], [2.36, 0.06], [2.29, 0.13], [0, 0.13]], 64), SHELL, 0, 0, 0); put(t.still(), new THREE.TorusGeometry(2.32, 0.03, 8, 80), LINE, 0, 0.07, 0, false).rotation.x = Math.PI / 2;
        [[2.0, 0.13, 0.72, biscuit, pink, 26], [1.42, 0.72, 1.16, cream, brown, 20], [0.92, 1.16, 1.5, biscuit, pink, 14]].forEach(function (tier) { put(t.still(), new THREE.CylinderGeometry(tier[0], tier[0], tier[2] - tier[1], 56), tier[3], 0, (tier[1] + tier[2]) / 2, 0); put(t.still(), new THREE.CylinderGeometry(tier[0], tier[0], 0.05, 56), tier[4], 0, tier[2] + 0.005, 0); drip(tier[0], tier[2] - 0.02, tier[5], 0.26, tier[4]); });
        for (let n = 0; n < 12; n++) { const spot = at(n / 12 * TAU, 1.18); put(t.still(), new THREE.SphereGeometry(0.12, 16, 12), n % 2 ? red : cream, spot.x, 1.25, spot.z); }
        firmly(0, 0, 2.37);
        const flames = [];                                        // the candles: one for every part of the deck, on the edge of the cake where that part begins
        const flameShape = turned([[0, 0], [0.055, 0.05], [0.065, 0.11], [0.03, 0.22], [0, 0.31]], 12);
        for (let n = 0; n < 16; n++) {
          const spot = at((n + 0.5) / 16 * TAU + 0.196, 1.76), tint = sweets[n % 6];
          put(t.still(), new THREE.CylinderGeometry(0.055, 0.055, 0.5, 12), tint, spot.x, 0.99, spot.z); [0.12, 0.28, 0.42].forEach(function (high) { put(t.still(), new THREE.TorusGeometry(0.057, 0.014, 5, 14), cream, spot.x, 0.74 + high, spot.z, false).rotation.set(Math.PI / 2, 0.4, 0); });
          const flame = put(place, flameShape, glows(0xffc452, 2.0), spot.x, 1.26, spot.z, false); flame.visible = false; flames.push({ mesh: flame, size: P3.Spring(80, 8), on: 0 });
        }
        t.slice(function (n, clean) { flames[n].on = clean ? 1 : 0; });
        const swirl = [["#ff5f9e", "#fff6f0"], ["#46cfc0", "#fffbe0"], ["#ffb52e", "#ff5f6d"], ["#8f6bff", "#ffe0f4"]].map(function (pair) {
          return new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0.05, map: t.texture(t.paint(256, 256, function (g, w) { g.fillStyle = pair[1]; g.fillRect(0, 0, w, w); g.strokeStyle = pair[0]; g.lineWidth = 15; for (let arm = 0; arm < 3; arm++) { g.beginPath(); for (let k = 0; k <= 70; k++) { const far = k / 70 * w * 0.52, turn = k * 0.16 + arm * 2.094; if (k) g.lineTo(w / 2 + Math.cos(turn) * far, w / 2 + Math.sin(turn) * far); else g.moveTo(w / 2, w / 2); } g.stroke(); } })) });
        });
        const lollies = [[0.05, 0.62], [1.68, 0.70], [2.3, 0.50], [3.05, 0.72], [3.6, 0.42], [4.15, 0.66], [5.2, 0.44], [5.5, 0.72], [0.58, 0.76]].map(function (spec, n) {
          const spot = beside(spec[0], spec[1] * R, 0.4), high = 2.3 + (n % 3) * 0.5, disc = put(place, new THREE.CylinderGeometry(0.85, 0.85, 0.2, 44), swirl[n % 4], spot.x, high, spot.z), rim = put(disc, new THREE.TorusGeometry(0.85, 0.1, 10, 48), sweets[n % 6], 0, 0, 0); rim.rotation.x = Math.PI / 2;
          put(t.still(), new THREE.CylinderGeometry(0.06, 0.06, high, 12), cream, spot.x, high / 2, spot.z); put(t.still(), new THREE.SphereGeometry(0.4, 26, 14, 0, TAU, 0, Math.PI / 2), sweets[(n + 2) % 6], spot.x, 0, spot.z).scale.y = 0.6;
          firmly(spot.x, spot.z, 0.4);
          return { disc: disc, turn: Math.atan2(-spot.x, -spot.z) };
        });
        const cone = (function () { const shape = turned([[0, 0], [0.5, 0], [0.72, 0.6], [0, 0.6]], 48), spots = shape.attributes.position; for (let n = 0; n < spots.count; n++) { const x = spots.getX(n), z = spots.getZ(n), wave = 1 + 0.05 * Math.cos(Math.atan2(z, x) * 24); spots.setXYZ(n, x * wave, spots.getY(n), z * wave); } shape.computeVertexNormals(); return shape; })();
        [[0.42, 0.52], [2.65, 0.66], [3.95, 0.46], [5.0, 0.68], [5.92, 0.42], [2.0, 0.76]].forEach(function (spec, n) {      // cupcakes
          const spot = beside(spec[0], spec[1] * R, 0.95), top = [pink, cream, mint, lilac, lemon][n % 5];
          put(t.still(), cone, [ACCENT, SECOND, brown][n % 3], spot.x, 0, spot.z).scale.set(1.2, 1.25, 1.2);
          [[0.68, 0.3, 0.84], [0.52, 0.27, 1.12], [0.34, 0.22, 1.38], [0.16, 0.17, 1.58]].forEach(function (ring) { put(t.still(), new THREE.TorusGeometry(ring[0], ring[1], 14, 40), top, spot.x, ring[2], spot.z).rotation.x = Math.PI / 2; }); put(t.still(), new THREE.SphereGeometry(0.2, 20, 14), red, spot.x, 1.84, spot.z);
          for (let k = 0; k < 16; k++) { const turn = k * 2.4, far = 0.36 + 0.034 * k, one = put(t.still(), new THREE.CapsuleGeometry(0.025, 0.08, 3, 6), sweets[k % 6], spot.x + Math.cos(turn) * far, 1.62 - far * 0.62, spot.z + Math.sin(turn) * far, false); one.rotation.set(k, k * 2, 1.2); }
          firmly(spot.x, spot.z, 0.95);
        });
        const cane = t.texture(t.paint(64, 64, function (g) { g.fillStyle = "#fffaf4"; g.fillRect(0, 0, 64, 64); g.fillStyle = "#ea2f4c"; g.beginPath(); g.moveTo(0, 0); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(64, 64); g.closePath(); g.moveTo(0, 32); g.lineTo(32, 64); g.lineTo(0, 64); g.closePath(); g.fill(); })); if (cane) { cane.wrapS = cane.wrapT = THREE.RepeatWrapping; cane.repeat.set(16, 2); }
        const striped = new THREE.MeshStandardMaterial({ map: cane, roughness: 0.18 });
        [[2.95, 0.5, true], [4.55, 0.55, false], [0.0, 0.42, true]].forEach(function (spec) { const arch = gate(spec[0], spec[1] * R, spec[2], 2.0, 0.22); put(arch, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-2, 0], [-2, 1.2], [-1.96, 2.2], [-1.2, 3.1], [0, 3.4], [1.2, 3.1], [1.96, 2.2], [2, 1.2], [2, 0]].map(function (p) { return new THREE.Vector3(p[0], p[1], 0); })), 60, 0.17, 14), striped, 0, 0, 0); });
        const dough = new THREE.TorusGeometry(0.34, 0.19, 14, 36).rotateX(Math.PI / 2), icing = new THREE.TorusGeometry(0.34, 0.196, 14, 36).rotateX(Math.PI / 2).scale(1, 0.86, 1).translate(0, 0.045, 0);
        [[2.5, 0.38], [3.35, 0.55], [5.65, 0.56], [1.75, 0.44]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); for (let k = 0; k < 5; k++) t.loosely([[dough, biscuit], [icing, [pink, brown, cream, lilac, mint][(k + n) % 5]]], spot.x, 0.19 + k * 0.383, spot.z, k, { drum: [0.52, 0.38], mass: 1.1, sound: "pop-", damp: 0.3 }); });
        const half = turned([[0, 0], [0.3, 0], [0.36, 0.05], [0.33, 0.13], [0.2, 0.18], [0, 0.19]], 28), filling = new THREE.CylinderGeometry(0.31, 0.31, 0.08, 28), macaron = at(4.35, R * 0.36);
        [4, 3, 2, 1].forEach(function (row, level) { for (let n = 0; n < row; n++) { const off = (n - (row - 1) / 2) * 0.76, tint = sweets[(n + level) % 6]; t.loosely([[half, tint, 0.035], [half, tint, -0.035, Math.PI], [filling, cream]], macaron.x - Math.sin(4.35) * off, 0.23 + level * 0.455, macaron.z + Math.cos(4.35) * off, n, { drum: [0.36, 0.45], mass: 0.7, sound: "pin-", damp: 0.24 }); } });
        for (let n = 0; n < 16; n++) { const spot = at(5.95 + (n % 4) * 0.1, R * 0.60 + Math.floor(n / 4) * 0.66); t.loosely([[new THREE.SphereGeometry(0.28, 22, 16), sweets[n % 6]]], spot.x, 0.28, spot.z, 0, { ball: 0.28, mass: 0.7, sound: "glass-", damp: 0.13, quiet: true }); }
        t.helperBot(at(2.75, R * 0.5).x, at(2.75, R * 0.5).z, 0.8, 1, "chef"); t.helperBot(at(4.75, R * 0.40).x, at(4.75, R * 0.40).z, 0.2, 0, "chef"); t.helperBot(at(3.85, R * 0.66).x, at(3.85, R * 0.66).z, 2, 1, "chef");
        [[2.6, 0.55], [5.0, 0.55], [0.4, 0.45], [3.9, 0.55]].forEach(function (spec) { const spot = at(spec[0], spec[1] * R); t.corner(spot.x, spot.z, 0xffc8a0); });
        let spun = 0;
        t.move(function (now, dt, seconds, game) {
          spun += dt * (1 + 3 * game.wild);
          lollies.forEach(function (one, n) { one.disc.rotation.set(Math.PI / 2, spun * (n % 2 ? 0.5 : -0.5), 0); one.disc.rotation.order = "ZXY"; one.disc.quaternion.premultiply(t.turnY(one.turn + 0.25 * Math.sin(seconds * 0.4 + n))); });
          flames.forEach(function (one, n) { const size = Math.max(0, one.size.step(one.on, dt)); one.mesh.visible = size > 0.03; if (one.mesh.visible) { const flicker = 1 + 0.12 * Math.sin(seconds * 13 + n * 3) + 0.08 * Math.sin(seconds * 29 + n); one.mesh.scale.set(size * (2 - flicker), size * flicker * (1 + 0.8 * game.wild), size * (2 - flicker)); one.mesh.rotation.set(0.1 * Math.sin(seconds * 3 + n) + game.wind.z * 0.1, 0, 0.1 * Math.cos(seconds * 2.6 + n) - game.wind.x * 0.1); } });
        });
      },

      /** The zen garden: the heart is the moon in a round gate. Cherry trees let their petals fall, red gates stand across the way, stones are piled up with
          care, and for every part of the deck that is clean a paper lantern rises into the evening. */
      zen: function () {
        const stone = solid(0x8f8a8c, 0.85), wood = solid(0x5a3d33, 0.75), blossom = [solid(0xffb7cf, 0.6), solid(0xff9dbd, 0.6), solid(0xffd3e0, 0.6)], bamboo = solid(0x7fae4c, 0.45), leaf = solid(0x4d8f45, 0.6), black = solid(0x201c24, 0.5);
        [[2.35, 0.2], [1.95, 0.42], [1.5, 0.62]].forEach(function (step, n) { put(t.still(), turned([[0, 0], [step[0] - 0.04, 0], [step[0], 0.05], [step[0], step[1] - 0.05], [step[0] - 0.05, step[1]], [0, step[1]]], 56), n % 2 ? SHELL : stone, 0, 0, 0); });
        put(t.still(), new THREE.TorusGeometry(2.36, 0.03, 8, 72), LINE, 0, 0.12, 0, false).rotation.x = Math.PI / 2;
        put(t.still(), new THREE.TorusGeometry(1.62, 0.15, 16, 80), ACCENT, 0, HEART, 0); put(t.still(), new THREE.TorusGeometry(1.62, 0.05, 8, 80), WARM, 0, HEART, 0.13, false); [-1, 1].forEach(function (way) { put(t.still(), block(0.34, 1.0, 0.5, 0.08), black, way * 1.12, 1.05, 0); });
        firmly(0, 0, 2.4);
        [[2.72, 0.44, true], [4.32, 0.60, true], [5.62, 0.56, true], [0.18, 0.66, true]].forEach(function (spec) {      // the red gates
          const torii = gate(spec[0], spec[1] * R, spec[2], 2.0, 0.3);
          [-1, 1].forEach(function (way) { put(torii, new THREE.CylinderGeometry(0.16, 0.2, 3.5, 20), ACCENT, way * 2.0, 1.75, 0); put(torii, new THREE.CylinderGeometry(0.29, 0.3, 0.4, 20), black, way * 2.0, 0.2, 0); });
          put(torii, block(4.9, 0.24, 0.2, 0.05), ACCENT, 0, 2.75, 0); put(torii, block(0.24, 0.5, 0.16, 0.04), black, 0, 3.12, 0);
          put(torii, t.shut(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-2.95, 3.72], [-1.6, 3.5], [0, 3.44], [1.6, 3.5], [2.95, 3.72]].map(function (p) { return new THREE.Vector3(p[0], p[1], 0); })), 30, 0.2, 8)), ACCENT, 0, 0, 0).scale.z = 1.1; put(torii, t.shut(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-3.05, 3.95], [-1.6, 3.71], [0, 3.65], [1.6, 3.71], [3.05, 3.95]].map(function (p) { return new THREE.Vector3(p[0], p[1], 0); })), 30, 0.13, 8)), black, 0, 0, 0).scale.z = 2.0;
        });
        const crowns = [[2.15, 0.62], [3.42, 0.68], [5.0, 0.36], [6.05, 0.44], [1.62, 0.74]].map(function (spec, n) {      // cherry trees
          const spot = beside(spec[0], spec[1] * R, 0.45), lean = n * 1.9, crown = new THREE.Group();
          put(t.still(), new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0.16, 0.8, 0.05], [-0.12, 1.6, 0.2], [0.26, 2.5, 0.1], [0.5, 3.1, -0.1]].map(function (p) { return new THREE.Vector3(p[0] * Math.cos(lean) + p[2] * Math.sin(lean), p[1], p[2] * Math.cos(lean) - p[0] * Math.sin(lean)); })), 28, 0.17, 9), wood, spot.x, 0, spot.z);
          [[0.9, 0.7], [2.9, 0.9], [4.7, 0.6]].forEach(function (way) { put(t.still(), t.shut(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.7, 0), new THREE.Vector3(Math.cos(way[0]) * 0.5, 2.3, Math.sin(way[0]) * 0.5), new THREE.Vector3(Math.cos(way[0]) * 1.1, 2.6 + way[1] * 0.3, Math.sin(way[0]) * 1.1)]), 12, 0.07, 7), -1), wood, spot.x, 0, spot.z); });
          for (let k = 0; k < 13; k++) { const turn = k * 2.4, out = 1.45 * Math.sqrt((k + 0.4) / 13), one = put(crown, new THREE.IcosahedronGeometry(0.62, 2), blossom[k % 3], Math.cos(turn) * out, 3.05 + 0.7 * (1 - out / 1.45) + t.roll() * 0.3, Math.sin(turn) * out); one.scale.set(0.8 + t.roll() * 0.5, 0.6 + t.roll() * 0.3, 0.8 + t.roll() * 0.5); }
          P3.weld(THREE, crown); crown.position.set(spot.x, 0, spot.z); place.add(crown); firmly(spot.x, spot.z, 0.42);
          return crown;
        });
        [[0.62, 0.62], [1.9, 0.42], [2.98, 0.60], [3.85, 0.42], [4.15, 0.76], [5.3, 0.74], [5.85, 0.66], [0.42, 0.40]].forEach(function (spec, n) {      // stone lanterns
          const spot = beside(spec[0], spec[1] * R, 0.5), live = solid(0x3a2a1a, 0.5, 0, 0xffb45c, 0.15);
          put(t.still(), turned([[0, 0], [0.46, 0], [0.46, 0.14], [0.2, 0.26], [0.16, 0.95], [0.4, 1.12], [0.4, 1.2], [0, 1.2]], 6), stone, spot.x, 0, spot.z); put(t.still(), new THREE.CylinderGeometry(0.25, 0.25, 0.4, 6), live, spot.x, 1.4, spot.z, false); put(t.still(), turned([[0, 1.6], [0.6, 1.56], [0.62, 1.64], [0.3, 1.86], [0.1, 1.98], [0, 2.08]], 6), stone, spot.x, 0, spot.z);
          firmly(spot.x, spot.z, 0.48); t.wakes(spec[0], live, 0.15, 2.4, n); if (n % 2) t.corner(spot.x * 0.94, spot.z * 0.94, 0xffb070);
        });
        [[2.5, 0.72], [3.7, 0.70], [4.95, 0.70]].forEach(function (spec) { const spot = beside(spec[0], spec[1] * R, 0.7); for (let k = 0; k < 11; k++) { const turn = k * 2.4, out = 0.55 * Math.sqrt(k / 11), high = 3.2 + t.roll() * 2.2, cane = put(t.still(), new THREE.CylinderGeometry(0.05, 0.07, high, 9), bamboo, spot.x + Math.cos(turn) * out, high / 2, spot.z + Math.sin(turn) * out); cane.rotation.set(Math.sin(turn) * 0.05, 0, -Math.cos(turn) * 0.05); for (let ring = 0.6; ring < high; ring += 0.62) put(t.still(), new THREE.TorusGeometry(0.066, 0.014, 5, 12), leaf, spot.x + Math.cos(turn) * (out + ring * 0.05 - high * 0.025), ring, spot.z + Math.sin(turn) * (out + ring * 0.05 - high * 0.025), false).rotation.x = Math.PI / 2; for (let k2 = 0; k2 < 3; k2++) { const blade = put(t.still(), t.leafShape, leaf, spot.x + Math.cos(turn) * out * 1.4 + 0.2 * Math.cos(k2 * 2.1), high * (0.7 + k2 * 0.13), spot.z + Math.sin(turn) * out * 1.4 + 0.2 * Math.sin(k2 * 2.1)); blade.scale.set(0.8, 0.04, 0.14); blade.rotation.set(0, k2 * 2.1, -0.4); } } firmly(spot.x, spot.z, 0.72); });
        // A pond with koi, in a rim of stone.
        const pond = at(3.36, R * 0.40), koi = new THREE.InstancedMesh((function () { const group = new THREE.Group(); put(group, new THREE.SphereGeometry(0.2, 12, 8), SHELL, 0, 0, 0).scale.set(0.5, 0.35, 1.3); const tail = put(group, new THREE.ConeGeometry(0.14, 0.26, 5), SHELL, 0, 0, -0.34); tail.scale.set(1, 1, 0.15); tail.rotation.x = Math.PI / 2; P3.weld(THREE, group); return group.children[0].geometry; })(), solid(0xffffff, 0.4), 9);
        put(t.still(), turned([[1.38, 0.3], [1.38, 0], [1.75, 0], [1.75, 0.34], [1.68, 0.42], [1.45, 0.42], [1.38, 0.34]], 48), stone, pond.x, 0, pond.z); put(t.still(), new THREE.CircleGeometry(1.42, 40), solid(0x0c3a44, 0.3), pond.x, 0.05, pond.z, false).rotation.x = -Math.PI / 2; put(place, new THREE.CircleGeometry(1.42, 40), new THREE.MeshStandardMaterial({ color: 0x4fb0b8, roughness: 0.04, metalness: 0.4, transparent: true, opacity: 0.35, depthWrite: false }), pond.x, 0.32, pond.z, false).rotation.x = -Math.PI / 2;
        [0.8, 2.6, 4.9].forEach(function (turn) { const spot = at(turn, 0.95); put(t.still(), new THREE.CylinderGeometry(0.24, 0.24, 0.02, 20, 1, false, 0.3, 5.7), leaf, pond.x + spot.x, 0.335, pond.z + spot.z, false); }); for (let n = 0; n < 9; n++) koi.setColorAt(n, new THREE.Color([0xff6a2e, 0xfff4ea, 0xffb03a][n % 3])); koi.frustumCulled = false; place.add(koi); firmly(pond.x, pond.z, 1.78);
        [[2.35, 0.36], [4.5, 0.34], [5.45, 0.40], [0.32, 0.56], [3.05, 0.76], [6.2, 0.33]].forEach(function (spec) { const spot = at(spec[0], spec[1] * R); let high = 0; [[0.5, 0.3], [0.4, 0.26], [0.31, 0.22], [0.22, 0.17], [0.13, 0.12]].forEach(function (size, k) { const pebble = new THREE.SphereGeometry(size[0], 24, 14).scale(1, size[1] / size[0] / 2 * 1.04, 1); high += size[1] / 2; t.loosely([[pebble, k % 2 ? SHELL : stone]], spot.x, high, spot.z, k, { drum: [size[0] * 0.92, size[1], size[0] * 0.8], mass: 5 * size[0] * size[0] + 0.2, sound: "pin-", damp: 0.3 }); high += size[1] / 2 + 0.002; }); });      // stones piled up with care
        const skin = solid(0xf6ead2, 0.6), barrel = turned([[0, -0.45], [0.42, -0.45], [0.54, -0.2], [0.56, 0], [0.54, 0.2], [0.42, 0.45], [0, 0.45]], 30), head = new THREE.CylinderGeometry(0.43, 0.43, 0.03, 30);
        [[5.15, 0.52], [5.27, 0.56], [2.1, 0.80]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); t.loosely([[barrel, ACCENT], [head, skin, 0.455], [head, skin, -0.455]], spot.x, 0.47, spot.z, n, { drum: [0.55, 0.94], mass: 2.6, sound: "bump-", damp: 0.2 }); });
        // Gongs: when the pod comes close, the air of it is enough to make them ring.
        const gongs = [[3.95, 0.62], [5.95, 0.82]].map(function (spec) {
          const frame = gate(spec[0], spec[1] * R > R - 4.6 ? R - 4.6 : spec[1] * R, false, 0.95, 0.24), swing = new THREE.Group(), disc = put(swing, turned([[0, -0.03], [0.66, -0.03], [0.74, 0.05], [0.7, 0.07], [0.62, 0.0], [0.2, 0.0], [0.16, 0.05], [0, 0.06]], 40), solid(0xd9a441, 0.28, 0.85), 0, -0.95, 0); disc.rotation.x = Math.PI / 2;
          [-1, 1].forEach(function (way) { put(frame, block(0.16, 2.5, 0.16, 0.05), ACCENT, way * 0.95, 1.25, 0); }); put(frame, block(2.5, 0.18, 0.2, 0.06), ACCENT, 0, 2.5, 0); firmly(frame.position.x, frame.position.z, 0.4);
          swing.position.set(frame.position.x, 2.42, frame.position.z); swing.rotation.y = frame.rotation.y; place.add(swing);
          return { group: swing, x: frame.position.x, z: frame.position.z, spring: P3.Spring(26, 0.8), rung: 0, turn: frame.rotation.y };
        });
        const paper = new THREE.InstancedMesh(turned([[0, -0.3], [0.17, -0.3], [0.29, -0.16], [0.31, 0], [0.29, 0.16], [0.17, 0.3], [0, 0.3]], 18), new THREE.MeshBasicMaterial({ color: 0xffffff }), 16), float = [];      // sixteen paper lanterns: one for every part of the deck
        for (let n = 0; n < 16; n++) { float.push({ turn: (n + 0.5) / 16 * TAU + 0.196, up: P3.Spring(1.3, 1.5), on: 0, light: 0 }); paper.setColorAt(n, new THREE.Color(0.2, 0.09, 0.06)); }
        paper.frustumCulled = false; place.add(paper);
        const dim = new THREE.Color(0.24, 0.12, 0.09), bright = new THREE.Color(2.1, 1.05, 0.42), shade = new THREE.Color();
        t.slice(function (n, clean) { float[n].on = clean ? 1 : 0; });
        flurry(0xffb9cf, 420, 0.10, 0.42, 0.7);
        t.move(function (now, dt, seconds, game) {
          crowns.forEach(function (crown, n) { crown.rotation.z = 0.012 * Math.sin(seconds * 0.7 + n) - game.wind.x * 0.02; crown.rotation.x = 0.012 * Math.cos(seconds * 0.6 + n) + game.wind.z * 0.02; });
          for (let n = 0; n < 9; n++) { const turn = seconds * (0.22 + (n % 3) * 0.05) * (n % 2 ? 1 : -1) + n * 1.7, far = 0.5 + (n % 4) * 0.2 + 0.08 * Math.sin(seconds + n); joint.position.set(pond.x + Math.cos(turn) * far, 0.2, pond.z + Math.sin(turn) * far); joint.rotation.set(0, (n % 2 ? 0 : Math.PI) - turn + 0.2 * Math.sin(seconds * 5 + n), 0); joint.scale.setScalar(0.8 + (n % 3) * 0.15); joint.updateMatrix(); koi.setMatrixAt(n, joint.matrix); }
          koi.instanceMatrix.needsUpdate = true;
          float.forEach(function (one, n) {
            const up = one.up.step(one.on, dt), far = R - 1.7 - 2.6 * up, turn = one.turn + 0.10 * up * Math.sin(seconds * 0.11 + n); one.light += (one.on * (0.85 + 0.15 * Math.sin(seconds * 5 + n * 3)) - one.light) * Math.min(1, dt * 1.6);
            joint.position.set(Math.cos(turn) * far + game.wind.x * 0.1 * up, 2.5 + (3.6 + (n % 3) * 0.7) * up + 0.14 * Math.sin(seconds * 0.8 + n), Math.sin(turn) * far + game.wind.z * 0.1 * up); joint.rotation.set(0.06 * Math.sin(seconds * 0.9 + n), n, 0.06 * Math.cos(seconds + n)); joint.scale.setScalar(1.15); joint.updateMatrix(); paper.setMatrixAt(n, joint.matrix); paper.setColorAt(n, shade.copy(dim).lerp(bright, one.light));
          });
          paper.instanceMatrix.needsUpdate = true; paper.instanceColor.needsUpdate = true;
          gongs.forEach(function (one, n) {
            const dx = game.rider.x - one.x, dz = game.rider.z - one.z, speed = Math.hypot(game.rider.vx, game.rider.vz), wave = game.waves.some(function (ring) { return Math.abs(Math.hypot(one.x - ring.x, one.z - ring.z) - ring.done) < 1; });
            if ((wave || (Math.hypot(dx, dz) < 2.3 && speed > 1.2)) && now - one.rung > 3500) { one.rung = now; one.spring.push(1.5 + speed * 0.25); game.felt("gong", 1, one.x, one.z); SFX.sample("chord-" + (1 + n * 3), { gain: 0.8, rate: 0.5, wet: 0.6 }); }
            one.group.rotation.set(0, one.turn, 0); one.group.rotateX(one.spring.step(-(game.wind.x * Math.sin(one.turn) + game.wind.z * Math.cos(one.turn)) * 0.03, dt));
          });
        });
      },

      /** The music hall: the heart floats over a record that turns. Beams of light stand in rows, and every one the pod breaks plays its note. Drums throw off
          whatever touches them, loudspeakers beat, and all along the rim bars dance: the more of the deck is clean, the more of them. */
      music: function () {
        const black = solid(0x101018, 0.35, 0.3), brass = solid(0xe6b450, 0.24, 0.85), wood = solid(0x8a4a2c, 0.4), mesh = solid(0x2a2a3c, 0.8);
        put(t.still(), turned([[0, 0], [2.3, 0], [2.3, 0.4], [2.2, 0.5], [0, 0.5]], 56), METAL, 0, 0, 0); put(t.still(), new THREE.TorusGeometry(2.31, 0.04, 8, 72), LINE, 0, 0.3, 0, false).rotation.x = Math.PI / 2; firmly(0, 0, 2.36);
        const record = put(place, new THREE.CylinderGeometry(2.02, 2.02, 0.05, 72), new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.35, map: t.texture(t.paint(512, 512, function (g, w) { g.fillStyle = "#0b0b12"; g.fillRect(0, 0, w, w); g.translate(w / 2, w / 2); for (let far = 0.36; far < 0.98; far += 0.012) { g.strokeStyle = far * 100 % 12 < 1.4 ? "#04040a" : "rgba(150,150,200," + (0.10 + 0.12 * Math.abs(Math.sin(far * 90))).toFixed(2) + ")"; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, far * w / 2, 0, TAU); g.stroke(); } g.fillStyle = "#ffb020"; g.beginPath(); g.arc(0, 0, w * 0.165, 0, TAU); g.fill(); g.fillStyle = "#7a4dff"; g.beginPath(); g.arc(0, 0, w * 0.165, 0, Math.PI); g.fill(); g.fillStyle = "#101018"; g.beginPath(); g.arc(0, 0, w * 0.03, 0, TAU); g.fill(); })) }), 0, 0.54, 0);
        const arm = new THREE.Group(); arm.position.set(1.95, 0.5, -1.15); put(arm, new THREE.CylinderGeometry(0.16, 0.2, 0.3, 20), brass, 0, 0.15, 0); put(arm, new THREE.CylinderGeometry(0.035, 0.035, 1.7, 10).rotateX(Math.PI / 2), brass, 0, 0.3, 0.85); put(arm, block(0.14, 0.12, 0.28, 0.03), ACCENT, 0, 0.18, 1.7); place.add(arm);
        // The beams: a harp of light. One can drive through light, and it answers.
        const strings = [];
        [[2.05, 0.46, 11, 0.075], [4.3, 0.42, 9, 0.085], [5.75, 0.60, 11, 0.06], [0.10, 0.36, 7, 0.10]].forEach(function (spec, row) {
          for (let n = 0; n < spec[2]; n++) {
            const spot = at(spec[0] + (n - (spec[2] - 1) / 2) * spec[3], spec[1] * R), tint = new THREE.Color().setHSL((0.62 + n / spec[2] * 0.42 + row * 0.1) % 1, 0.9, 0.62), beam = put(place, new THREE.CylinderGeometry(0.03, 0.03, 4.4, 8, 1, true).translate(0, 2.2, 0), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }), spot.x, 0.02, spot.z, false); beam.renderOrder = 7;
            put(place, new THREE.RingGeometry(0.07, 0.13, 20), beam.material, spot.x, 0.05, spot.z, false).rotation.x = -Math.PI / 2; put(place, new THREE.SphereGeometry(0.09, 12, 8), glows(tint.getHex(), 1.3), spot.x, 4.46, spot.z, false);
            strings.push({ x: spot.x, z: spot.z, beam: beam, note: n, hot: 0, inside: false });
          }
          const from = spec[0] - (spec[2] - 1) / 2 * spec[3] - 0.03, along = (spec[2] - 1) * spec[3] + 0.06, rail = put(t.still(), t.shut(new THREE.TorusGeometry(spec[1] * R, 0.06, 8, 48, along)), brass, 0, 4.5, 0, false); rail.rotation.set(Math.PI / 2, 0, from);
        });
        t.bumpers([[3.3, 0.40], [2.65, 0.62], [4.95, 0.56], [0.62, 0.66], [3.72, 0.66]], function (group, ring, n) {      // drums: bumpers that boom
          put(group, turned([[0, 0.12], [0.5, 0.12], [0.76, 0.34], [0.86, 0.7], [0.86, 0.86], [0, 0.86]], 40), [ACCENT, SECOND][n % 2], 0, 0, 0); put(group, new THREE.CylinderGeometry(0.83, 0.83, 0.03, 40), SHELL, 0, 0.88, 0); put(group, new THREE.TorusGeometry(0.86, 0.05, 10, 48), ring, 0, 0.87, 0, false).rotation.x = Math.PI / 2; for (let k = 0; k < 8; k++) { const spot = at(k / 8 * TAU, 0.87); put(group, new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8), brass, spot.x, 0.66, spot.z); }
        }, "chord-");
        const cones = [];                                         // loudspeakers: their cones beat
        [[1.72, 0.74], [2.98, 0.76], [4.12, 0.78], [5.35, 0.76]].forEach(function (spec) {
          const spot = beside(spec[0], spec[1] * R, 0.75), facing = Math.atan2(-spot.x, -spot.z), box = new THREE.Group(); box.position.set(spot.x, 0, spot.z); box.rotation.y = facing;
          put(box, block(1.9, 2.0, 1.2, 0.12), black, 0, 1.0, 0); put(box, block(1.5, 1.1, 1.0, 0.1), black, 0, 2.55, 0); put(box, new THREE.TorusGeometry(0.66, 0.04, 8, 44), LINE, 0, 0.95, 0.61, false); put(box, new THREE.TorusGeometry(0.34, 0.03, 8, 32), WARM, 0, 2.55, 0.51, false); t.still().add(box);
          [[0.95, 0.60, 0.62], [2.55, 0.52, 0.3]].forEach(function (one) { const cone = put(place, turned([[0, 0.04], [one[2] * 0.3, 0.05], [one[2] * 0.42, 0.0], [one[2], 0.12]], 36), new THREE.MeshStandardMaterial({ color: 0x4a4866, roughness: 0.6, side: THREE.DoubleSide }), spot.x + Math.sin(facing) * one[1], one[0], spot.z + Math.cos(facing) * one[1], false); cone.rotation.set(0, facing, 0); cone.rotateX(Math.PI / 2); cones.push({ mesh: cone, x: cone.position.x, z: cone.position.z, dx: Math.sin(facing), dz: Math.cos(facing) }); });
          t.wall(spot.x, spot.z, 0.95, 0.6, facing); t.corner(spot.x * 0.84, spot.z * 0.84, 0xb0a0ff);
        });
        const grand = beside(3.42, R * 0.60, 1.3), piano = new THREE.Group(), outline = new THREE.Shape(); outline.moveTo(-1.0, 0); outline.lineTo(1.0, 0); outline.lineTo(1.0, 0.7); outline.bezierCurveTo(1.0, 1.4, 0.35, 1.2, 0.2, 1.75); outline.bezierCurveTo(0.1, 2.25, -1.0, 2.35, -1.0, 1.6); outline.closePath();
        const lidShape = new THREE.ExtrudeGeometry(outline, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 24 }).rotateX(-Math.PI / 2);
        put(piano, new THREE.ExtrudeGeometry(outline, { depth: 0.32, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 24 }).rotateX(-Math.PI / 2), black, 0, 0.66, 0.9); const lid = put(piano, lidShape, black, -1.0, 1.04, 0.9); lid.geometry = lidShape.clone().translate(1.0, 0, 0); lid.rotation.z = 0.62; put(piano, block(1.9, 0.08, 0.36, 0.02), SHELL, 0, 0.92, 1.02); for (let n = 0; n < 13; n++) if (n % 7 !== 2 && n % 7 !== 6) put(piano, block(0.07, 0.06, 0.2, 0.01), black, -0.86 + n * 0.143, 0.98, 0.96, false); [[-0.8, 0.7], [0.8, 0.7], [-0.4, -1.0]].forEach(function (leg) { put(piano, new THREE.CylinderGeometry(0.07, 0.05, 0.66, 12), brass, leg[0], 0.33, leg[1]); });
        piano.position.set(grand.x, 0, grand.z); piano.rotation.y = Math.atan2(-grand.x, -grand.z); t.still().add(piano); firmly(grand.x, grand.z, 1.05); [[0, 0.75], [0.3, -0.9], [-0.55, -0.9]].forEach(function (off) { const cos = Math.cos(piano.rotation.y), sin = Math.sin(piano.rotation.y); firmly(grand.x + off[0] * cos + off[1] * sin, grand.z + off[1] * cos - off[0] * sin, 0.72); });
        const player = [grand.x + Math.sin(piano.rotation.y) * 1.95, grand.z + Math.cos(piano.rotation.y) * 1.95]; t.helperBot(player[0], player[1], piano.rotation.y + Math.PI, 0);
        const amp = block(0.74, 0.62, 0.74, 0.07), front = block(0.62, 0.44, 0.03, 0.01).translate(0, -0.02, 0.36), knobs = block(0.6, 0.05, 0.03, 0.01).translate(0, 0.25, 0.365);
        [[2.32, 0.76, 4], [5.05, 0.36, 3], [0.36, 0.52, 3]].forEach(function (spec) { const spot = at(spec[0], spec[1] * R); for (let level = 0; level < spec[2]; level++) for (let n = 0; n < spec[2] - level; n++) { const off = (n - (spec[2] - level - 1) / 2) * 0.79; t.loosely([[amp, [ACCENT, SECOND, SHELL][(n + level) % 3]], [front, mesh], [front, mesh, 0, Math.PI], [knobs, brass]], spot.x - Math.sin(spec[0]) * off, 0.31 + level * 0.623, spot.z + Math.cos(spec[0]) * off, -spec[0] - Math.PI / 2, { box: [0.37, 0.31, 0.37], mass: 1.7, sound: "bump-", damp: 0.24 }); } });
        const snare = turned([[0, -0.2], [0.42, -0.2], [0.42, 0.2], [0, 0.2]], 32), hoop = new THREE.TorusGeometry(0.42, 0.03, 8, 36), skin = new THREE.CylinderGeometry(0.4, 0.4, 0.02, 32);
        [[4.62, 0.62], [4.72, 0.66], [2.45, 0.44], [6.12, 0.46], [3.12, 0.56]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); t.loosely([[snare, n % 2 ? ACCENT : SECOND], [hoop, brass, 0.2, Math.PI / 2], [hoop, brass, -0.2, Math.PI / 2], [skin, SHELL, 0.21]], spot.x, 0.24, spot.z, n, { drum: [0.44, 0.46], mass: 1.2, sound: "pin-", damp: 0.16 }); });
        [0, 1, 2, 3].forEach(function (n) { const spot = at(3.0 + n * 0.24, R * 0.26); t.glassBall(spot.x, spot.z, [0x7f95ff, 0xffc24d, 0xc08fff, 0xffffff][n], 0.36); });
        const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 1, 0.12).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), 128), tall = new Float32Array(128), on = new Float32Array(16); bars.frustumCulled = false; for (let n = 0; n < 128; n++) bars.setColorAt(n, new THREE.Color().setHSL((0.6 + 0.45 * Math.abs(n / 64 - 1)) % 1, 0.85, 0.58)); place.add(bars);
        t.slice(function (n, clean) { on[n] = clean ? 1 : 0; });
        let tact = 0;
        t.move(function (now, dt, seconds, game) {
          tact = (tact + dt * Math.PI * (1.2 + 0.8 * game.wild)) % (Math.PI * 2); const beat = Math.pow(Math.max(0, Math.sin(tact)), 6) * (0.4 + 0.6 * game.share);
          record.rotation.y -= dt * 3.4 * (1 + game.wild); arm.rotation.y = -0.12 - 0.60 * game.share + 0.01 * Math.sin(seconds * 3.4);
          cones.forEach(function (one, n) { const out = (0.09 + 0.08 * game.wild) * (n % 2 ? beat : beat * 1.2); one.mesh.position.x = one.x + one.dx * out; one.mesh.position.z = one.z + one.dz * out; });
          strings.forEach(function (one) {
            const inside = game.podOver(one.x, one.z, 0.03) || game.loose.some(function (item) { return Math.abs(item.body.position.x - one.x) < item.reach && Math.abs(item.body.position.z - one.z) < item.reach && item.body.sleepState !== 2; });
            if (inside && !one.inside) { one.hot = 1; game.felt("string", 1, one.x, one.z); SFX.sample("tick-" + (1 + one.note % 5), { gain: 0.75, rate: one.note > 4 ? (one.note > 9 ? 2 : 2) : 1, wet: 0.5, pan: Math.max(-1, Math.min(1, one.x / R)) }); }
            one.inside = inside; one.hot *= Math.exp(-dt * 2.2);
            one.beam.material.opacity = 0.42 + 0.5 * one.hot + 0.15 * beat; const wide = 1 + 3.5 * one.hot * (0.7 + 0.3 * Math.sin(seconds * 60)); one.beam.scale.set(wide, 1, wide);
          });
          for (let n = 0; n < 128; n++) {
            const turn = (n + 0.5) / 128 * TAU + 0.196, goal = 0.05 + (0.04 + on[Math.floor(n / 8)]) * (0.35 + 0.55 * Math.abs(Math.sin(seconds * (1.7 + (n % 5) * 0.37) + n * 1.3)) + 0.8 * beat) * (0.75 + 0.9 * game.wild);
            tall[n] += (goal - tall[n]) * Math.min(1, dt * (goal > tall[n] ? 16 : 5)); joint.position.set(Math.cos(turn) * (R - 0.05), 1.2, Math.sin(turn) * (R - 0.05)); joint.rotation.set(0, -turn + Math.PI / 2, 0); joint.scale.set(R / 19, tall[n], 1); joint.updateMatrix(); bars.setMatrixAt(n, joint.matrix);
          }
          bars.instanceMatrix.needsUpdate = true;
        });
      },

      /** The crystal mine: the heart grew in a geode. Carts full of ore run round on a trestle over the deck, crystals begin to glow, lumps of ore and barrels
          lie about, and black dust lies on everything. */
      mine: function () {
        const stone = solid(0x5c5464, 0.9), dark = solid(0x3b3542, 0.95), beam = solid(0x8c5c38, 0.8), iron = solid(0x6a6f7e, 0.4, 0.7), tints = [0xa66bff, 0x43d9ff, 0xffb13d, 0xff5f9e];
        const inside = [solid(0x8f5cff, 0.12, 0.2, 0x6a2fff, 0.5), solid(0xc9a0ff, 0.12, 0.2, 0x8f4fff, 0.35)];
        put(t.still(), rock(2.0, 7), stone, 0, 0.12, 0).scale.set(1.1, 0.52, 1.1); firmly(0, 0, 2.3);
        for (let n = 0; n < 22; n++) { const turn = n * 2.4, ring = n % 2, far = ring ? 1.35 : 1.0, one = put(t.still(), crystalShape, inside[ring], Math.cos(turn) * far, 0.75, Math.sin(turn) * far); one.scale.set(0.2, 0.75 + 0.5 * t.roll(), 0.2); one.rotation.set(Math.sin(turn) * (0.5 + ring * 0.3), turn, -Math.cos(turn) * (0.5 + ring * 0.3)); }
        [[0.05, 0.56], [0.6, 0.72], [1.75, 0.60], [2.25, 0.76], [2.72, 0.48], [3.4, 0.66], [4.05, 0.46], [5.3, 0.46], [5.75, 0.70], [4.35, 0.74]].forEach(function (spec, n) {
          const spot = beside(spec[0], spec[1] * R, 1.0), tint = tints[n % 4], live = solid(tint, 0.1, 0.25, tint, 0.10);
          put(t.still(), rock(0.95, n + 1), n % 2 ? stone : dark, spot.x, 0.05, spot.z).scale.set(1, 0.55, 1); crystals(t.still(), spot.x, 0.2, spot.z, 9, 1.9 + (n % 3) * 0.5, 0.55, live, 1.3);
          firmly(spot.x, spot.z, 1.02); t.wakes(spec[0], live, 0.10, 1.15, n); if (n % 3 === 0) t.corner(spot.x * 0.86, spot.z * 0.86, 0xffb070);
        });
        // The railway: a trestle all round, high enough to drive under, and carts that never stop.
        const railFar = R * 0.40 + 1.6, railHigh = 6.3, lanterns = [];
        [-0.32, 0.32].forEach(function (off) { put(t.still(), new THREE.TorusGeometry(railFar + off, 0.045, 6, 140), iron, 0, railHigh + 0.12, 0).rotation.x = Math.PI / 2; });
        for (let n = 0; n < 72; n++) { const turn = n / 72 * TAU, spot = at(turn, railFar), sleeper = put(t.still(), new THREE.BoxGeometry(1.15, 0.1, 0.2), beam, spot.x, railHigh, spot.z); sleeper.rotation.y = -turn; }
        const legs = [0.32, 1.62, 2.02, 2.98, 3.72, 4.32, 5.02, 5.95];
        legs.forEach(function (turn, n) { const spot = at(turn, railFar), group = new THREE.Group(); group.position.set(spot.x, 0, spot.z); group.rotation.y = -turn; put(group, block(0.26, railHigh, 0.26, 0.04), beam, 0, railHigh / 2, 0); put(group, block(1.5, 0.22, 0.24, 0.04), beam, 0, railHigh - 0.12, 0); [-1, 1].forEach(function (way) { put(group, block(0.14, 0.95, 0.14, 0.03), beam, way * 0.34, railHigh - 0.52, 0).rotation.z = way * 0.72; }); put(group, turned([[0, 0], [0.34, 0], [0.3, 0.16], [0, 0.16]], 8), iron, 0, 0, 0); t.still().add(group); firmly(spot.x, spot.z, 0.32); if (n % 2 === 0) { const lampAt = at(turn, railFar - 0.62), hang = new THREE.Group(); hang.position.set(lampAt.x, railHigh - 0.24, lampAt.z); put(hang, new THREE.CylinderGeometry(0.01, 0.01, 0.4, 5), iron, 0, -0.2, 0, false); put(hang, new THREE.CylinderGeometry(0.11, 0.13, 0.26, 10), glows(0xffb45c, 1.6), 0, -0.52, 0, false); put(hang, new THREE.CylinderGeometry(0.05, 0.17, 0.1, 10), iron, 0, -0.36, 0, false); place.add(hang); lanterns.push(hang); } });
        const tub = (function () { const shape = new THREE.CylinderGeometry(0.62, 0.42, 0.6, 4, 1).rotateY(Math.PI / 4).toNonIndexed(); shape.computeVertexNormals(); return shape.scale(1, 1, 1.35); })(), lump = new THREE.DodecahedronGeometry(0.2, 0), carts = [0, 1, 2, 3, 4, 5].map(function (n) {
          const cart = new THREE.Group(), glow = solid(tints[n % 4], 0.2, 0.2, tints[n % 4], 0.9); put(cart, tub, [ACCENT, SECOND, iron][n % 3], 0, 0.52, 0); put(cart, block(0.7, 0.1, 1.3, 0.04), iron, 0, 0.2, 0); [[-0.32, -0.4], [0.32, -0.4], [-0.32, 0.4], [0.32, 0.4]].forEach(function (w) { put(cart, new THREE.CylinderGeometry(0.14, 0.14, 0.07, 16).rotateZ(Math.PI / 2), iron, w[0], 0.14, w[1]); }); for (let k = 0; k < 7; k++) put(cart, lump, k % 3 ? glow : stone, (t.roll() - 0.5) * 0.6, 0.84 + t.roll() * 0.12, (t.roll() - 0.5) * 0.9);
          P3.weld(THREE, cart); place.add(cart);
          return { group: cart, turn: n < 4 ? n * 0.155 : 3.1 + n * 0.155 };
        });
        [[3.05, 0.40, true], [5.62, 0.36, true], [2.45, 0.62, false], [0.3, 0.72, true]].forEach(function (spec) { if (spec[1] * R > R - 3.7) spec[1] = (R - 3.7) / R; const frame = gate(spec[0], spec[1] * R, spec[2], 1.85, 0.24); [-1, 1].forEach(function (way) { put(frame, block(0.36, 2.9, 0.36, 0.06), beam, way * 1.85, 1.45, 0).rotation.z = way * 0.03; put(frame, block(0.2, 1.0, 0.2, 0.04), beam, way * 1.42, 2.5, 0).rotation.z = way * 0.8; }); put(frame, block(4.5, 0.36, 0.4, 0.06), beam, 0, 3.0, 0); });      // props of timber across the way
        for (let n = 0; n < 15; n++) { const size = 0.24 + (n * 7 % 5) * 0.045, spot = at(n * 0.419 + 0.12, R * (0.30 + (n % 3) * 0.055)); if (Math.hypot(spot.x - R * 0.15, spot.z - R * 0.26) < 2.7 || !t.clear(spot.x, spot.z, size + 0.1)) continue; const tint = tints[n % 4]; t.loosely([[new THREE.IcosahedronGeometry(size, 1), n % 2 ? solid(tint, 0.15, 0.2, tint, 0.5) : stone]], spot.x, size, spot.z, n, { ball: size, mass: 50 * size * size * size, sound: "glass-", damp: 0.3 }); }
        [[2.0, 0.52], [2.12, 0.56], [1.92, 0.60], [5.45, 0.60], [5.55, 0.56], [3.75, 0.56]].forEach(function (spec, n) { const spot = at(spec[0], spec[1] * R); if (t.clear(spot.x, spot.z, 0.6)) t.drum(spot.x, spot.z, n % 2 ? ACCENT : solid(0xc8402f, 0.45), n); });
        const pile = at(4.6, R * 0.60); for (let level = 0; level < 4; level++) for (let n = 0; n < 4 - level; n++) { const off = (n - (3 - level) / 2) * 0.8; t.crate(pile.x - Math.sin(4.6) * off, 0.75 * 0.41 + level * (0.75 * 0.82 + 0.003), pile.z + Math.cos(4.6) * off, -4.6, 0.75, [ACCENT, solid(0xc8402f, 0.45)][(n + level) % 2]); }
        t.helperBot(at(3.55, R * 0.46).x, at(3.55, R * 0.46).z, 1.4, 1, "miner"); t.helperBot(at(6.15, R * 0.70).x, at(6.15, R * 0.70).z, 4.2, 0, "miner"); t.helperBot(at(2.0, R * 0.36).x, at(2.0, R * 0.36).z, 5.2, 1, "miner");
        t.move(function (now, dt, seconds, game) {
          carts.forEach(function (one, n) { one.turn += dt * (1.5 / railFar) * (1 + 2.5 * game.wild); const spot = at(one.turn, railFar); one.group.position.set(spot.x, railHigh + 0.16 + 0.008 * Math.sin(seconds * 23 + n * 2), spot.z); one.group.rotation.set(0.01 * Math.sin(seconds * 11 + n), -one.turn, 0.012 * Math.sin(seconds * 9 + n)); });
          lanterns.forEach(function (one, n) { one.rotation.x = 0.07 * Math.sin(seconds * 1.2 + n) - game.wind.z * 0.06; one.rotation.z = 0.07 * Math.cos(seconds * 1.1 + n * 2) + game.wind.x * 0.06; });
        });
      },
    };
  }
  window.SHINE_MORE = { looks: LOOKS, build: build };
})();
