/* The sky over a garden: a sun that really travels from morning to evening, clouds that take its colour, dusk, stars and a moon. The trees
   on the horizon come from a photograph (its own sky is cut out), so they stand there in every light. Everything below is lit by it: one
   light with shadows is the sun by day and the moon by night, and the surroundings (what shines back in smooth things) follow in small steps.

   HOME.sky(THREE, kit, { photo, turn, inside }) gives          (inside: a room is lit by its own walls, HOME.probe, not by the whole sky)
     hour                   0 to 24; set it with at(hour)
     sun                    the direction the light comes from (one vector that keeps being changed: grass and leaves hold on to it)
     shine                  the colour and strength of that light, 1: a bright day (kept likewise)
     around                 what comes from the whole sky (kept likewise): the simple light of grass and leaves
     uniforms               what the sky is painted with: the sea mirrors it (home_sea.js)
     night                  0: day, 1: deep night: how much lamps, fire and fireflies count
     step(dt, time)         once a frame
     place(inside, mood)    another place; mood: { bare: no trees on the horizon, black: the sky of a moon, clouds: 0 to 1, high, low: what colours it is tinted in above and at the horizon,
                            haze: [r, g, b, how thick] over the horizon, ground: the colour of the land }
   HOME.fire(THREE)         a wood fire: { group, step(time, strength) }
   HOME.fairy(THREE, ways)  strings of small lamps; ways: [from, to, sag, how many lamps]; { group, step(time, strength) }
   HOME.fireflies(THREE, count, width, depth, random) */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;
  const ramp = function (from, to, x) { const t = Math.max(0, Math.min(1, (x - from) / (to - from))); return t * t * (3 - 2 * t); };

  /** The photograph without its sky: what is left are trees, and how much of the sky can be seen past them (alpha). */
  function cut(THREE, photo) {
    const w = photo.image.width, h = photo.image.height, d = photo.image.data, n = d.length / (w * h), half = d instanceof Uint16Array, out = new Uint16Array(w * h * 4), sky = new Float32Array(w * h), read = THREE.DataUtils.fromHalfFloat, write = THREE.DataUtils.toHalfFloat;
    for (let row = 0; row < h; row++) for (let c = 0; c < w; c++) {
      const i = (row * w + c) * n, up = (0.5 - (row + 0.5) / h) * 180, r = half ? read(d[i]) : d[i], g = half ? read(d[i + 1]) : d[i + 1], b = half ? read(d[i + 2]) : d[i + 2], light = r * 0.3 + g * 0.59 + b * 0.11;
      sky[row * w + c] = up < -1 ? 0 : ramp(0.22, 0.62, light * (b > g * 1.02 ? 1.7 : 0.85)) * ramp(-1, 3, up);
      const calm = light > 0.5 ? 0.5 / light : 1;                 // leaves in front of the sun are no lamps
      out[(row * w + c) * 4] = write(r * calm); out[(row * w + c) * 4 + 1] = write(g * calm); out[(row * w + c) * 4 + 2] = write(b * calm);
    }
    // Softened a little, as a lens does with what is far away: without this the edges of the leaves are steps
    const read4 = function (row, c, k) { const i = row * w + (c + w) % w; return k === 3 ? sky[i] : read(raw[i * 4 + k]); }, raw = out.slice(), PART = [0.0625, 0.25, 0.375, 0.25, 0.0625], line = new Float32Array(w * h * 4);
    for (let row = 0; row < h; row++) for (let c = 0; c < w; c++) for (let k = 0; k < 4; k++) { let sum = 0; for (let n = -2; n <= 2; n++) sum += read4(row, c + n, k) * PART[n + 2]; line[(row * w + c) * 4 + k] = sum; }
    for (let row = 0; row < h; row++) for (let c = 0; c < w; c++) for (let k = 0; k < 4; k++) { let sum = 0; for (let n = -2; n <= 2; n++) sum += line[(Math.max(0, Math.min(h - 1, row + n)) * w + c) * 4 + k] * PART[n + 2]; out[(row * w + c) * 4 + k] = write(sum); }
    const map = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    map.flipY = photo.flipY; map.wrapS = THREE.RepeatWrapping; map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
    return map;
  }

  HOME.sky = function (THREE, kit, o) {
    const P3 = window.P3, scene = kit.scene, sun = new THREE.Vector3(), shine = new THREE.Vector3(1, 1, 1), around_ = new THREE.Vector3(), light = new THREE.DirectionalLight(0xffffff, 5), all = {
      trees: { value: cut(THREE, o.photo) }, unrest: { value: P3.unrest(THREE) }, turn: { value: o.turn || 0 }, sunAt: { value: new THREE.Vector3() }, moonAt: { value: new THREE.Vector3(0.50, 0.42, -0.76).normalize() }, day: { value: 1 }, dusk: { value: 0 }, night: { value: 0 }, time: { value: 0 }, treeLit: { value: new THREE.Vector3(1, 1, 1) }, plain: { value: 0 },
      bare: { value: 0 }, airless: { value: 0 }, cloudy: { value: 1 }, tintHigh: { value: new THREE.Vector3(1, 1, 1) }, tintLow: { value: new THREE.Vector3(1, 1, 1) }, haze: { value: new THREE.Vector4(1, 1, 1, 0) },
    };
    const look = function (plain) {
      return new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: Object.assign({}, all, { plain: { value: plain } }),
        vertexShader: "varying vec3 way; void main() { way = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }",
        fragmentShader: `
          varying vec3 way; uniform sampler2D trees, unrest; uniform vec3 sunAt, moonAt, treeLit; uniform float turn, day, dusk, night, time, plain, bare, airless, cloudy; uniform vec3 tintHigh, tintLow; uniform vec4 haze;
          float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float cloud(vec2 p) { return texture2D(unrest, p).r * 0.55 + texture2D(unrest, p * 2.7 + 0.31).r * 0.28 + texture2D(unrest, p * 7.1 + 0.77).r * 0.17; }
          void main() {
            vec3 to = normalize(way); float up = max(0.0, to.y), low = pow(1.0 - up, 5.0), towards = max(0.0, dot(to, sunAt)), side = 0.5 + 0.5 * dot(normalize(to.xz + 1e-4), normalize(sunAt.xz + 1e-4));
            vec3 blue = mix(vec3(0.085, 0.215, 0.56), vec3(0.50, 0.66, 0.86), low);
            vec3 red = mix(vec3(0.075, 0.095, 0.27), mix(vec3(0.24, 0.11, 0.22), vec3(0.74, 0.185, 0.022), side * side), pow(1.0 - up, 2.6));
            vec3 black = mix(vec3(0.0050, 0.0110, 0.036), vec3(0.026, 0.050, 0.110), low);
            vec3 sky = blue * day * (1.0 - 0.75 * dusk) + red * dusk + black * (0.25 + 0.75 * night);
            sky *= mix(tintHigh, tintLow, low) * (1.0 - airless); sky = mix(sky, haze.rgb * (day * (1.0 - 0.5 * dusk) + 0.45 * dusk + 0.03 * night), haze.a * exp(-up * 7.0)); float lights = max(night, airless);
            sky += (1.0 - airless) * mix(vec3(1.0, 0.78, 0.50), vec3(1.0, 0.36, 0.08), dusk) * (pow(towards, 6.0) * 0.16 + pow(towards, 48.0) * 0.6) * (day * (1.0 - 0.6 * dusk) + dusk * 0.8);
            vec2 at = to.xz / (up + 0.16); float much = cloud(at * 0.052 - vec2(time * 0.0011, time * 0.0004)), body = smoothstep(0.50, 0.70, much) * smoothstep(0.02, 0.20, up) * cloudy, thick = smoothstep(0.54, 0.80, much);
            vec3 lit = vec3(1.0, 0.97, 0.93) * day * (1.0 - 0.85 * dusk) * (0.98 - 0.36 * thick) + mix(vec3(0.22, 0.10, 0.20), vec3(0.86, 0.205, 0.050), side) * dusk * (1.0 - 0.5 * thick) + vec3(0.020, 0.030, 0.055) * night;
            lit += mix(vec3(1.0, 0.8, 0.55), vec3(0.8, 0.22, 0.03), dusk) * pow(towards, 10.0) * (1.0 - thick) * (day * 0.7 + dusk);
            if (plain < 0.5) {
              sky += mix(vec3(60.0, 48.0, 30.0), vec3(26.0, 9.0, 1.6), dusk) * smoothstep(0.99945, 0.99985, dot(to, sunAt)) * max(day, dusk);
              vec3 cell = floor(to * 170.0), spot = fract(to * 170.0) - 0.5; float star = hash(cell);
              sky += vec3(0.85, 0.92, 1.0) * step(0.9925, star) * smoothstep(0.42, 0.05, length(spot)) * (0.35 + 2.2 * pow(fract(star * 913.7), 6.0)) * (0.75 + 0.25 * sin(time * (1.0 + 3.0 * fract(star * 77.0)) + star * 90.0)) * lights * smoothstep(0.0, 0.25, up + 0.25 * airless);
              float toMoon = dot(to, moonAt);
              vec3 across = normalize(cross(moonAt, vec3(0.0, 1.0, 0.0))), over = cross(across, moonAt); vec2 face = vec2(dot(to, across), dot(to, over)) / 0.036;
              float round_ = smoothstep(1.0, 0.94, length(face)) * step(0.0, toMoon), sea = texture2D(unrest, face * 0.16 + 0.2).r;
              sky = mix(sky, vec3(1.9, 1.95, 2.0) * (0.55 + 0.6 * smoothstep(0.30, 0.62, sea)) * (1.0 - 0.25 * dot(face, face)), round_ * night * (1.0 - airless));
              sky += vec3(0.30, 0.38, 0.55) * (pow(max(0.0, toMoon), 220.0) * 0.55 + pow(max(0.0, toMoon), 24.0) * 0.10) * night * (1.0 - airless);
            }
            sky = mix(sky, lit, body * 0.85);
            float c = cos(turn), s = sin(turn); vec3 there = vec3(to.x * c - to.z * s, to.y, to.x * s + to.z * c);
            vec4 tree = textureLod(trees, vec2(atan(there.z, there.x) * 0.15915494 + 0.5, asin(clamp(there.y, -1.0, 1.0)) * 0.31830989 + 0.5), 0.0);
            gl_FragColor = vec4(mix(tree.rgb * treeLit + sky * 0.03, sky, max(tree.a, bare)), 1.0);
          }` });
    };
    const ball = new THREE.SphereGeometry(1, 48, 32), dome = new THREE.Mesh(ball, look(0)); dome.frustumCulled = false; dome.renderOrder = 100;      // last, so that it is only worked out where nothing stands in front of it
    scene.add(dome);
    const around = new THREE.Scene(), copy = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), look(1)), field = new THREE.Mesh(new THREE.CircleGeometry(10, 24), new THREE.MeshBasicMaterial()); copy.frustumCulled = false; field.rotation.x = -Math.PI / 2; field.position.y = -1.2; around.add(copy, field);
    const maker = new THREE.PMREMGenerator(kit.renderer); let made = null, madeAt = -99;
    light.castShadow = true; light.shadow.mapSize.set(4096, 4096); light.shadow.bias = -0.0004; light.shadow.normalBias = 0.04; scene.add(light);

    let field_ = null;                                            // the colour of the ground in what is mirrored, where that is no meadow
    const low = new THREE.Color(0xff8436), warm = new THREE.Color(0xffd29a), high = new THREE.Color(0xfff0dc), moon = new THREE.Color(0x9cb6ff), colour = new THREE.Color();
    const sky = {
      hour: 12, uniforms: all, inside: !!o.inside, sun: sun, shine: shine, around: around_, night: 0, dusk: 0, light: light, dome: dome,
      at: function (hour) {
        sky.hour = ((hour % 24) + 24) % 24;
        const lift = Math.sin((sky.hour - 6) / 12 * Math.PI) * 1.02, round = (sky.hour - 16.2) * 0.236 - 2.304, day = ramp(-0.02, 0.36, lift), dusk = ramp(-0.26, 0.0, lift) * (1 - ramp(0.10, 0.42, lift)), night = 1 - ramp(-0.26, -0.03, lift);
        all.sunAt.value.set(Math.cos(round) * Math.cos(lift), Math.sin(lift), Math.sin(round) * Math.cos(lift));
        all.day.value = day; all.dusk.value = dusk; all.night.value = night; sky.night = night; sky.dusk = dusk;
        const strong = ramp(-0.01, 0.16, lift) * (0.72 + 0.28 * ramp(0.1, 0.6, lift));
        if (lift > -0.03) { sun.copy(all.sunAt.value); if (sun.y < 0.07) { sun.y = 0.07; sun.normalize(); } colour.copy(low).lerp(warm, ramp(0.02, 0.26, lift)).lerp(high, ramp(0.3, 0.85, lift)); light.intensity = 5.2 * strong; shine.set(colour.r, colour.g, colour.b).multiplyScalar(strong); }
        else { sun.copy(all.moonAt.value); colour.copy(moon); light.intensity = 1.7 * ramp(0.05, 0.24, -lift); shine.set(colour.r, colour.g, colour.b).multiplyScalar(0.24 * ramp(0.05, 0.24, -lift)); }
        light.color.copy(colour); light.position.copy(sun).multiplyScalar(60);
        const plain = day * (1 - 0.8 * dusk); all.treeLit.value.set(0.95 * plain + 0.34 * dusk + 0.045, 0.95 * plain + 0.19 * dusk + 0.065, 0.92 * plain + 0.17 * dusk + 0.110);
        around_.set(0.40 * day + 0.46 * dusk + 0.022, 0.46 * day + 0.34 * dusk + 0.036, 0.54 * day + 0.36 * dusk + 0.070);
        if (field_) field.material.color.setRGB(field_[0] * (day + 0.7 * dusk + 0.02), field_[1] * (day + 0.7 * dusk + 0.02), field_[2] * (day + 0.7 * dusk + 0.02)); else field.material.color.setRGB(0.055 * day + 0.045 * dusk + 0.001, 0.095 * day + 0.045 * dusk + 0.002, 0.022 * day + 0.022 * dusk + 0.002);
        if (!sky.inside && Math.abs(sky.hour - madeAt) > (dusk > 0.05 ? 0.06 : 0.2)) {      // what is mirrored and what comes from all around, anew; in small steps, so nobody sees them
          madeAt = sky.hour; const before = made; made = maker.fromScene(around, 0, 0.1, 40); scene.environment = made.texture; if (before) before.dispose();
        }
      },
      step: function (dt, time) { all.time.value = time; },
      /** Another place: whether it is a room (which takes its own light, HOME.probe), and what is mirrored is made anew. */
      place: function (inside, mood) {
        const m = mood || {}, three = function (to, a) { to.fromArray(a || [1, 1, 1]); }; sky.inside = inside; madeAt = -99; field_ = m.ground || null;
        all.bare.value = m.bare ? 1 : 0; all.airless.value = m.black ? 1 : 0; all.cloudy.value = m.clouds === undefined ? 1 : m.clouds; three(all.tintHigh.value, m.high); three(all.tintLow.value, m.low); all.haze.value.fromArray(m.haze || [1, 1, 1, 0]);
      },
    };
    scene.background = null;
    return sky;
  };

  HOME.fire = function (THREE, o) {
    const P3 = window.P3, group = new THREE.Group(), all = { time: { value: 0 }, strong: { value: 0 }, unrest: { value: P3.unrest(THREE) } };
    const flame = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: all,
      vertexShader: "attribute float own; varying vec2 vUv; varying float vOwn; void main() { vUv = uv; vOwn = own; vec4 at = modelViewMatrix * vec4(0.0, position.y, 0.0, 1.0); vec4 side = viewMatrix * vec4(position.x * cos(own * 2.1) , 0.0, position.x * sin(own * 2.1), 0.0); at.xyz += side.xyz * 0.4 + vec3(position.x, 0.0, 0.0) * 0.6; gl_Position = projectionMatrix * at; }",
      fragmentShader: `varying vec2 vUv; varying float vOwn; uniform float time, strong; uniform sampler2D unrest;
        void main() {
          vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y); float t = time * (0.55 + 0.1 * vOwn) + vOwn * 3.7;
          float a = texture2D(unrest, vec2(p.x * 0.16 + vOwn * 0.3, p.y * 0.20 - t * 0.42)).r, b = texture2D(unrest, vec2(p.x * 0.36 - vOwn * 0.2, p.y * 0.46 - t * 0.85)).r;
          p.x += (a - 0.5) * 1.1 * p.y; float wide = 0.62 * pow(max(0.0, 1.0 - p.y), 0.65) * smoothstep(-0.02, 0.22, p.y + 0.05), body = smoothstep(wide, wide * 0.15, abs(p.x)) * smoothstep(0.02, 0.55, a * 0.65 + b * 0.75 - p.y * 0.62 + 0.10);
          vec3 c = mix(vec3(1.7, 0.30, 0.03), vec3(2.6, 1.25, 0.28), smoothstep(0.25, 0.95, body * (1.15 - p.y * 0.7)));
          gl_FragColor = vec4(c * body * strong, body * strong);
          #include <tonemapping_fragment>
        }` });
    const parts = []; for (let n = 0; n < 4; n++) { const g = new THREE.PlaneGeometry(2.7 - n * 0.25, 3.3 - n * 0.45); g.translate((n - 1.5) * 0.16, 1.75 - n * 0.22, 0); g.setAttribute("own", new THREE.Float32BufferAttribute(new Float32Array(4).fill(n + 1), 1)); parts.push(g); }
    const flames = new THREE.Mesh(P3.geometry.mergeGeometries(parts), flame); flames.frustumCulled = false; group.add(flames);
    const bark = o && o.bark ? o.bark.clone() : new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 1 }), logs = []; bark.emissive.set(0xff4a0c); bark.emissiveIntensity = 0; if (o && o.bark) bark.color.set(0x6a584c);
    for (let n = 0; n < 5; n++) { const r = 0.16 + 0.03 * Math.sin(n * 3), g = new THREE.CylinderGeometry(r * 0.9, r * 1.1, 1.9, 16, 6), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), q = 1 + 0.10 * Math.sin(a * 2 + n + p.getY(i) * 2) + 0.06 * Math.sin(a * 5 - p.getY(i) * 3); p.setX(i, p.getX(i) * q); p.setZ(i, p.getZ(i) * q); uv.setXY(i, uv.getX(i) + n * 0.3, uv.getY(i) * 1.4); } g.computeVertexNormals(); g.rotateZ(1.18); g.translate(0.36, 0.42, 0); g.rotateY(n / 5 * TAU + 0.3); logs.push(g); }
    const wood = new THREE.Mesh(P3.geometry.mergeGeometries(logs), bark); wood.castShadow = wood.receiveShadow = true; group.add(wood);
    const light = new THREE.PointLight(0xff8a35, 0, 26, 1.7); light.position.y = 1.5; group.add(light);
    return { group: group, light: light, step: function (time, strong) {
      const flick = 0.84 + 0.10 * Math.sin(time * 6.3) + 0.05 * Math.sin(time * 10.7 + 1) + 0.03 * Math.sin(time * 17.3 + 2);      // a fire that breathes: never more than three flashes in a second
      all.time.value = time; all.strong.value = strong; flames.visible = strong > 0.01; bark.emissiveIntensity = 0.10 * strong * flick; light.intensity = 130 * strong * flick; light.position.x = Math.sin(time * 7.3) * 0.12; light.position.z = Math.cos(time * 6.1) * 0.12;
    } };
  };

  HOME.fairy = function (THREE, ways) {
    const P3 = window.P3, group = new THREE.Group(), wires = [], places = [];
    ways.forEach(function (way) {
      const at = function (t) { return new THREE.Vector3(way[0][0] + (way[1][0] - way[0][0]) * t, way[0][1] + (way[1][1] - way[0][1]) * t - way[2] * 4 * t * (1 - t), way[0][2] + (way[1][2] - way[0][2]) * t); }, line = []; for (let i = 0; i <= 24; i++) line.push(at(i / 24));
      wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 40, 0.022, 5)); for (let i = 1; i <= way[3]; i++) places.push(at(i / (way[3] + 1)));
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.8 }), glass = new THREE.MeshStandardMaterial({ color: 0xfff3dd, roughness: 0.2, emissive: 0xffb45a, emissiveIntensity: 0 }), bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 14, 10), glass, places.length), caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.065, 0.14, 10), dark, places.length), m = new THREE.Matrix4(), c = new THREE.Color();
    places.forEach(function (p, n) { bulbs.setMatrixAt(n, m.makeTranslation(p.x, p.y - 0.24, p.z)); caps.setMatrixAt(n, m.makeTranslation(p.x, p.y - 0.08, p.z)); bulbs.setColorAt(n, c.setRGB(1, 1, 1)); });
    group.add(new THREE.Mesh(P3.geometry.mergeGeometries(wires), dark), bulbs, caps); bulbs.computeBoundingSphere(); caps.computeBoundingSphere();
    return { group: group, step: function (time, strong) { glass.emissiveIntensity = 3.4 * strong * (0.96 + 0.04 * Math.sin(time * 2.3)); } };
  };

  HOME.fireflies = function (THREE, count, width, depth, random) {
    const at = new Float32Array(count * 3), own = new Float32Array(count), all = { time: { value: 0 }, strong: { value: 0 }, high: { value: 720 } };
    for (let i = 0; i < count; i++) { at.set([(random() - 0.5) * width, 0.7 + random() * random() * 4, (random() - 0.5) * depth], i * 3); own[i] = random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(at, 3)); g.setAttribute("own", new THREE.BufferAttribute(own, 1));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: all,
      vertexShader: "attribute float own; uniform float time, high; varying float lit; void main() { float t = time * (0.22 + own * 0.2) + own * 60.0; vec3 p = position + vec3(sin(t * 1.3) * 1.6 + sin(t * 3.1) * 0.3, sin(t * 2.1 + own * 9.0) * 0.45, cos(t) * 1.5 + sin(t * 2.7) * 0.3); lit = pow(max(0.0, sin(time * (0.7 + own * 0.6) + own * 40.0)), 3.0); vec4 v = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = high * 0.30 / max(0.5, -v.z); }",
      fragmentShader: "varying float lit; uniform float strong; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, core = smoothstep(0.22, 0.05, d), halo = pow(max(0.0, 1.0 - d), 3.0); gl_FragColor = vec4((vec3(2.6, 3.2, 0.9) * core + vec3(0.45, 0.62, 0.10) * halo) * lit * strong, 1.0); }" })); points.frustumCulled = false;
    return { group: points, step: function (time, strong, high) {      // high: how many dots the canvas is high
      all.time.value = time; all.strong.value = strong; all.high.value = high ? high / window.P3.over.value : 1080; points.visible = strong > 0.01; } };
  };
})();
