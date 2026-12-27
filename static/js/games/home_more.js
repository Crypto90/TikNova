/* What comes with the gifts in the house robot's places, and what the robot leaves behind. All of it is our own, made in code.

   HOME.mini(THREE, colour)              a little helper robot: { group, step(dt, speed) }
   HOME.bubbles(THREE, most)             soap bubbles that drift and burst: { group, one({ x, y, z, vx, vy, vz, size, life }), step(dt, seconds) }
   HOME.whirl(THREE)                     a small tornado: { group, step(seconds, strong) }
   HOME.sock(THREE)                      the sock that gets into the brushes: { group, step(seconds, wild) }
   HOME.coin(THREE, who)                 a viewer's lost coin with their picture on it: { group, away() }
   HOME.puck(THREE, layers)              what was in the bin, pressed into a neat round block with all its layers
   HOME.soccerball(THREE)                a ball sewn of twenty hexagons and twelve pentagons: { geometry (its radius is 1), look }
   HOME.disco(THREE, high)               the coloured lights of a party, that wander over everything: { light, step(seconds, strong) } */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;
  const shared = {};                                              // shapes and materials that every helper uses

  /** Small, round and quick: the big robot's little sibling, in a few strokes, with a ring of light in its sender's colour. */
  HOME.mini = function (THREE, colour) {
    if (!shared.mini) {
      const P3 = window.P3, turned = function (corners, sides, from, long) { return new THREE.LatheGeometry(HOME.rounded(THREE, corners, 4), sides || 48, from || 0, long === undefined ? TAU : long); }, at = function (g, x, y, z) { return g.translate(x, y, z); };
      const wheels = [-1, 1].map(function (side) { return at(new THREE.CylinderGeometry(0.12, 0.12, 0.09, 18).rotateZ(Math.PI / 2), side * 0.40, 0.12, 0); });
      shared.mini = {
        shell: P3.geometry.mergeGeometries([turned([[0.50, 0.10], [0.53, 0.13, 0.02], [0.53, 0.27, 0.05], [0.47, 0.30, 0.02], [0, 0.30]]), at(turned([[0, 0], [0.13, 0, 0.01], [0.13, 0.05, 0.02], [0, 0.06]], 32), 0, 0.33, -0.04)]),
        dark: P3.geometry.mergeGeometries([turned([[0, 0.05], [0.47, 0.05, 0.03], [0.52, 0.11]]), turned([[0.531, 0.12], [0.548, 0.13, 0.006], [0.548, 0.24, 0.01], [0.531, 0.25]], 40, -Math.PI * 0.42, Math.PI * 0.84), at(new THREE.CylinderGeometry(0.105, 0.105, 0.04, 24), 0, 0.315, -0.04)].concat(wheels)),
        light: P3.geometry.mergeGeometries([turned([[0.462, 0.298], [0.457, 0.306, 0.002], [0.435, 0.306, 0.002], [0.432, 0.296]]), new THREE.CylinderGeometry(0.5505, 0.5505, 0.03, 8, 1, true, 0.10, 0.17).translate(0, 0.185, 0), new THREE.CylinderGeometry(0.5505, 0.5505, 0.03, 8, 1, true, -0.27, 0.17).translate(0, 0.185, 0)]),
        white: new THREE.MeshPhysicalMaterial({ color: 0xf0eeea, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.2, envMapIntensity: 0.9 }), black: new THREE.MeshPhysicalMaterial({ color: 0x17191d, roughness: 0.4, clearcoat: 0.3 }),
      };
      const hairs = []; for (let arm = 0; arm < 3; arm++) for (let i = 0; i < 12; i++) { const turn = arm / 3 * TAU + (Math.random() - 0.5) * 0.3; hairs.push(Math.sin(turn) * 0.03, 0.015, Math.cos(turn) * 0.03, Math.sin(turn + 0.2) * 0.26, -0.02, Math.cos(turn + 0.2) * 0.26); }
      shared.mini.hairs = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(hairs, 3)); shared.mini.bristle = new THREE.LineBasicMaterial({ color: 0x3a3d42 });
    }
    const set = shared.mini, group = new THREE.Group(), body = new THREE.Group(), light = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: colour, emissiveIntensity: 2.4, roughness: 0.4 });
    [[set.shell, set.white], [set.dark, set.black], [set.light, light]].forEach(function (pair) { const mesh = new THREE.Mesh(pair[0], pair[1]); mesh.castShadow = pair[1] !== light; mesh.receiveShadow = true; body.add(mesh); });
    const brushes = [-1, 1].map(function (side) { const b = new THREE.LineSegments(set.hairs, set.bristle); b.position.set(side * 0.34, 0.05, 0.36); b.userData.side = side; b.scale.x = side; body.add(b); return b; });
    group.add(body); group.scale.setScalar(1.12);
    let time = Math.random() * 9;
    return { group: group, light: light, body: body, step: function (dt, speed) { time += dt; brushes.forEach(function (b) { b.rotation.y -= b.userData.side * dt * 11; }); body.position.y = 0.006 * Math.sin(time * 31) * Math.min(1, speed); body.rotation.x = -0.02 * speed; } };
  };

  HOME.bubbles = function (THREE, most) {
    const all = { time: { value: 0 } }, geometry = new THREE.InstancedBufferGeometry().copy(new THREE.SphereGeometry(1, 20, 14)), at = new Float32Array(most * 4), own = new Float32Array(most), live = [];
    geometry.setAttribute("at", new THREE.InstancedBufferAttribute(at, 4)); geometry.setAttribute("own", new THREE.InstancedBufferAttribute(own, 1)); geometry.instanceCount = 0;
    const look = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: all,
      vertexShader: "attribute vec4 at; attribute float own; uniform float time; varying vec3 vN, vV; varying float vOwn, vY; void main() { vec3 p = position; p *= 1.0 + 0.05 * sin(time * 5.0 + own * 9.0 + p.y * 3.0); vec4 m = modelViewMatrix * vec4(at.xyz + p * at.w, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-m.xyz); vOwn = own; vY = position.y; gl_Position = projectionMatrix * m; }",
      fragmentShader: `varying vec3 vN, vV; varying float vOwn, vY; uniform float time;
        void main() {
          float flat_ = 1.0 - abs(dot(normalize(vN), normalize(vV))), rim = pow(max(0.0, flat_), 2.6), t = flat_ * 2.4 + vY * 0.6 + time * 0.25 + vOwn;
          vec3 film = 0.55 + 0.45 * cos(6.283 * (t + vec3(0.0, 0.33, 0.67)));
          float spark = smoothstep(0.93, 0.99, dot(normalize(vN), normalize(vec3(-0.45, 0.65, 0.6)))) + 0.45 * smoothstep(0.96, 0.995, dot(normalize(vN), normalize(vec3(0.5, -0.45, 0.72))));
          gl_FragColor = vec4(mix(film, vec3(1.0), 0.25) * (0.25 + rim * 1.15) + spark * 1.8, clamp(0.05 + rim * 0.75 + spark, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const mesh = new THREE.Mesh(geometry, look); mesh.frustumCulled = false; mesh.renderOrder = 12;
    return { group: mesh,
      one: function (b, not) { if (!not && live.length < most) live.push(Object.assign({ vx: 0, vy: 0.5, vz: 0, size: 0.2, life: 2.5, age: 0, own: Math.random() }, b)); },
      count: function () { return live.length; }, clear: function () { live.length = 0; geometry.instanceCount = 0; },
      step: function (dt, seconds) {
        all.time.value = seconds;
        for (let i = live.length - 1; i >= 0; i--) {
          const b = live[i]; b.age += dt;
          if (b.age >= b.life) { live[i] = live[live.length - 1]; live.pop(); continue; }
          const slow = Math.exp(-dt * 1.3); b.vx = b.vx * slow + Math.sin(seconds * 1.3 + b.own * 20) * 0.5 * dt; b.vz = b.vz * slow + Math.cos(seconds * 1.1 + b.own * 31) * 0.5 * dt; b.vy += (0.55 - b.vy) * dt * 1.2;
          b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        }
        live.forEach(function (b, i) { const grow = Math.min(1, b.age * 6), end = Math.max(0, (b.age - b.life + 0.09) / 0.09); at[i * 4] = b.x; at[i * 4 + 1] = b.y; at[i * 4 + 2] = b.z; at[i * 4 + 3] = b.size * grow * (1 + end * 0.5) * (end > 0.7 ? 0 : 1); own[i] = b.own; });      // it swells a last time, and is gone
        geometry.instanceCount = live.length; if (live.length) geometry.attributes.at.needsUpdate = geometry.attributes.own.needsUpdate = true;
      } };
  };

  HOME.whirl = function (THREE) {
    const all = { time: { value: 0 }, strong: { value: 0 }, tone: { value: new THREE.Vector3(1.0, 0.95, 0.86) }, unrest: { value: window.P3.unrest(THREE) } }, group = new THREE.Group();
    const look = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: all,
      vertexShader: "attribute float own; uniform float time; varying vec2 vUv; varying float vOwn, vEdge, vFar; void main() { vUv = uv; vOwn = own; vec3 p = position; float up = uv.y; p.x += sin(time * 2.1 + up * 3.0) * 0.38 * up; p.z += cos(time * 1.7 + up * 2.6) * 0.38 * up; vec4 m = modelViewMatrix * vec4(p, 1.0); vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-m.xyz))); vFar = -m.z; gl_Position = projectionMatrix * m; }",
      fragmentShader: `varying vec2 vUv; varying float vOwn, vEdge, vFar; uniform float time, strong; uniform vec3 tone; uniform sampler2D unrest;
        void main() {
          float u = vUv.x, v = vUv.y, a = texture2D(unrest, vec2(u + time * (0.62 - 0.10 * vOwn), v * 1.15 + u - time * 0.16 + vOwn * 0.37)).r, b = texture2D(unrest, vec2(u * 2.0 + time * 1.25, v * 1.7 + u * 2.0 - time * 0.28 + vOwn * 0.7)).r;      // streaks that wind round and up
          float body = smoothstep(0.36, 0.92, a * 0.62 + b * 0.42) * smoothstep(0.0, 0.10, v) * (1.0 - smoothstep(0.45, 1.0, v)) * smoothstep(0.02, 0.30, vEdge) * (1.1 - 0.7 * vEdge) * smoothstep(1.5, 6.0, vFar);      // air: thickest at its edges, where one looks through most of it
          vec3 c = mix(tone * 0.58, tone, b);
          gl_FragColor = vec4(c, body * 0.36 * strong);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const parts = [0, 1, 2].map(function (n) { const g = new THREE.CylinderGeometry(3.3 - n * 0.75, 0.95 - n * 0.16, 7.6 - n * 0.7, 48, 14, true); g.translate(0, 3.9 - n * 0.35, 0); const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) { const k = uv.getY(i), r = Math.hypot(p.getX(i), p.getZ(i)) || 1, wide = (0.95 - n * 0.16) + (2.35 - n * 0.55) * Math.pow(k, 1.7); p.setX(i, p.getX(i) / r * wide); p.setZ(i, p.getZ(i) / r * wide); } g.setAttribute("own", new THREE.Float32BufferAttribute(new Float32Array(p.count).fill(n + 1), 1)); return g; });
    const mesh = new THREE.Mesh(window.P3.geometry.mergeGeometries(parts), look); mesh.frustumCulled = false; mesh.renderOrder = 11; group.add(mesh); group.visible = false;
    return { group: group, tint: function (tone) { all.tone.value.fromArray(tone || [1.0, 0.95, 0.86]); }, step: function (seconds, strong) { all.time.value = seconds; all.strong.value = strong; group.visible = strong > 0.01; group.scale.set(0.6 + 0.4 * strong, 0.25 + 0.75 * strong, 0.6 + 0.4 * strong); } };
  };

  HOME.sock = function (THREE) {
    const group = new THREE.Group(), print = HOME.paint(THREE, 64, 256, function (g) { g.fillStyle = "#f3ead8"; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? "#d9502f" : "#2f6f8f"; g.fillRect(0, 22 + i * 26, 64, 13); } g.fillStyle = "#d9502f"; g.fillRect(0, 226, 64, 30); g.globalAlpha = 0.12; g.fillStyle = "#000"; for (let i = 0; i < 64; i += 4) g.fillRect(i, 0, 1.5, 256); });
    const cloth = new THREE.MeshStandardMaterial({ map: print, roughness: 0.96, side: THREE.DoubleSide }), at = function (list) { return new THREE.CatmullRomCurve3(list.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); })); };
    const curve = at([[0, 0, 0], [0.05, 0.05, 0.35], [-0.03, 0.10, 0.72], [0.03, 0.06, 1.02], [0.24, 0.05, 1.24], [0.52, 0.06, 1.30]]), geometry = new THREE.TubeGeometry(curve, 26, 0.17, 12), p = geometry.attributes.position, uv = geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) { const v = uv.getX(i); p.setY(i, Math.max(-0.05, (p.getY(i) - 0.05) * (0.55 + 0.25 * v) + 0.06)); uv.setXY(i, uv.getY(i), 1 - v); }
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, cloth), tip = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10).scale(1, 0.75, 1), new THREE.MeshStandardMaterial({ color: 0xd9502f, roughness: 0.96 })); tip.position.set(0.52, 0.055, 1.30);
    [mesh, tip].forEach(function (m) { m.castShadow = m.receiveShadow = true; group.add(m); }); group.position.set(0.12, 0.06, 0.72); group.visible = false;
    return { group: group, step: function (seconds, wild) { group.rotation.y = 0.35 * Math.sin(seconds * 21) * wild; group.rotation.x = -0.10 * wild * Math.abs(Math.sin(seconds * 27)); } };
  };

  HOME.coin = function (THREE, who) {
    const group = new THREE.Group(), canvas = document.createElement("canvas"), g = canvas.getContext("2d"), family = getComputedStyle(document.body).fontFamily, name = String(who.nickname || who.username || "?"); canvas.width = canvas.height = 256;
    const face = new THREE.CanvasTexture(canvas); face.colorSpace = THREE.SRGBColorSpace;
    let gone = false;
    let photo = null; const P3 = window.P3;
    const draw = function (secret) {                               // secret: another picture of the game shows nothing from the viewers' platform (static/js/pictures.js), and the coin is in every picture
      const picture = secret ? null : photo; g.fillStyle = "#e8b429"; g.fillRect(0, 0, 256, 256); g.lineWidth = 6; g.strokeStyle = "#a8740f"; g.beginPath(); g.arc(128, 128, 104, 0, TAU); g.stroke(); g.strokeStyle = "#ffe48a"; g.lineWidth = 3; g.beginPath(); g.arc(128, 128, 110, 0, TAU); g.stroke();
      if (picture) { g.save(); g.beginPath(); g.arc(128, 128, 96, 0, TAU); g.clip(); g.drawImage(picture, 32, 32, 192, 192); g.restore(); }
      else if (secret) { g.fillStyle = "#8a5c06"; g.beginPath(); for (let n = 0; n < 10; n++) { const a = n * Math.PI / 5 - Math.PI / 2, r = n % 2 ? 30 : 72; g.lineTo(128 + Math.cos(a) * r, 130 + Math.sin(a) * r); } g.closePath(); g.fill(); }
      else { g.fillStyle = "#8a5c06"; g.font = "900 130px " + family; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText((Array.from(name)[0] || "?").toUpperCase(), 128, 138); }
      face.needsUpdate = true;
    };
    const names = P3 && P3.names, forget = names && names.face ? names.face(draw) : function () {}; draw(!!(names && names.secret));
    if (who.avatar_url) { const picture = new Image(); picture.crossOrigin = "anonymous"; picture.addEventListener("load", function () { if (!gone) { photo = picture; draw(!!(names && names.secret)); } }); picture.src = who.avatar_url; }
    const gold = new THREE.MeshStandardMaterial({ color: 0xe9b32a, roughness: 0.28, metalness: 0.85, emissive: 0x3a2600, emissiveIntensity: 0.5 }), side = new THREE.MeshStandardMaterial({ map: face, roughness: 0.35, metalness: 0.35, emissive: 0xffffff, emissiveMap: face, emissiveIntensity: 0.16 });
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.07, 48), [gold, side, side]); coin.castShadow = coin.receiveShadow = true; group.add(coin);
    return { group: group, coin: coin, away: function () { gone = true; forget(); face.dispose(); gold.dispose(); side.dispose(); coin.geometry.dispose(); } };
  };

  /** layers: what HOME.robot's empty() gives: [{ colour: [r, g, b], much }], the oldest first. */
  HOME.puck = function (THREE, layers, turf) {
    const total = layers.reduce(function (sum, layer) { return sum + layer.much; }, 0) || 1, css = function (c, k) { return "rgb(" + c.map(function (v) { return Math.round(255 * Math.pow(Math.max(0, Math.min(1, v * k)), 1 / 2.2)); }).join(",") + ")"; };
    const speck = function (g, w, h, n) { for (let i = 0; i < n; i++) { g.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.16)"; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * (turf ? 14 : 3), 1 + Math.random() * 2); } };
    const strata = HOME.paint(THREE, 512, 128, function (g) {
      let from = 0;
      layers.forEach(function (layer, n) { g.fillStyle = css(layer.colour, 1); g.beginPath(); g.moveTo(0, 128); for (let x = 0; x <= 512; x += 8) g.lineTo(x, 128 - from * 128 - (n ? Math.sin(x / 512 * TAU * (2 + n % 3) + n * 1.7) * 3 + Math.sin(x / 512 * TAU * 7 + n) * 1.5 : 0)); g.lineTo(512, 0); g.lineTo(0, 0); g.closePath(); g.fill(); from += layer.much / total; });
      speck(g, 512, 128, 1500);
    }), last = layers.length ? layers[layers.length - 1].colour : [0.4, 0.38, 0.35], top = HOME.paint(THREE, 256, 256, function (g) { g.fillStyle = css(last, 1); g.fillRect(0, 0, 256, 256); speck(g, 256, 256, 1600); g.strokeStyle = "rgba(0,0,0,.16)"; g.lineWidth = 5; [58, 92].forEach(function (r) { g.beginPath(); g.arc(128, 128, r, 0, TAU); g.stroke(); }); });
    strata.wrapS = THREE.RepeatWrapping;
    const R = 0.54, H = 0.52, wall = new THREE.LatheGeometry(HOME.rounded(THREE, [[R - 0.07, -H / 2], [R, -H / 2, 0.07], [R, H / 2, 0.07], [R - 0.07, H / 2]], 4), 48), p = wall.attributes.position, uv = wall.attributes.uv; for (let i = 0; i < p.count; i++) uv.setY(i, p.getY(i) / H + 0.5);
    const group = new THREE.Group(), pressed = new THREE.MeshStandardMaterial({ map: strata, bumpMap: strata, bumpScale: 1.5, roughness: 0.95 }), lid = new THREE.MeshStandardMaterial({ map: top, bumpMap: top, bumpScale: 1.5, roughness: 0.95 });
    [new THREE.Mesh(wall, pressed), new THREE.Mesh(new THREE.CircleGeometry(R - 0.068, 48).rotateX(-Math.PI / 2).translate(0, H / 2, 0), lid), new THREE.Mesh(new THREE.CircleGeometry(R - 0.068, 48).rotateX(Math.PI / 2).translate(0, -H / 2, 0), lid)].forEach(function (m) { m.castShadow = m.receiveShadow = true; group.add(m); });
    group.userData.away = function () { group.children.forEach(function (m) { m.geometry.dispose(); }); [strata, top, pressed, lid].forEach(function (one) { one.dispose(); }); };
    return group;
  };

  HOME.disco = function (THREE, high) {
    const light = new THREE.SpotLight(0xffffff, 0, 70, 1.25, 0.25, 0.7), colours = ["#ff3d7f", "#38bdf8", "#facc15", "#4ade80", "#a855f7", "#fb923c", "#ffffff"];
    light.map = HOME.paint(THREE, 512, 512, function (g) { g.fillStyle = "#07060c"; g.fillRect(0, 0, 512, 512); for (let ring = 0; ring < 8; ring++) { const many = 3 + ring * 5; for (let n = 0; n < many; n++) { const a = n / many * TAU + ring * 0.7, r = 14 + ring * 33, x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r, spot = g.createRadialGradient(x, y, 0, x, y, 13); spot.addColorStop(0, colours[(n + ring) % 7]); spot.addColorStop(0.6, colours[(n + ring) % 7]); spot.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = spot; g.fillRect(x - 14, y - 14, 28, 28); } } });
    light.position.set(0, high, 0); light.visible = false;                                         // it casts no shadow: a graphics card must allow a surface 16 pictures and no more, and a floor that mirrors has nearly all of them already
    return { light: light, step: function (seconds, strong) { light.visible = strong > 0.01; light.intensity = 230 * strong; light.target.position.set(Math.sin(seconds * 0.9) * 3.6, 0, Math.cos(seconds * 1.15) * 3.6); } };
  };

  HOME.soccerball = function (THREE) {
    if (shared.ball) return shared.ball; const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position, five = [], six = [], v = function (i) { return [ico.getX(i), ico.getY(i), ico.getZ(i)]; };
    for (let i = 0; i < ico.count; i++) { const p = v(i); if (!five.some(function (q) { return p[0] * q[0] + p[1] * q[1] + p[2] * q[2] > 0.99; })) five.push(p); } for (let i = 0; i < ico.count; i += 3) { const a = v(i), b = v(i + 1), c = v(i + 2), m = [0, 1, 2].map(function (k) { return a[k] + b[k] + c[k]; }), l = Math.hypot(m[0], m[1], m[2]); six.push(m.map(function (n) { return n / l; })); }
    const W = 768, H = 384, tone = document.createElement("canvas"), deep = document.createElement("canvas"); tone.width = deep.width = W; tone.height = deep.height = H; const g = tone.getContext("2d"), e = deep.getContext("2d"), A = g.createImageData(W, H), B = e.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (x + 0.5) / W * TAU, t = (y + 0.5) / H * Math.PI, n = [-Math.cos(p) * Math.sin(t), Math.cos(t), Math.sin(p) * Math.sin(t)]; let one = 0, two = 0, dark = false; const see = function (list, far, is) { list.forEach(function (c) { const s = (n[0] * c[0] + n[1] * c[1] + n[2] * c[2]) / far; if (s > one) { two = one; one = s; dark = is; } else if (s > two) two = s; }); }; see(five, 0.9394, true); see(six, 0.9149, false);
      const seam = Math.min(1, (one - two) / 0.022), i = (y * W + x) * 4, k = (0.62 + 0.38 * Math.min(1, seam * 2)) * (0.96 + 0.05 * Math.sin(x * 0.9) * Math.sin(y * 1.1)); (dark ? [30, 32, 38] : [240, 239, 233]).forEach(function (c, j) { A.data[i + j] = c * k; }); A.data[i + 3] = 255; const h = 255 * Math.pow(seam, 0.4); B.data[i] = B.data[i + 1] = B.data[i + 2] = h; B.data[i + 3] = 255; }
    g.putImageData(A, 0, 0); e.putImageData(B, 0, 0); const map = new THREE.CanvasTexture(tone), bump = new THREE.CanvasTexture(deep); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    shared.ball = { geometry: new THREE.SphereGeometry(1, 40, 28), look: new THREE.MeshPhysicalMaterial({ map: map, bumpMap: bump, bumpScale: 2.2, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }) }; return shared.ball;
  };
})();
