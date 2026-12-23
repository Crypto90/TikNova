/* What stands out of doors, near and far, for the second 3D game.

   HOME.firs(THREE, places, { random, snow, green })      firs of real boughs: a stem with twigs full of needles, bent by their weight. places: [x, z, high, kind, y] each; snow: how many boughs carry some (0 to 1)
   HOME.likeness(site, group, wide, high)                 a picture of something that stands at 0, 0 (made once, while the place is built), for what is far away
   HOME.woods(site, { kinds, places })                    trees on the horizon by the hundred: kinds: likenesses with { wide, high }; places: [x, y, z, size, kind, tone] each; they always turn to who looks
   HOME.grove(site, { many, near, deep, y, skip })         a wood all round of leafy trees and firs, for any place in the country
   HOME.patched(THREE, { under, over, everyUnder, everyOver, much, where, … })     a material for the ground: snow on stones, moss on slabs …
   HOME.peaks(THREE, { r, deep, high, y, seed, rough, rock, top, line, veil, dip })     mountains all round, r away and deep across: rock where it is steep, top (snow, sand, grass) where something can lie; dip: [angle, how wide] a gap for the sun
   HOME.pebbles(THREE, { count, at, size, tones, random })     a scatter of rounded stones that belong to the ground (nobody sucks them up): at() → [x, y, z] or null
   HOME.logs(THREE, random)                               firewood: { ends } the look of a sawn end; put(b, bark, x, y, z, r, long, turn, tilt) one log into a HOME.batch, its axis along z
   HOME.parkbench(b, wood, iron, { x, z, turn, long })    a bench as they stand in gardens and parks: slats on feet of cast iron, it looks to +z
   HOME.pumpkin(THREE, r, random)                         { group, r }: a ribbed pumpkin with a dry, twisted stalk */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;
  const kept = {};                                                // pictures that every place can share

  /** The ground of two photographed surfaces, one lying on the other in patches (snow on stones, moss on slabs): o: { under, over: [map, nor, arm], everyUnder, everyOver: units a picture covers,
      much: 0 to 1 how much of the upper one, where(x, z) → −1 to 1 (GLSL text with p: more or less of it), tintUnder, tintOver, rough: [under, over], high: how thick it looks } → a material for a flat ground that takes its place from the world */
  HOME.patched = function (THREE, o) {
    const look = new THREE.MeshStandardMaterial({ map: o.under[0], normalMap: o.under[1], roughness: 1, envMapIntensity: o.around === undefined ? 0.7 : o.around }), three = function (c) { return { value: new THREE.Vector3().fromArray(c || [1, 1, 1]) }; }, own = { overMap: { value: o.over[0] }, overNor: { value: o.over[1] }, underNor: { value: o.under[1] }, patchNoise: { value: window.P3.unrest(THREE) }, tintUnder: three(o.tintUnder), tintOver: three(o.tintOver), every: { value: new THREE.Vector2(1 / (o.everyUnder || 6), 1 / (o.everyOver || 6)) }, much: { value: o.much === undefined ? 0.5 : o.much }, dull: { value: new THREE.Vector2().fromArray(o.rough || [0.85, 0.9]) } };
    look.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, own); shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = (modelMatrix * vec4(position, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot; uniform sampler2D overMap, overNor, underNor, patchNoise; uniform vec3 tintUnder, tintOver; uniform vec2 every, dull; uniform float much; float over_; vec3 bent_;")
        .replace("#include <map_fragment>", `vec2 p = vSpot.xz; float n1 = texture2D(patchNoise, p * 0.021).r * 0.55 + texture2D(patchNoise, p * 0.083 + 0.4).r * 0.28 + texture2D(patchNoise, p * 0.41 + 0.7).r * 0.17; vec3 u_ = texture2D(map, p * every.x).rgb, v_ = mix(texture2D(overMap, p * every.y).rgb, texture2D(overMap, mat2(0.8, 0.6, -0.6, 0.8) * p * every.y * 0.47).rgb, 0.45); float crest = dot(u_, vec3(0.33));
          float lies_ = n1 + (much - 0.5) * 0.9 - (crest - 0.4) * 0.16 + 0.5 * (${o.where || "0.0"}); over_ = smoothstep(0.47, 0.535, lies_); float rim_ = smoothstep(0.40, 0.49, lies_) * (1.0 - over_); diffuseColor.rgb = mix(u_ * tintUnder * (1.0 - 0.28 * rim_), v_ * tintOver, over_);
          vec3 nu = texture2D(underNor, p * every.x).xyz * 2.0 - 1.0, no = texture2D(overNor, p * every.y).xyz * 2.0 - 1.0; vec2 slope_ = vec2(dFdx(lies_), dFdy(lies_)); vec3 px = dFdx(vSpot), py = dFdy(vSpot); vec2 g_ = (px.xz * slope_.x + py.xz * slope_.y) / max(1e-5, dot(px.xz, px.xz) + dot(py.xz, py.xz)); bent_ = normalize(vec3(mix(nu.x, no.x, over_), 1.0, -mix(nu.y, no.y, over_)) - vec3(g_.x, 0.0, g_.y) * ${(o.high === undefined ? 2.5 : o.high).toFixed(2)} * smoothstep(0.0, 0.2, over_) * (1.0 - smoothstep(0.8, 1.0, over_)));`)
        .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(bent_, 0.0)).xyz);").replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(dull.x, dull.y, over_);");
    }; look.customProgramCacheKey = function () { return "patched" + (o.where || "") + (o.high || ""); }; return look;
  };

  // ── Firs ──
  const bough = function (THREE, white) {                         // one bough seen from above: the stem goes up the middle, twigs to both sides, needles all round every one of them
    const key = white ? "boughwhite" : "bough"; if (kept[key]) return kept[key];
    let seed = 7; const dice = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const map = HOME.paint(THREE, 512, 512, function (g) {
      g.lineCap = "round"; const twig = function (x, y, a, long, level) {
        const steps = Math.max(3, Math.round(long / 7)); let px = x, py = y;
        for (let n = 0; n < steps; n++) {
          const t = n / steps, nx = px + Math.sin(a) * long / steps, ny = py - Math.cos(a) * long / steps; a += (dice() - 0.5) * 0.09 - (level ? Math.sign(Math.sin(a)) * 0.012 : 0);
          g.strokeStyle = white ? "rgba(236,243,252,1)" : "#4a3420"; g.lineWidth = white ? 13 - level * 3 : (level ? 2.4 : 5) * (1 - t * 0.5); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
          for (let k = 0; k < (white ? 5 : 9); k++) { const side = k % 2 ? 1 : -1, b = a + side * (0.45 + dice() * 0.75), l = (white ? 7 : 12) + dice() * (white ? 8 : 9), qx = px + (nx - px) * dice(), qy = py + (ny - py) * dice(), light = 16 + dice() * 17 + t * 8; g.strokeStyle = white ? "rgba(" + (222 + dice() * 30 | 0) + "," + (232 + dice() * 20 | 0) + ",252,1)" : "hsl(" + (102 + dice() * 26) + "," + (30 + dice() * 18) + "%," + light + "%)"; g.lineWidth = white ? 5 : 2.1; g.beginPath(); g.moveTo(qx, qy); g.lineTo(qx + Math.sin(b) * l, qy - Math.cos(b) * l); g.stroke(); }
          px = nx; py = ny;
        }
      };
      for (let n = 0; n < 13; n++) { const t = n / 13, y = 500 - t * 440, long = (215 * Math.pow(1 - t, 0.75) + 26) * (white ? 0.8 : 1); [-1, 1].forEach(function (s) { const a = s * (0.98 - t * 0.25 + (dice() - 0.5) * 0.14), l = long * (0.8 + dice() * 0.3); twig(256, y, a, l, 1); [0.35, 0.6].forEach(function (u) { if (l > 90) twig(256 + Math.sin(a) * l * u, y - Math.cos(a) * l * u, a - s * 0.75, l * 0.36, 2); }); }); }
      twig(256, 508, 0, 490, 0);
    });
    kept[key] = map; return map;
  };
  HOME.firs = function (THREE, places, o) {
    o = o || {}; const random = o.random || Math.random, group = new THREE.Group(), needles = [], snow = [], trunks = [], P3 = window.P3, mild = o.green ? o.green.map(function (c, n) { return c / [0.055, 0.13, 0.075][n]; }) : [1, 1, 1];
    const fan = function (long, wide, drop, y, a, tone, deep, white) {        // a bough: a sheet that hangs over at its end and to both sides
      const at = [], uv = [], tint = [], index = [], steps = 4, cols = [-1, 0, 1], c = Math.cos(a), s = Math.sin(a);
      for (let n = 0; n <= steps; n++) { const t = n / steps; cols.forEach(function (k) { const out = t * long, x = k * wide, down = drop * (t * t * 1.0 - t * 0.12) + 0.26 * Math.abs(k) * wide * (0.4 + t) - (white ? 0.05 + 0.03 * long * 0.2 : 0); at.push(c * x + s * out, y - down, -s * x + c * out); uv.push(k * 0.5 + 0.5, t); const l = (0.42 + 0.72 * t) * (1 - 0.45 * deep); tint.push(tone[0] * l, tone[1] * l, tone[2] * l); }); if (n < steps) for (let k = 0; k < 2; k++) { const i = n * 3 + k; index.push(i, i + 3, i + 1, i + 1, i + 3, i + 4); } }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3)); g.setIndex(index); g.computeVertexNormals(); return g;
    };
    places.forEach(function (p) {
      const x = p[0], z = p[1], high = p[2], y0 = p[4] || 0, wide = high * (0.23 + random() * 0.05), whorls = Math.round(high * 1.35 + 5), own = 0.85 + random() * 0.3, lean = random() * TAU; trunks.push(new THREE.CylinderGeometry(high * 0.004, high * 0.022, high * 0.98, 9).translate(x, y0 + high * 0.49, z));
      for (let n = 0; n < whorls; n++) {
        const t = n / (whorls - 1), r = wide * Math.pow(1 - t, 0.80) * (0.92 + 0.16 * Math.sin(n * 2.3 + lean)) + high * 0.018, y = y0 + high * (0.07 + 0.90 * t), many = Math.max(4, Math.round(8 - 3.5 * t)), from = random() * TAU;
        for (let k = 0; k < many; k++) {
          const a = from + k / many * TAU + (random() - 0.5) * 0.35, l = r * (0.82 + random() * 0.32), w = Math.min(l * 0.52, 0.30 + l * 0.42), drop = l * (0.46 - 0.62 * t + 0.14 * random()), tone = mild.map(function (c) { return c * own * (0.8 + random() * 0.45); });
          const g = fan(l, w, drop, y + (random() - 0.5) * high * 0.02, a, tone, 0, false); g.translate(x, 0, z); needles.push(g);
          if (r > 0.9) { const under = fan(l * 0.72, w * 0.85, drop * 0.9, y - high * 0.018, a + 0.4, tone, 1, false); under.translate(x, 0, z); needles.push(under); }      // darkness between them
          if (o.snow && random() < o.snow) { const s = fan(l * 0.94, w * 0.92, drop * 0.96, y + 0.02 * r, a, [1, 1, 1], 0, true); s.translate(x, 0, z); snow.push(s); }
        }
      }
      needles.push(fan(high * 0.055, high * 0.012, -high * 0.05, y0 + high * 0.955, 0, mild, 0, false).translate(x, 0, z), fan(high * 0.055, high * 0.012, -high * 0.05, y0 + high * 0.955, 1.6, mild, 0, false).translate(x, 0, z));
    });
    const add = function (list, look) { const m = new THREE.Mesh(P3.geometry.mergeGeometries(list), look); m.castShadow = m.receiveShadow = true; group.add(m); return m; }, cut = { alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, envMapIntensity: 0.5 };
    add(needles, new THREE.MeshStandardMaterial(Object.assign({ map: bough(THREE), roughness: 0.85 }, cut))); add(trunks, new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95 }));
    if (snow.length) add(snow, new THREE.MeshStandardMaterial(Object.assign({ map: bough(THREE, true), roughness: 0.75 }, cut)));
    return group;
  };

  // ── Woods on the horizon ──
  HOME.likeness = function (site, group, wide, high, tone) {
    const THREE = site.THREE, renderer = site.kit.renderer, out = { wide: wide, high: high, map: null }; if (!renderer.setRenderTarget) return out;
    const target = new THREE.WebGLRenderTarget(512, Math.round(512 * high / wide), { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), scene = new THREE.Scene(), eye = new THREE.OrthographicCamera(-wide / 2, wide / 2, high * 0.985, -high * 0.015, 0.1, 200), sun = new THREE.DirectionalLight(0xffffff, 1.7), old = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    sun.position.set(-3, 5, 4); scene.add(group, sun, new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.5)); eye.position.set(0, 0, 90); const keep = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false;
    renderer.setRenderTarget(target); renderer.setClearColor(new THREE.Color().fromArray(tone || [0.1, 0.12, 0.05]), 0); renderer.clear(); renderer.render(scene, eye); renderer.setRenderTarget(old); renderer.setClearColor(clear, alpha); renderer.shadowMap.enabled = keep;
    group.traverse(function (m) { if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach(function (l) { l.dispose(); }); } }); site.trash.push(target); out.map = target.texture; return out;
  };
  /** One scan many times, drawn in one go: places [x, y, z, turn, size (its widest side in units, or [x, y, z] of it), tilt] each; y is where its foot stands. only: which parts of the model; look(material): changes it */
  HOME.many = function (site, name, places, only, change) {
    const THREE = site.THREE; return site.load(name).then(function (item) {
      if (only) item.children.slice().forEach(function (c) { if (!only.test(c.name)) item.remove(c); }); item.position.set(0, 0, 0); item.rotation.set(0, 0, 0); item.scale.setScalar(1); item.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(item), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()), k = 1 / (Math.max(size.x, size.z) || 1), group = new THREE.Group(), base = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z)), d = new THREE.Object3D(); d.rotation.order = "YXZ";
      item.traverse(function (m) { if (!m.isMesh) return; const g = m.geometry.clone().applyMatrix4(m.matrixWorld).applyMatrix4(base), look = change ? change(m.material.clone()) || m.material : m.material, all = new THREE.InstancedMesh(g, look, places.length); places.forEach(function (p, n) { const s = p[4] === undefined ? 1 : p[4]; d.position.set(p[0], p[1], p[2]); d.rotation.set(p[5] || 0, p[3] || 0, 0); if (Array.isArray(s)) d.scale.fromArray(s); else d.scale.setScalar(s); d.updateMatrix(); all.setMatrixAt(n, d.matrix); }); all.castShadow = all.receiveShadow = true; all.computeBoundingSphere(); group.add(all); });
      group.userData.high = size.y * k; site.add(group); return group;
    });
  };
  HOME.woods = function (site, o) {
    const THREE = site.THREE, group = new THREE.Group(), m = new THREE.Matrix4(), c = new THREE.Color(), at = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3();
    o.kinds.forEach(function (kind, k) {
      const mine = o.places.filter(function (p) { return (p[4] || 0) % o.kinds.length === k; }).sort(function (a, b) { return Math.hypot(a[0], a[2]) - Math.hypot(b[0], b[2]); }); if (!mine.length) return;
      const look = new THREE.MeshLambertMaterial({ map: kind.map, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide }), mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.485, 0), look, mine.length);
      look.onBeforeCompile = function (shader) {                   // it stands upright and turns to the eye; its light is that of a round crown
        shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
          vec3 foot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, gone = cameraPosition - foot; vec2 side = normalize(vec2(gone.z, -gone.x));
          float broad = length(instanceMatrix[0].xyz) * sign(instanceMatrix[0].x), tall = length(instanceMatrix[1].xyz); vec3 there = foot + vec3(side.x, 0.0, side.y) * position.x * broad + vec3(0.0, position.y * tall, 0.0);
          vNormal = normalize((viewMatrix * vec4(normalize(vec3(gone.x, 0.0, gone.z)) * 0.55 + vec3(side.x, 0.0, side.y) * position.x * 1.1 + vec3(0.0, 0.62, 0.0), 0.0)).xyz);
          vec4 mvPosition = viewMatrix * vec4(there, 1.0); gl_Position = projectionMatrix * mvPosition;`);
        shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
      };
      look.customProgramCacheKey = function () { return "home-woods"; };
      mine.forEach(function (p, n) { const s = p[3], f = n % 2 ? -1 : 1, t = p[5] || [1, 1, 1]; mesh.setMatrixAt(n, m.compose(at.set(p[0], p[1], p[2]), q, size.set(kind.wide * s * f, kind.high * s, 1))); mesh.setColorAt(n, c.setRGB(t[0], t[1], t[2])); });
      mesh.castShadow = mesh.receiveShadow = false; mesh.frustumCulled = false; group.add(mesh);
    });
    return group;
  };

  /** A country lane along points [x, z]: two ruts with grass between them, `wide` across; look: a surface; y(x, z): the land under it. */
  HOME.trail = function (THREE, points, wide, maps, y, every) {
    const curve = new THREE.CatmullRomCurve3(points.map(function (p) { return new THREE.Vector3(p[0], 0, p[1]); })), long = curve.getLength(), parts = Math.round(long / 0.7), cols = 10, at = [], uv = [], own = [], index = []; for (let k = 0; k <= parts; k++) { const p = curve.getPointAt(k / parts), t = curve.getTangentAt(k / parts); for (let c = 0; c <= cols; c++) { const q = (c / cols - 0.5) * wide, x = p.x + t.z * q, z = p.z - t.x * q, rut = Math.exp(-Math.pow((Math.abs(q) - wide * 0.24) / (wide * 0.10), 2)); at.push(x, y(x, z) + 0.045 - rut * 0.03 * (Math.abs(q) < wide * 0.45 ? 1 : 0), z); uv.push(x / (every || 5), -z / (every || 5)); own.push(c / cols, k / parts * long); if (k && c) { const a = (k - 1) * (cols + 1) + c - 1, b = a + cols + 1; index.push(a, a + 1, b, a + 1, b + 1, b); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("lane", new THREE.Float32BufferAttribute(own, 2)); g.setIndex(index); g.computeVertexNormals(); if (g.attributes.normal.getY(0) < 0) { index.reverse(); g.setIndex(index); g.computeVertexNormals(); }
    const look = new THREE.MeshStandardMaterial({ map: maps[0], normalMap: maps[1], roughness: 0.95, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.5 }); look.onBeforeCompile = function (shader) { shader.uniforms.unrest = { value: window.P3.unrest(THREE) }; shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 lane; varying vec2 vLane;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLane = lane;"); shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vLane; uniform sampler2D unrest;").replace("#include <map_fragment>", "#include <map_fragment>\n{ float n = texture2D(unrest, vMapUv * 0.9).r * 0.6 + texture2D(unrest, vMapUv * 3.7).r * 0.4, q = abs(vLane.x - 0.5) * 2.0, rut = exp(-pow((q - 0.50) / 0.24, 2.0)); diffuseColor.a = smoothstep(0.42, 0.62, rut * 0.95 + (n - 0.5) * 0.9) * smoothstep(1.0, 0.86, q); diffuseColor.rgb *= 0.78 + 0.3 * n; }"); }; look.customProgramCacheKey = function () { return "home-trail"; };
    const m = new THREE.Mesh(g, look); m.receiveShadow = true; return m;
  };
  /** A ring of leafy trees and firs far away. o: { many, near, deep, wide (how much longer along x), y(x, z), skip(x, z), size, tones, firs: 0 to 1 } */
  HOME.grove = function (site, o) {
    const THREE = site.THREE, random = site.random, kinds = (o.tones || [[[0.10, 0.17, 0.035], [0.17, 0.24, 0.05]], [[0.07, 0.13, 0.03], [0.13, 0.19, 0.045]], [[0.12, 0.15, 0.03], [0.24, 0.22, 0.05]]]).map(function (tones) { const own = HOME.foliage(THREE, { sun: new THREE.Vector3(-0.45, 0.7, 0.55), shine: new THREE.Vector3(1, 0.9, 0.7), around: new THREE.Vector3(0.45, 0.46, 0.48) }); own.tree(0, 0, 20, 17, random, { colours: tones }); return HOME.likeness(site, own.group, 25, 25, [tones[0][0], tones[0][1], tones[0][2]]); }), leafy = kinds.length, places = [], share = o.firs === undefined ? 0.25 : o.firs;
    if (share) kinds.push(HOME.likeness(site, HOME.firs(THREE, [[0, 0, 23.5, 1, 0]], { random: random }), 14, 25, [0.03, 0.06, 0.03]));
    for (let n = 0; n < o.many; n++) { const a = n / o.many * TAU * 5.03, r = o.near + o.deep * Math.pow(random(), 0.8), x = Math.sin(a) * r * (o.wide || 1.1), z = Math.cos(a) * r; if (o.skip && o.skip(x, z)) continue; const far = (r - o.near) / o.deep, t = (0.95 - far * 0.2) * (0.8 + random() * 0.3); places.push([x, (o.y ? o.y(x, z) : 0) - (n % 3 ? 0.4 : (5 + random() * 6) * (o.size || 0.7)), z, (o.size || 0.7) * (0.75 + random() * 0.6), random() < share ? leafy : Math.floor(random() * leafy), [t, t, t * (1 + far * 0.3)]]); }
    const group = HOME.woods(site, { kinds: kinds, places: places }); site.add(group); return group;
  };

  // ── Mountains ──
  const knot = function (x, z, seed) { const n = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n); };
  const wave = function (x, z, seed) { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10); return (knot(i, j, seed) * (1 - u) + knot(i + 1, j, seed) * u) * (1 - v) + (knot(i, j + 1, seed) * (1 - u) + knot(i + 1, j + 1, seed) * u) * v; };
  /** A planet with seas, land, deserts, ice and weather, as a picture to be wrapped round a ball: twice as wide as high. */
  HOME.globe = function (THREE, wide, seed) {
    const table = new Float32Array(4096); let dice = (seed || 1) * 7919 + 13; for (let i = 0; i < 4096; i++) { dice = (dice * 16807) % 2147483647; table[i] = dice / 2147483647; }
    const at = function (x, y, z) { return table[(x * 374 + y * 1597 + z * 2741 + 4096000) & 4095]; }, soft = function (t) { return t * t * (3 - 2 * t); }, noise = function (x, y, z) { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = soft(x - i), b = soft(y - j), c = soft(z - k), row = function (q, r) { return at(i, q, r) * (1 - a) + at(i + 1, q, r) * a; }; return (row(j, k) * (1 - b) + row(j + 1, k) * b) * (1 - c) + (row(j, k + 1) * (1 - b) + row(j + 1, k + 1) * b) * c; };
    const cloudy = function (x, y, z, f, n) { let sum = 0, all = 0, k = 1; for (let i = 0; i < n; i++) { sum += noise(x * f + 40, y * f + 40, z * f + 40) * k; all += k; k *= 0.55; f *= 2.1; } return sum / all; }, high = wide / 2, step = function (a, b, v) { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    return HOME.paint(THREE, wide, high, function (g) { const data = g.getImageData(0, 0, wide, high), to = data && data.data; if (!to || to.length < wide * high * 4) return; for (let v = 0; v < high; v++) for (let u = 0; u < wide; u++) {
      const lat = (0.5 - v / high) * Math.PI, lon = u / wide * TAU, x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon), land = cloudy(x, y, z, 1.7, 6), hot = 1 - Math.abs(y), dry = cloudy(x, y, z, 3.1, 3), shore = step(0.515, 0.530, land), deep = step(0.40, 0.52, land); let r = 8 + 14 * deep, gr = 32 + 56 * deep, b = 88 + 62 * deep;
      const sand = step(0.46, 0.60, dry + 0.10 * hot - Math.abs(hot - 0.62) * 0.35), lr = 46 + 122 * sand, lg = 74 + 66 * sand, lb = 34 + 50 * sand, hill = step(0.58, 0.72, land); r += (lr * (1 - 0.3 * hill) - r) * shore; gr += (lg * (1 - 0.35 * hill) - gr) * shore; b += (lb * (1 - 0.2 * hill) - b) * shore;
      const ice = step(0.86, 0.93, Math.abs(y) + (land - 0.5) * 0.35), bend = cloudy(x, y, z, 2.2, 2) * 1.6, c = cloudy(x + bend * 0.5, y * 2.1 + bend, z - bend * 0.4, 2.7, 5), sky = Math.max(ice, 0.94 * step(0.49, 0.66, c + 0.05 * Math.cos(lat * 6))); const i = (v * wide + u) * 4; to[i] = r + (246 - r) * sky; to[i + 1] = gr + (249 - gr) * sky; to[i + 2] = b + (253 - b) * sky; to[i + 3] = 255; } g.putImageData(data, 0, 0); });
  };
  /** Ridges with ridges on them (0 to 1): the higher a ridge, the more smaller ones it carries, as rain and ice have cut it. */
  HOME.ridges = function (x, z, seed, many) { let sum = 0, all = 0, k = 1, w = 1, f = 1; for (let n = 0; n < (many || 5); n++) { const v = 1 - Math.abs(wave(x * f + n * 7.3, z * f - n * 3.1, seed + n) * 2 - 1), r = v * v * w; sum += r * k; all += k; w = Math.min(1, Math.max(0, r * 1.9)); k *= 0.52; f *= 2.07; } return sum / all; };
  HOME.peaks = function (THREE, o) {
    const many = o.many || 560, rows = o.rows || 52, at = new Float32Array((many + 1) * rows * 3), index = [], deep = o.deep || o.r * 0.7, scale = o.scale || 0.021, seed = o.seed || 1, rough = o.rough === undefined ? 1 : o.rough;
    for (let n = 0; n <= many; n++) { const a = (n % many) / many * TAU, s = Math.sin(a), c = Math.cos(a); let gap = 1; if (o.dip) { const d = Math.atan2(Math.sin(a - o.dip[0]), Math.cos(a - o.dip[0])) / o.dip[1]; gap = 1 - 0.75 * Math.exp(-d * d); }
      for (let k = 0; k < rows; k++) { const t = k / (rows - 1), r = o.r + deep * t, x = s * r, z = c * r, rise = Math.min(1, t * 1.9), foot = rise * rise * (3 - 2 * rise), big = 0.45 + 0.9 * wave(x * scale * 0.42 + 9, z * scale * 0.42, seed + 20), h = HOME.ridges(x * scale, z * scale, seed, 6), soft = wave(x * scale * 1.3, z * scale * 1.3, seed + 3), i = (n * rows + k) * 3; at[i] = x; at[i + 1] = (o.y || 0) + o.high * gap * foot * big * (rough * h * 1.25 + (1 - rough) * soft * 0.8); at[i + 2] = z; if (n < many && k < rows - 1) { const q = n * rows + k; index.push(q, q + 1, q + rows, q + 1, q + rows + 1, q + rows); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals(); { const v = g.attributes.normal; for (let k = 0; k < rows; k++) { const b = many * rows + k, x = v.getX(k) + v.getX(b), y = v.getY(k) + v.getY(b), z = v.getZ(k) + v.getZ(b), l = Math.hypot(x, y, z) || 1; v.setXYZ(k, x / l, y / l, z / l); v.setXYZ(b, x / l, y / l, z / l); } }
    const look = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide, envMapIntensity: o.around || 0.8 }), own = { grain: { value: window.P3.unrest(THREE) }, rock: { value: new THREE.Vector3().fromArray(o.rock) }, crest: { value: new THREE.Vector3().fromArray(o.top) }, veil: { value: new THREE.Vector4().fromArray(o.veil || [0.5, 0.6, 0.75, 0.25]) }, lies: { value: new THREE.Vector4(o.line === undefined ? 0.3 : o.line, (o.y || 0), o.high, o.steep || 0.62) }, far: { value: new THREE.Vector2(o.r, deep) } };
    look.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, own);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPeak, vUp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPeak = position; vUp = normal;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vPeak, vUp; uniform sampler2D grain; uniform vec3 rock, crest; uniform vec4 veil, lies; uniform vec2 far;\nfloat peakOne(vec2 p) { return texture2D(grain, p).r * 0.5 + texture2D(grain, p * 2.9 + 0.3).r * 0.3 + texture2D(grain, p * 8.3 + 0.7).r * 0.2; }\nfloat peakGrain(vec3 p, vec3 w, vec2 k) { return peakOne(p.zy * k) * w.x + peakOne(p.xz * k.x) * w.y + peakOne(p.xy * k) * w.z; }")
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 up = normalize(vUp), side = up * up; side /= side.x + side.y + side.z; float gr = peakGrain(vPeak, side, vec2(0.004, 0.0022)), bands = peakGrain(vPeak + vec3(0.0, gr * 9.0, 0.0), side, vec2(0.0011, 0.0046)), rise = (vPeak.y - lies.y) / lies.z;
          float lie = smoothstep(lies.w - 0.10, lies.w + 0.12, up.y + (gr - 0.5) * 0.55) * smoothstep(lies.x - 0.14, lies.x + 0.10, rise + (gr - 0.5) * 0.30);
          vec3 stone = rock * (0.55 + 0.95 * bands) * (0.75 + 0.5 * gr); diffuseColor.rgb = mix(stone, crest * (0.90 + 0.2 * gr), lie);
          float away = clamp((length(vPeak.xz) - far.x) / far.y, 0.0, 1.0); diffuseColor.rgb = mix(diffuseColor.rgb, veil.rgb, veil.a * (0.55 + 0.45 * away) * (1.0 - 0.35 * clamp(rise, 0.0, 1.0)));`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          { vec2 kk = vec2(0.006, 0.0034); float e = 0.7, a0 = peakGrain(vPeak, side, kk); vec3 bend = vec3(peakGrain(vPeak + vec3(e, 0.0, 0.0), side, kk) - a0, peakGrain(vPeak + vec3(0.0, e, 0.0), side, kk) - a0, peakGrain(vPeak + vec3(0.0, 0.0, e), side, kk) - a0) * mix(5.0, 1.0, lie); normal = normalize(normal - (viewMatrix * vec4(bend, 0.0)).xyz); }`);
    };
    const m = new THREE.Mesh(g, look); m.frustumCulled = false; m.userData.look = look; m.userData.reach = 0.5; return m;
  };

  // ── On the ground ──
  const pebble = HOME.pebble = function (THREE, n, round, high) {              // rounded by water: no corner on it
    const g = new THREE.SphereGeometry(1, round || 18, high || 12), p = g.attributes.position, nor = g.attributes.normal, own = new Float32Array(p.count * 3), a = 1.7 + n * 2.1, f = function (x, y, z) { return 1 + 0.17 * Math.sin(x * 1.9 + a) * Math.cos(z * 1.6 + a * 2) + 0.09 * Math.sin(y * 3.1 + x * 2.3 + a) + 0.05 * Math.sin(z * 4.3 - x * 3.7 + a * 3); }, v = new THREE.Vector3(), t = new THREE.Vector3(), w = new THREE.Vector3(), put = function (o, d) { const k = f(d.x, d.y, d.z); return o.set(d.x * k * (1.12 + 0.12 * n), d.y * k * 0.62, d.z * k * 0.92); }, A = new THREE.Vector3(), B = new THREE.Vector3(), C_ = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.set(p.getX(i), p.getY(i), p.getZ(i)).normalize(); t.set(v.z, 0.3, -v.x + 0.01).cross(v).normalize(); w.copy(v).cross(t); put(A, v); put(B, t.multiplyScalar(0.02).add(v).normalize()); put(C_, w.multiplyScalar(0.02).add(v).normalize()); B.sub(A); C_.sub(A); B.cross(C_).normalize(); if (B.dot(v) < 0) B.negate(); p.setXYZ(i, A.x, A.y, A.z); nor.setXYZ(i, B.x, B.y, B.z); const c = 0.86 + 0.16 * Math.sin(v.x * 7 + a) * Math.sin(v.z * 9) + 0.13 * Math.sin(v.y * 16 + v.x * 13 + a) * Math.sin(v.z * 17); own.fill(c, i * 3, i * 3 + 3); }
    g.setAttribute("color", new THREE.BufferAttribute(own, 3)); return g;
  };
  HOME.pebbles = function (THREE, o) {
    const looks = [0, 1, 2], group = new THREE.Group(), random = o.random, look = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.6 }), d = new THREE.Object3D(), c = new THREE.Color(), size = o.size || [0.05, 0.15];
    const list = []; for (let n = 0; n < o.count; n++) { const p = o.at(); if (p) list.push(p); }
    looks.forEach(function (k) { const mine = list.filter(function (_, n) { return n % 3 === k; }), small = new THREE.InstancedMesh(function () { const g = pebble(THREE, k); return g; }(), look, mine.length); mine.forEach(function (p, n) { const s = size[0] + Math.pow(random(), 2.6) * (size[1] - size[0]), t = o.tones[Math.floor(random() * o.tones.length)], l = 0.75 + random() * 0.5; d.position.set(p[0], p[1] + s * 0.10, p[2]); d.rotation.set((random() - 0.5) * 0.7, random() * TAU, (random() - 0.5) * 0.7); d.scale.setScalar(s); d.updateMatrix(); small.setMatrixAt(n, d.matrix); small.setColorAt(n, c.setRGB(t[0] * l, t[1] * l, t[2] * l)); }); small.userData.looks = [[3.2, pebble(THREE, k, 9, 6)], [10, pebble(THREE, k, 6, 4)]]; small.receiveShadow = true; small.computeBoundingSphere(); group.add(small); });
    return group;
  };

  HOME.logs = function (THREE, random) {
    const ends = [0, 1].map(function (n) { return new THREE.MeshStandardMaterial({ roughness: 0.88, map: HOME.paint(THREE, 256, 256, function (g) {
      g.fillStyle = "#5b4026"; g.fillRect(0, 0, 256, 256); const f = g.createRadialGradient(128 + n * 9, 124, 4, 128, 128, 122); f.addColorStop(0, "#a4713c"); f.addColorStop(0.35, "#cd9c60"); f.addColorStop(0.9, "#e0b987"); f.addColorStop(1, "#b98a55"); g.fillStyle = f; g.beginPath(); g.arc(128, 128, 119, 0, TAU); g.fill();
      for (let r = 5; r < 117; r += 3.4 + random() * 3.6) { g.strokeStyle = "rgba(112,68,30," + (0.22 + random() * 0.30) + ")"; g.lineWidth = 0.8 + random() * 1.5; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * TAU, q = r * (1 + 0.035 * Math.sin(a * 3 + n * 2) + 0.012 * Math.sin(a * 9 + r)), x = 128 + n * 9 * (1 - r / 118) + Math.cos(a) * q, y = 124 + 4 * r / 118 + Math.sin(a) * q; if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
      for (let k = 0; k < 4 + n * 2; k++) { const a = random() * TAU, l = 40 + random() * 70; g.strokeStyle = "rgba(52,28,12,.72)"; g.lineWidth = 1.2 + random() * 2.2; g.beginPath(); g.moveTo(128 + n * 9, 124); g.lineTo(128 + Math.cos(a) * l * 0.5 + 2, 126 + Math.sin(a) * l * 0.5); g.lineTo(128 + Math.cos(a + 0.05) * l, 128 + Math.sin(a + 0.05) * l); g.stroke(); }
      for (let k = 0; k < 900; k++) { g.fillStyle = random() < 0.5 ? "rgba(255,236,200,.14)" : "rgba(70,38,14,.14)"; g.fillRect(random() * 256, random() * 256, 1 + random() * 2, 1); }
    }) }); });
    return { ends: ends, put: function (b, bark, x, y, z, r, long, turn, tilt) {
      const side = new THREE.CylinderGeometry(r, r * (0.96 + random() * 0.08), long, 20, 4, true), p = side.attributes.position, uv = side.attributes.uv, k = random() * 9, round = Math.max(1, Math.round(r * 6.28 / 1.6)); for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), q = 1 + 0.045 * Math.sin(a * 3 + k + p.getY(i)) + 0.03 * Math.sin(a * 7 + p.getY(i) * 2); p.setX(i, p.getX(i) * q); p.setZ(i, p.getZ(i) * q); uv.setXY(i, uv.getX(i) * round + k, uv.getY(i) * long / 1.6 + k); } side.computeVertexNormals();
      const look = ends[random() < 0.5 ? 0 : 1], spin = random() * TAU, set = function (m, g) { g.rotateY(spin); g.rotateX(Math.PI / 2 + (tilt || 0)); g.rotateY(turn || 0); g.translate(x, y, z); b.add(m, g); };
      set(bark, side); [-1, 1].forEach(function (s) { const g = new THREE.CircleGeometry(r * 0.985, 20).rotateX(-s * Math.PI / 2); g.translate(0, s * long / 2 * 0.999, 0); set(look, g); });
    } };
  };

  HOME.parkbench = function (b, wood, iron, o) {
    const THREE = o.THREE, a = o.turn || 0, c = Math.cos(a), n = Math.sin(a), L = o.long || 6.4, put = function (look, g, x, y, z, tilt) { if (tilt) g.rotateX(tilt); g.rotateY(a); g.translate(o.x + x * c + z * n, (o.y || 0) + y, o.z - x * n + z * c); b.add(look, g); };
    const slat = function (w, h, d, y, z, tilt, k) { const g = HOME.soft(THREE, w, h, d, 0.035, 2), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 5 + k * 0.37, (p.getZ(i) + p.getY(i)) / 5 + k * 0.23); put(wood, g, 0, y, z, tilt); };
    [0, 1, 2, 3].forEach(function (k) { slat(L, 0.13, 0.42, 2.30 - k * 0.045, 0.78 - k * 0.48, 0.06, k); }); [0, 1, 2].forEach(function (k) { slat(L, 0.13, 0.44, 2.95 + k * 0.58, -1.02 - k * 0.17, Math.PI / 2 - 0.29, k + 4); });
    const bent = function (pts, r, x) { put(iron, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(0, p[0], p[1]); })), 36, r, 9), x, 0, 0); };
    [-L / 2 + 0.55, L / 2 - 0.55].forEach(function (x) {
      bent([[0.03, 1.05], [0.5, 0.90], [1.3, 0.78], [2.16, 0.98]], 0.085, x); bent([[0.03, -1.30], [0.5, -1.05], [1.3, -0.72], [2.0, -0.80], [3.0, -1.12], [4.35, -1.52]], 0.085, x); bent([[2.18, 1.0], [2.10, 0.2], [2.02, -0.82]], 0.075, x); bent([[2.16, 0.98], [2.9, 1.10], [3.30, 0.92], [3.34, 0.2], [3.24, -1.18]], 0.075, x); bent([[1.0, 0.80], [1.55, 0.2], [1.55, -0.25], [1.0, -0.74]], 0.055, x);
      bent([[2.5, 0.55], [2.95, 0.66], [3.06, 0.30], [2.80, 0.14], [2.62, 0.32], [2.74, 0.45]], 0.042, x); [1.05, -1.30].forEach(function (z) { put(iron, HOME.soft(THREE, 0.30, 0.09, 0.36, 0.03, 1), x, 0.05, z); });
    });
  };

  HOME.pumpkin = function (THREE, r, random) {
    const RIBS = 13 + Math.floor(random() * 4), g = new THREE.SphereGeometry(1, 110, 34), p = g.attributes.position, tint = new Float32Array(p.count * 3), k = random() * 6, tone = [[0.86, 0.26, 0.018], [0.78, 0.20, 0.014], [0.90, 0.34, 0.03]][Math.floor(random() * 3)], flat = 0.70 + random() * 0.12;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), out = Math.hypot(x, z), rib = Math.abs(Math.sin(a * RIBS / 2 + 0.16 * Math.sin(a * 3 + k))), deep = Math.pow(1 - rib, 2.6) * Math.min(1, out * 1.7), q = (1 - 0.13 * deep) * (1 + 0.035 * Math.sin(a * 2 + k) + 0.018 * Math.sin(a * 5 - k)), dip = 0.30 * Math.exp(-out * out * 9) * Math.sign(y);
      p.setXYZ(i, x * q * r, (y * flat - dip * flat) * r, z * q * r);
      const mark = 0.90 + 0.10 * Math.sin(a * 41 + y * 13 + k) * Math.sin(y * 29 + a * 17) + 0.07 * Math.sin(a * 7 + y * 5 + k), green = Math.exp(-out * out * 26) * (y > 0 ? 0.55 : 0.8), pale = Math.max(0, -y - 0.55) * 0.9, l = mark * (1 - 0.52 * deep);
      tint[i * 3] = (tone[0] * (1 - green) + 0.20 * green + pale * 0.10) * l; tint[i * 3 + 1] = (tone[1] * (1 - green) + 0.20 * green + pale * 0.22) * l; tint[i * 3 + 2] = (tone[2] * (1 - green) + 0.05 * green + pale * 0.08) * l;
    }
    g.setAttribute("color", new THREE.BufferAttribute(tint, 3)); g.computeVertexNormals(); const nor = g.attributes.normal; for (let j = 0; j <= 34; j++) { const s = j * 111, e = s + 110, m = new THREE.Vector3(nor.getX(s) + nor.getX(e), nor.getY(s) + nor.getY(e), nor.getZ(s) + nor.getZ(e)).normalize(); nor.setXYZ(s, m.x, m.y, m.z); nor.setXYZ(e, m.x, m.y, m.z); }      // no seam
    const skin = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.50, clearcoat: 0.22, clearcoatRoughness: 0.42, envMapIntensity: 0.55 }), body = new THREE.Mesh(g, skin), group = new THREE.Group();
    const way = new THREE.CatmullRomCurve3([[0, 0.40], [0.02, 0.62], [0.10, 0.84], [0.30, 0.98]].map(function (q) { return new THREE.Vector3(q[0] * r * 0.9, q[1] * r * flat * 1.25, 0.04 * r); })), stalk = new THREE.TubeGeometry(way, 14, 1, 20, false), sp = stalk.attributes.position, mid = new THREE.Vector3();
    for (let i = 0; i <= 14; i++) { way.getPointAt(i / 14, mid); const t = i / 14, thick = r * (0.20 * Math.exp(-t * 6) + 0.082 + 0.03 * t * t); for (let c = 0; c <= 20; c++) { const n = i * 21 + c, a = c / 20 * TAU, w = thick * (1 + 0.22 * Math.cos(a * 5 + t * 3.4)); sp.setXYZ(n, mid.x + (sp.getX(n) - mid.x) * w, mid.y + (sp.getY(n) - mid.y) * w, mid.z + (sp.getZ(n) - mid.z) * w); } }
    stalk.computeVertexNormals(); const top = new THREE.CircleGeometry(r * 0.112, 14).rotateX(-Math.PI / 2 + 0.5).rotateZ(-0.7).translate(way.getPointAt(1).x, way.getPointAt(1).y, way.getPointAt(1).z), dry = new THREE.MeshStandardMaterial({ color: 0x6d6a3a, roughness: 0.9 });
    group.add(body, new THREE.Mesh(stalk, dry), new THREE.Mesh(top, new THREE.MeshStandardMaterial({ color: 0xa99a68, roughness: 0.95 }))); group.traverse(function (m) { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); return { group: group, r: r * 0.92 * Math.max(flat, 0.8) };
  };
})();
