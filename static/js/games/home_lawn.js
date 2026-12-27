/* A lawn that is really there: tens of thousands of blades that grow, sway in the wind, bend away from the robot, are cut, and then lie
   the way it drove, so that its lanes are lighter and darker as on a real lawn. What is still to be cut is the "dirt" of a P3.Floor
   (floor.dust, 1: as high as it grew, 0: cut), so counting, saving and auto mode work as on every other ground.

   HOME.lawn(THREE, { floor, width, depth, sun, ground, random, fine }) gives
     group                         everything that is drawn
     cut(x, z, heading, r)         the floor was cut here (call it after floor.clean); lays the grass in the direction of the drive
     step(dt, time, rider, eye)    once a frame: wind, where the robot presses the grass down, how much of the grass has to be drawn
     flowers                       daisies and dandelions; take(x, z, r) gives those that were just cut off
     sprout(x, z, r)               the grass has grown up again there: its flowers are back
     stripes()                     what is short already (at the start) lies in lanes, as if it had been mown the day before
     bare(test)                    where test(x, z) says so no grass grows (stones, beds, the foot of a tree)
     chaff(x, y, z, vx, vy, vz, colour)   one cut blade (or a petal: colour) that flies, tumbles and comes to rest
     seed(x, y, z, vx, vy, vz)     one little umbrella of a dandelion that sails away with the wind
   look: it need not be grass. { foot: [stands, cut], tip: [a, b], dry, rare (how few are dry, 0 to 1), mown (tint once cut), through (light from behind), soil: [stands, cut],
   high, stub, wide, stiff, ear (how much thicker its tip is, as with wheat), earTone, fresh: [a, b] (what flies), paint (a picture on it, as the lines of a pitch), hill: GLSL for the height of the
   ground at `p`, under: { tone, press } — it is not cut: it is short, and what lies on it as dirt (floor.dust) presses it down (press: to which share of its height) and dulls it (tone); cleaned, it
   stands up again, fresh and combed the way the robot drove. Then the ground may be somebody else's: leave out `ground` } */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;

  HOME.lawn = function (THREE, o) {
    const P3 = window.P3, floor = o.floor, random = o.random || Math.random, group = new THREE.Group(), PIECE = 4, MOST = o.fine === false ? 1300 : 2600;
    const L = Object.assign({ foot: [[0.006, 0.016, 0.003], [0.036, 0.076, 0.012]], tip: [[0.062, 0.150, 0.014], [0.130, 0.215, 0.024]], dry: [0.27, 0.235, 0.075], rare: 0.965, mown: [0.92, 1.04, 0.80], through: [0.30, 0.56, 0.045], soil: [[0.10, 0.16, 0.06], [0.26, 0.52, 0.12]], high: 1, stub: 1, wide: 1, stiff: 0, ear: 0, earTone: null, fresh: [[0.07, 0.16, 0.015], [0.13, 0.25, 0.035]], hill: "", under: null }, o.look || {});
    const num = function (n) { return Number(n).toFixed(5); }, vec = function (list) { return "vec3(" + list.map(num).join(", ") + ")"; }, key = JSON.stringify(Object.assign({}, L, { paint: !!L.paint, fresh: 0 }));
    const cols = floor.cols, rows = floor.rows, lies = new Uint8Array(cols * rows * 4), lay = new THREE.DataTexture(lies, cols, rows, THREE.RGBAFormat);
    for (let i = 0; i < cols * rows; i++) { lies[i * 4] = lies[i * 4 + 1] = 128; lies[i * 4 + 3] = 255; }
    lay.magFilter = lay.minFilter = THREE.LinearFilter; lay.needsUpdate = true; group.userData.keeps = [lay];
    const sun = o.sun, all = {
      grown: { value: floor.texture }, lay: { value: lay }, unrest: { value: P3.unrest(THREE) }, span: { value: new THREE.Vector2(o.width, o.depth) },
      robot: { value: new THREE.Vector4(0, 0, 0, 0) }, robotWay: { value: new THREE.Vector2(0, 0) }, gust: { value: new THREE.Vector3(0, 0, 0) }, sun: { value: sun }, shine: { value: o.shine || new THREE.Vector3(1, 0.86, 0.66) }, around: { value: o.around || new THREE.Vector3(0.40, 0.46, 0.54) }, most: { value: MOST },
    };
    if (L.paint) all.painted = { value: L.paint };

    // ── One blade: seven corners, wide at the foot and pointed; drawn again and again, each time somewhere else ──
    const shape = [], order = [], STEPS = 4, HIGH = L.ear ? [0, 0.46, 0.76, 0.87] : [0, 0.25, 0.5, 0.75];
    for (let n = 0; n < STEPS; n++) { const t = HIGH[n]; shape.push(-0.5, t, 0, 0.5, t, 0); if (n) order.push(n * 2 - 2, n * 2 - 1, n * 2, n * 2, n * 2 - 1, n * 2 + 1); }
    shape.push(0, 1, 0); order.push(STEPS * 2 - 2, STEPS * 2 - 1, STEPS * 2);
    const seeds = new Float32Array(MOST * 4);
    for (let i = 0; i < MOST; i++) seeds.set([(random() - 0.5) * PIECE, (random() - 0.5) * PIECE, random(), random()], i * 4);
    const up_ = function (list) { return new THREE.Float32BufferAttribute(new Float32Array(list.length).map(function (_, i) { return i % 3 === 1 ? 1 : 0; }), 3); }, plain = [-0.5, 0, 0, 0.5, 0, 0, -0.5, L.ear ? 0.86 : 0.55, 0, 0.5, L.ear ? 0.86 : 0.55, 0, 0, 1, 0];      // far away three triangles are enough
    const corners = new THREE.Float32BufferAttribute(shape, 3), upright = up_(shape), corners2 = new THREE.Float32BufferAttribute(plain, 3), upright2 = up_(plain), seed = new THREE.InstancedBufferAttribute(seeds, 4);

    const HEAD = `
      uniform sampler2D grown, lay, unrest; uniform vec2 span; uniform vec4 robot; uniform vec2 robotWay; uniform vec3 gust, sun, shine, around; uniform float most;${L.paint ? " uniform sampler2D painted;" : ""}
      varying vec4 vGrass; varying vec3 vWay; varying vec2 vOn; varying float vUnder;
      vec2 onMap(vec2 p) { return vec2(p.x, -p.y) / span + 0.5; }
      float hillAt(vec2 p) { return ${L.hill || "0.0"}; }
      float tallAt(vec2 p) { return ${L.under ? "0.0" : "smoothstep(0.12, 0.8, texture2D(grown, onMap(p)).g)"}; }
      float underAt(vec2 p) { return ${L.under ? "smoothstep(0.06, 0.7, texture2D(grown, onMap(p)).g)" : "0.0"}; }
      /* what still stands throws its shadow on what is cut beside it, on the side away from the sun */
      float shadedAt(vec2 p) { vec2 to = sun.xz / max(0.25, sun.y); return max(tallAt(p + to * 0.22), max(tallAt(p + to * 0.45), 0.7 * tallAt(p + to * 0.75))); }`;
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });      // the simple kind: there is a lot of it, and its sheen is done below
    material.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, all);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 seed;" + HEAD)
        .replace("#include <beginnormal_vertex>", `
          vec2 here = vec2(modelMatrix[3][0], modelMatrix[3][2]) + seed.xy, blow = here - vec2(gust.x, gust.y);
          float away = distance(cameraPosition.xz, here), share = clamp(pow(8.0 / max(away, 0.1), 1.2), 0.08, 1.0), rank = float(gl_InstanceID) / most;      // far away there are fewer blades, and wider ones
          vec4 laid = texture2D(lay, onMap(here));
          float tuft = texture2D(unrest, here / 13.0).r, tuft2 = texture2D(unrest, here / 3.1 + 0.37).r, tall = tallAt(here + (seed.zw - 0.5) * 0.10);
          float grew = (0.50 + 0.62 * tuft + 0.30 * tuft2) * (0.62 + 0.62 * seed.z), stub = min(grew, 0.20 + 0.055 * seed.w), high = mix(stub * ${num(L.stub)}, grew * ${num(L.high)}, tall);
          vUnder = underAt(here); high *= mix(1.0, ${num(L.under ? L.under.press : 1)}, vUnder * (0.6 + 0.5 * seed.w)) * (1.0 + 0.10 * tuft2);
          high *= smoothstep(share, share * 0.86, rank) * smoothstep(0.45, 0.6, laid.a);      // laid.a: whether anything grows here at all
          float turned = seed.w * 6.2832 * 7.0; vec2 side = vec2(cos(turned), sin(turned)), over = vec2(-side.y, side.x);
          vec2 lean = over * (0.12 + 0.62 * seed.z * seed.z) * ${num(1 - L.stiff)};
          float gusts = texture2D(unrest, blow / 26.0).r, flutter = texture2D(unrest, blow / 9.0 + seed.w * 0.05).r;
          lean += normalize(vec2(1.0, 0.35)) * ((gusts - 0.42) * 0.9 + (flutter - 0.5) * 0.4) * gust.z * (0.2 + 0.8 * tall) * ${num(1 - 0.5 * L.stiff)};
          vec2 drove = laid.xy * 2.0 - 1.0; float combed = laid.z * (1.0 - tall) * (1.0 - vUnder);
          lean = mix(lean, drove * 0.95 + lean * 0.4, combed);
          vec2 off = here - robot.xy; float near = length(off), below = smoothstep(robot.z + 0.02, robot.z - 0.18, near) * robot.w; vec2 out_ = off / max(near, 0.05);      // only what touches the robot gives way: a blade beside it leans so far that its tip lies against the hull, and one below it lies down
          high *= 1.0 - 0.66 * below; float tip_ = near + dot(lean, out_) * high * 0.82, give = clamp((robot.z + 0.03 - tip_) / max(high * 0.82, 0.08), 0.0, 1.5);
          lean += out_ * robot.w * (give * smoothstep(robot.z - 0.55, robot.z - 0.10, near) + 0.16 * smoothstep(robot.z + 0.20, robot.z, near)); lean = mix(lean, robotWay * 1.4, below * smoothstep(robot.z - 0.10, robot.z - 0.55, near));
          float t = position.y, bend = length(lean); lean *= min(1.0, 1.7 / max(bend, 0.01)); bend = min(bend, 1.7);
          float wide = ${L.ear ? `mix(1.0, ${num(1 + L.ear)}, smoothstep(0.78, 0.85, t) * tall) * ` : ""}(0.034 + 0.018 * seed.z) * ${num(L.wide)} * mix(1.0, 3.1, smoothstep(7.0, 40.0, away)) * mix(1.35 - 0.5 * t, 1.0 - t * t * 0.85, tall);
          vec3 blade = vec3(seed.x, 0.0, seed.y);
          blade.xz += side * position.x * wide + lean * high * t * t * 0.82;
          blade.y = high * t * (1.0 - 0.30 * bend * t * 0.75) + hillAt(here + blade.xz - seed.xy);
          vec3 objectNormal = normalize(vec3(0.0, 0.85, 0.0) + vec3(over.x, 0.0, over.y) * 0.42 - vec3(lean.x, 0.0, lean.y) * 0.30 + vec3(side.x, 0.0, side.y) * position.x * 0.5);
          vGrass = vec4(t, tall, seed.z, tuft); vOn = here; vWay = vec3(drove, combed);`)
        .replace("#include <begin_vertex>", "vec3 transformed = blade;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>" + HEAD)
        .replace("#include <map_fragment>", `
          float t = vGrass.x, tall = vGrass.y, much = texture2D(unrest, vOn / 21.0).r;
          vec3 foot = mix(${vec(L.foot[0])}, ${vec(L.foot[1])}, 1.0 - tall), tip = mix(${vec(L.tip[0])}, ${vec(L.tip[1])}, clamp(much * 1.2 - 0.2 + (vGrass.z - 0.5) * 0.5, 0.0, 1.0));
          tip = mix(tip, ${vec(L.dry)}, step(${num(L.rare)}, vGrass.z) * 0.8);${L.earTone ? ` tip = mix(tip, ${vec(L.earTone)} * (0.75 + 0.5 * vGrass.z), smoothstep(0.76, 0.84, t) * tall);` : ""}      // here and there a dry one
          tip = mix(tip * ${vec(L.mown)}, tip, tall);
          diffuseColor.rgb = mix(foot, tip, smoothstep(0.05, mix(0.8, 1.05, tall), t));
          ${L.under ? `diffuseColor.rgb = mix(diffuseColor.rgb, ${vec(L.under.tone)} * (0.55 + 0.7 * t) * (0.7 + 0.6 * vGrass.z), vUnder * (0.45 + 0.35 * vGrass.w));` : ""}
          diffuseColor.rgb *= mix(1.0, 1.16, smoothstep(0.82, 1.0, t) * (1.0 - tall));      // where it was cut it is paler
          ${L.paint ? "vec4 mark_ = texture2D(painted, onMap(vOn)); diffuseColor.rgb = mix(diffuseColor.rgb, mark_.rgb * (0.55 + 0.6 * t), mark_.a * smoothstep(0.0, 0.35, t) * (1.0 - 0.72 * tall));" : ""}
          float shaded = shadedAt(vOn) * (1.0 - tall);
          shaded *= clamp(length(shine) * 1.2, 0.35, 1.0); diffuseColor.rgb *= 1.0 - 0.58 * shaded * (1.0 - 0.35 * t);
          vec2 look = normalize(vOn - cameraPosition.xz);
          diffuseColor.rgb *= 1.0 + 0.5 * dot(look, vWay.xy) * vWay.z;      // blades that lie away from the eye show their long side and look light, the others look dark: the stripes of a lawn`)
        .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"))      // its normal is the one of the meadow, not of the side one happens to see
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          vec3 sunSeen = normalize((viewMatrix * vec4(sun, 0.0)).xyz);
          float through = pow(max(0.0, dot(-normalize(vViewPosition), sunSeen)), 2.5);      // against the sun the light comes through the blades
          totalEmissiveRadiance += shine * ${vec(L.through)} * through * t * t * mix(0.35, 1.0, tall) * (1.0 - 0.8 * shaded) * 0.8;`)
        .replace("#include <lights_fragment_maps>", "").replace("#include <envmap_fragment>", "")      // what the sky adds is told in one colour (around)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          float open_ = mix(1.0, smoothstep(0.0, 0.9, t), 0.86 * tall + 0.14);      // deep between the blades there is little sky to be seen
          reflectedLight.indirectDiffuse += around * diffuseColor.rgb * (0.12 + 0.88 * open_);
          float sheen = pow(max(0.0, dot(normal, normalize(sunSeen + normalize(vViewPosition)))), 14.0);
          reflectedLight.directDiffuse *= (0.25 + 0.75 * open_) * (1.0 + 1.1 * sheen * t);`);
    };
    material.customProgramCacheKey = function () { return "lawn" + key; };      // it is the same function for every kind of lawn, so three.js has to be told that they differ
    const chunks = [], wide = Math.ceil(o.width / PIECE), deep = Math.ceil(o.depth / PIECE);
    for (let i = 0; i < wide; i++) for (let k = 0; k < deep; k++) {
      const kinds_ = [[corners, upright, order], [corners2, upright2, [0, 1, 2, 2, 1, 3, 2, 3, 4]]].map(function (one) {
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute("position", one[0]); geometry.setAttribute("normal", one[1]); geometry.setAttribute("seed", seed); geometry.setIndex(one[2]);
        geometry.instanceCount = MOST; geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0), PIECE * 0.85);
        return geometry;
      }), mesh = new THREE.Mesh(kinds_[0], material);
      mesh.userData.near = kinds_[0]; mesh.userData.far = kinds_[1]; mesh.userData.keeps = kinds_;
      mesh.position.set((i + 0.5 - wide / 2) * PIECE, 0, (k + 0.5 - deep / 2) * PIECE); mesh.receiveShadow = true; mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
      if (o.inside && !o.inside(mesh.position.x, mesh.position.z, PIECE)) continue;
      group.add(mesh); chunks.push(mesh);
    }

    // ── The ground between the blades ──
    if (o.ground) { const soil = new THREE.Mesh(new THREE.PlaneGeometry(o.width + 1, o.depth + 1, o.heights ? 80 : 1, o.heights ? 80 : 1), o.ground); if (o.heights) { const p = soil.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, o.heights(p.getX(i), -p.getY(i))); soil.geometry.computeVertexNormals(); }
    o.ground.customProgramCacheKey = function () { return "soil" + key; };
    o.ground.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, all);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>" + HEAD).replace("#include <project_vertex>", "#include <project_vertex>\n\tvOn = (modelMatrix * vec4(transformed, 1.0)).xz;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>" + HEAD).replace("#include <map_fragment>", `#include <map_fragment>
        float tall = tallAt(vOn);
        vec4 laid = texture2D(lay, onMap(vOn)); vec2 look = normalize(vOn - cameraPosition.xz);
        diffuseColor.rgb = mix(diffuseColor.rgb * ${vec(L.soil[1])}, diffuseColor.rgb * ${vec(L.soil[0])}, tall) * (1.0 - 0.55 * shadedAt(vOn) * (1.0 - tall) * clamp(length(shine) * 1.2, 0.35, 1.0)) * (1.0 + 0.5 * dot(look, laid.xy * 2.0 - 1.0) * laid.z * (1.0 - tall));${L.paint ? " vec4 mark_ = texture2D(painted, onMap(vOn)); diffuseColor.rgb = mix(diffuseColor.rgb, mark_.rgb * 0.7, mark_.a * (1.0 - 0.7 * tall));" : ""}`);
    };
    soil.rotation.x = -Math.PI / 2; soil.position.y = 0.004; soil.receiveShadow = true; group.add(soil); }

    // ── Flowers. Whatever is cut off is told, so that its head can fly ──
    const kinds = {}, tint = function (geometry, colour) { const c = new THREE.Color(colour), n = geometry.attributes.position.count, list = new Float32Array(n * 3); for (let i = 0; i < n; i++) list.set([c.r, c.g, c.b], i * 3); geometry.setAttribute("color", new THREE.BufferAttribute(list, 3)); return geometry.index ? geometry.toNonIndexed() : geometry; };
    const stem = function (high) { const g = new THREE.CylinderGeometry(0.012, 0.017, high, 5, 1, true); g.translate(0, high / 2, 0); return tint(g, 0x86a83c); };
    const daisy = function () {
      const parts = [];
      for (let i = 0; i < 15; i++) { const petal = new THREE.PlaneGeometry(0.034, 0.085, 1, 2); petal.rotateX(-Math.PI / 2 + 0.25); petal.translate(0, 0.012, -0.078); petal.rotateY(i / 15 * TAU + (random() - 0.5) * 0.1); parts.push(tint(petal, i % 4 ? 0xf7f5ef : 0xf1dfe4)); }
      const eye = new THREE.SphereGeometry(0.042, 10, 6, 0, TAU, 0, Math.PI / 2); eye.scale(1, 0.6, 1); parts.push(tint(eye, 0xe9b21c));
      return parts;
    };
    const lion = function () {
      const parts = [];
      for (let ring = 0; ring < 4; ring++) for (let i = 0; i < 16; i++) { const petal = new THREE.PlaneGeometry(0.02, 0.09 - ring * 0.012, 1, 1); petal.rotateX(-Math.PI / 2 + 0.28 + ring * 0.33); petal.translate(0, 0.01 + ring * 0.012, -0.055 + ring * 0.011); petal.rotateY((i + ring * 0.5) / 16 * TAU); parts.push(tint(petal, ring % 2 ? 0xf7c313 : 0xf0b108)); }
      return parts;
    };
    const clock = function () {                                    // a dandelion gone to seed: a ball of little umbrellas
      const parts = [tint(new THREE.SphereGeometry(0.022, 8, 6), 0x7a6a45)];
      for (let i = 0; i < 70; i++) {
        const y = 1 - (i + 0.5) / 70 * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996, to = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to);
        const thread = new THREE.PlaneGeometry(0.004, 0.09); thread.translate(0, 0.06, 0); thread.applyQuaternion(q); parts.push(tint(thread, 0xd8d5cc));
        for (let k = 0; k < 3; k++) { const hair = new THREE.PlaneGeometry(0.052, 0.005); hair.rotateY(k / 3 * Math.PI); hair.translate(0, 0.108, 0); hair.applyQuaternion(q); parts.push(tint(hair, 0xf4f3ee)); }
      }
      return parts;
    };
    const poppy = function () {
      const parts = [];
      for (let i = 0; i < 4; i++) { const petal = new THREE.SphereGeometry(0.105, 7, 5, 0, Math.PI * 0.72, Math.PI * 0.28, Math.PI * 0.36); petal.scale(1, 0.85, 1); petal.rotateY(i / 4 * TAU + (i % 2) * 0.2); petal.scale(1, -1, 1); petal.translate(0, 0.055, 0); parts.push(tint(petal, i % 2 ? 0xd9281a : 0xc31d12)); }
      const eye = new THREE.SphereGeometry(0.03, 8, 6); eye.translate(0, 0.02, 0); parts.push(tint(eye, 0x1c1a16));
      return parts;
    };
    const corn = function () {
      const parts = [];
      for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 9; i++) { const petal = new THREE.PlaneGeometry(0.045, 0.085, 1, 1), p = petal.attributes.position; p.setX(2, p.getX(2) * 0.3); p.setX(3, p.getX(3) * 0.3); petal.rotateX(-Math.PI / 2 + 0.55 + ring * 0.5); petal.translate(0, 0.012, -0.05 + ring * 0.018); petal.rotateY((i + ring * 0.5) / 9 * TAU); parts.push(tint(petal, ring ? 0x5a48c8 : 0x2f57d9)); }
      return parts;
    };
    const petals = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, envMapIntensity: 0.8 }), dummy = new THREE.Object3D();
    [["daisy", daisy, 0.62, o.flowers ? o.flowers[0] : 90], ["lion", lion, 0.66, o.flowers ? o.flowers[1] : 40], ["clock", clock, 0.95, o.flowers ? o.flowers[2] : 34], ["poppy", poppy, 0.98, o.flowers ? o.flowers[3] : 60], ["corn", corn, 0.86, o.flowers ? o.flowers[4] : 60]].forEach(function (one) {
      const head = P3.geometry.mergeGeometries(one[1]()), whole = head.clone().translate(0, one[2], 0), mesh = new THREE.InstancedMesh(P3.geometry.mergeGeometries([stem(one[2]), whole]), petals, one[3]), list = [];
      mesh.castShadow = one[0] !== "clock"; mesh.receiveShadow = true; mesh.frustumCulled = false;
      for (let i = 0, tries = 0; i < one[3] && tries < 4000; tries++) {
        const nest = random() < 0.72 && list.length ? list[Math.floor(random() * list.length)] : null;      // they stand in groups
        const x = nest ? nest.x + (random() - 0.5) * 3 : (random() - 0.5) * (o.width - 2), z = nest ? nest.z + (random() - 0.5) * 3 : (random() - 0.5) * (o.depth - 2);
        if (floor.at(x, z) < 0.8 || (o.bare && o.bare(x, z))) continue;
        const flower = { kind: one[0], n: i, x: x, z: z, y: one[2], size: 0.85 + random() * 0.4, turn: random() * TAU, lean: (random() - 0.5) * 0.3, cut: false };
        list.push(flower); i++;
      }
      mesh.count = list.length;
      kinds[one[0]] = { mesh: mesh, list: list, head: head };
      group.add(mesh);
    });
    function plant(flower, sway) {
      dummy.position.set(flower.x, o.heights ? o.heights(flower.x, flower.z) : 0, flower.z); dummy.rotation.set(flower.lean + sway, flower.turn, flower.lean * 0.6); dummy.scale.setScalar(flower.cut ? 0.0001 : flower.size); dummy.updateMatrix();
      kinds[flower.kind].mesh.setMatrixAt(flower.n, dummy.matrix);
    }

    // ── What flies out of the deck: cut blades that tumble and stay lying for a while ──
    const FLY = 700, bits = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.03, 0.15), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }), FLY), flying = [];
    bits.frustumCulled = false; bits.castShadow = false; bits.receiveShadow = true; group.add(bits);
    for (let i = 0; i < FLY; i++) { flying.push(null); dummy.scale.setScalar(0.0001); dummy.position.set(0, -9, 0); dummy.updateMatrix(); bits.setMatrixAt(i, dummy.matrix); bits.setColorAt(i, new THREE.Color(1, 1, 1)); }
    const fresh = []; for (let i = 0; i < FLY; i++) fresh.push(new THREE.Color().setRGB(L.fresh[0][0] + random() * (L.fresh[1][0] - L.fresh[0][0]), L.fresh[0][1] + random() * (L.fresh[1][1] - L.fresh[0][1]), L.fresh[0][2] + random() * (L.fresh[1][2] - L.fresh[0][2])));
    const PETALS = { daisy: new THREE.Color(0xffffff), lion: new THREE.Color(0xffcf1c), poppy: new THREE.Color(0xf0301c), corn: new THREE.Color(0x4a6bff) };
    const SAIL = 360, tuft = [tint(new THREE.CylinderGeometry(0.0012, 0.002, 0.05, 3, 1, true), 0xcfcabb)], sails = [];
    for (let k = 0; k < 11; k++) { const hair = new THREE.PlaneGeometry(0.0022, 0.034); hair.translate(0, 0.017, 0); hair.rotateX(1.05); hair.rotateY(k / 11 * TAU); hair.translate(0, 0.025, 0); tuft.push(tint(hair, 0xffffff)); }
    const seedling = new THREE.InstancedMesh(P3.geometry.mergeGeometries(tuft), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, emissive: 0xfff4dd, emissiveIntensity: 0.35 }), SAIL); seedling.frustumCulled = false; group.add(seedling);
    dummy.scale.setScalar(0.0001); dummy.updateMatrix(); for (let i = 0; i < SAIL; i++) { sails.push(null); seedling.setMatrixAt(i, dummy.matrix); }
    if (o.bare) { for (let index = 0; index < cols * rows; index++) if (o.bare(floor.x(index), floor.z(index))) lies[index * 4 + 3] = 0; lay.needsUpdate = true; }
    let next = 0, swayed = 0, swung = 0, sail = 0;

    const lawn = {
      group: group, chunks: chunks, flowers: kinds, uniforms: all, wind: 0.3,      // 0.3: a mild evening; 1: a fresh wind; 2: a storm
     
      cut: function (x, z, heading, r) {
        const c0 = Math.max(0, Math.floor((x - r + o.width / 2) / floor.cell)), c1 = Math.min(cols - 1, Math.floor((x + r + o.width / 2) / floor.cell)), r0 = Math.max(0, Math.floor((o.depth / 2 - z - r) / floor.cell)), r1 = Math.min(rows - 1, Math.floor((o.depth / 2 - z + r) / floor.cell));
        const sx = Math.round(128 + Math.sin(heading) * 127), sz = Math.round(128 + Math.cos(heading) * 127);
        for (let row = r0; row <= r1; row++) for (let c = c0; c <= c1; c++) {
          const index = row * cols + c, dx = floor.x(index) - x, dz = floor.z(index) - z;
          if (dx * dx + dz * dz > r * r) continue;
          lies[index * 4] = sx; lies[index * 4 + 1] = sz; lies[index * 4 + 2] = 255;
        }
        lay.needsUpdate = true;
      },
      take: function (x, z, r) {
        const gone = [];
        Object.keys(kinds).forEach(function (key) {
          let changed = false;
          kinds[key].list.forEach(function (flower) { if (!flower.cut && Math.hypot(flower.x - x, flower.z - z) < r) { flower.cut = true; plant(flower, 0); changed = true; gone.push(flower); } });
          if (changed) kinds[key].mesh.instanceMatrix.needsUpdate = true;
        });
        gone.forEach(function (flower) {                          // its petals flutter away, or its seeds take to the air
          const y = flower.y * flower.size;
          if (flower.kind === "clock") for (let i = 0; i < 46; i++) { const a = random() * TAU, b = random() * 2 - 1, q = Math.sqrt(1 - b * b); lawn.seed(flower.x + Math.cos(a) * q * 0.1, y + b * 0.1, flower.z + Math.sin(a) * q * 0.1, Math.cos(a) * q * 0.9, 0.7 + b * 0.5 + random() * 0.7, Math.sin(a) * q * 0.9); }
          else for (let i = 0; i < 9; i++) { const a = random() * TAU; lawn.chaff(flower.x + Math.cos(a) * 0.08, y, flower.z + Math.sin(a) * 0.08, Math.cos(a) * (0.4 + random()), 1.6 + random() * 1.8, Math.sin(a) * (0.4 + random()), PETALS[flower.kind]); }
        });
        return gone;
      },
      sprout: function (x, z, r) { Object.keys(kinds).forEach(function (key) { let changed = false; kinds[key].list.forEach(function (flower) { if (flower.cut && Math.hypot(flower.x - x, flower.z - z) < r && floor.at(flower.x, flower.z) > 0.6) { flower.cut = false; plant(flower, 0); changed = true; } }); if (changed) kinds[key].mesh.instanceMatrix.needsUpdate = true; }); },
      stripes: function () {
        for (let index = 0; index < cols * rows; index++) if (floor.dust[index] < 0.05 && lies[index * 4 + 3]) { const way = Math.floor((floor.x(index) + o.width / 2) / 2) % 2 ? 1 : -1; lies[index * 4] = 128; lies[index * 4 + 1] = 128 + way * 127; lies[index * 4 + 2] = 255; }
        lay.needsUpdate = true;
        Object.keys(kinds).forEach(function (key) { kinds[key].list.forEach(function (flower) { flower.cut = floor.at(flower.x, flower.z) < 0.4; plant(flower, 0); }); kinds[key].mesh.instanceMatrix.needsUpdate = true; });
      },
      seed: function (x, y, z, vx, vy, vz) { sails[sail] = { x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, age: 0, life: 9 + random() * 9, phase: random() * TAU, size: 1 + random() * 0.6 }; sail = (sail + 1) % SAIL; },
      chaff: function (x, y, z, vx, vy, vz, colour) { bits.setColorAt(next, colour || fresh[next]); bits.instanceColor.needsUpdate = true; flying[next] = { petal: !!colour, x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, a: random() * TAU, b: random() * TAU, sa: (random() - 0.5) * 22, sb: (random() - 0.5) * 22, age: 0, life: 5 + random() * 5, size: 0.6 + random() * 0.8, down: false }; next = (next + 1) % FLY; },
      step: function (dt, time, rider, eye) {
        const blow = lawn.wind * (0.9 + 0.2 * Math.sin(time * 0.21) + 0.12 * Math.sin(time * 0.47 + 2));
        all.gust.value.x += dt * (0.55 + 3.4 * lawn.wind); all.gust.value.y += dt * (0.2 + 1.2 * lawn.wind); all.gust.value.z = blow;
        if (rider) { all.robot.value.set(rider.x, rider.z, 1.0, 1); all.robotWay.value.set(Math.sin(rider.heading || 0), Math.cos(rider.heading || 0)); }
        chunks.forEach(function (mesh) {                           // how many blades of a piece can be seen at all
          const dx = Math.max(0, Math.abs(eye.x - mesh.position.x) - PIECE / 2), dz = Math.max(0, Math.abs(eye.z - mesh.position.z) - PIECE / 2), away = Math.hypot(dx, dz);
          mesh.geometry = away > 11 ? mesh.userData.far : mesh.userData.near;
          mesh.geometry.instanceCount = Math.ceil(MOST * Math.max(0.08, Math.min(1, Math.pow(8 / Math.max(away, 0.1), 1.2))));
        });
        if (time - swayed > 0.05) { swung += Math.min(0.2, time - swayed) * (0.9 + 0.8 * lawn.wind); swayed = time; Object.keys(kinds).forEach(function (key) { kinds[key].list.forEach(function (flower) { if (!flower.cut) plant(flower, Math.sin(swung - flower.x * 0.7 - flower.z * 0.4) * 0.09 * blow); }); kinds[key].mesh.instanceMatrix.needsUpdate = true; }); }
        let sailing = false;
        for (let i = 0; i < SAIL; i++) {
          const one = sails[i];
          if (!one) continue;
          sailing = true; one.age += dt;
          const slow = Math.exp(-1.5 * dt), left = Math.min(1, (one.life - one.age) / 1.2);
          one.vx = one.vx * slow + (0.55 + 1.6 * lawn.wind) * dt; one.vz = one.vz * slow + (0.2 + 0.6 * lawn.wind) * dt; one.vy = one.vy * slow + (0.10 * Math.sin(one.age * 0.8 + one.phase) - 0.06) * dt * 2;
          one.x += one.vx * dt; one.y = Math.max(0.25, one.y + one.vy * dt); one.z += one.vz * dt;
          if (left <= 0) sails[i] = null;
          dummy.position.set(one.x, one.y, one.z); dummy.rotation.set(Math.sin(one.age * 1.3 + one.phase) * 0.35, one.age * 0.6 + one.phase, Math.cos(one.age * 1.1 + one.phase) * 0.35); dummy.scale.setScalar(Math.max(0.0001, one.size * left)); dummy.updateMatrix(); seedling.setMatrixAt(i, dummy.matrix);
        }
        if (sailing) seedling.instanceMatrix.needsUpdate = true;
        let any = false;
        for (let i = 0; i < FLY; i++) {
          const bit = flying[i];
          if (!bit) continue;
          any = true; bit.age += dt;
          if (!bit.down) {
            const slow = Math.exp(-(bit.petal ? 3.6 : 2.4) * dt);
            bit.vy = (bit.vy - 9.8 * dt) * slow; bit.vx = bit.vx * slow + 0.5 * lawn.wind * dt; bit.vz *= slow;
            bit.x += bit.vx * dt; bit.y += bit.vy * dt; bit.z += bit.vz * dt; bit.a += bit.sa * dt; bit.b += bit.sb * dt;
            const ground = (floor.at(bit.x, bit.z) > 0.4 ? 0.5 * L.high : 0.2 * L.stub) + (o.heights ? o.heights(bit.x, bit.z) : 0);
            if (bit.y < ground && bit.vy < 0) { bit.y = ground - 0.03 * random(); bit.down = true; bit.a = Math.PI / 2 + (random() - 0.5) * 0.7; bit.b = (random() - 0.5) * 0.8; }
          }
          const left = Math.min(1, (bit.life - bit.age) / 0.8);
          if (left <= 0) flying[i] = null;
          dummy.position.set(bit.x, bit.y, bit.z); dummy.rotation.set(bit.a, bit.b, 0); dummy.scale.setScalar(Math.max(0.0001, bit.size * left)); dummy.updateMatrix(); bits.setMatrixAt(i, dummy.matrix);
        }
        if (any) bits.instanceMatrix.needsUpdate = true;
      },
    };
    return lawn;
  };
})();
