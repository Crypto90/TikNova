/* Fallen leaves that are leaves: maple, oak, beech, birch, lime and the small red maple of Japan, each with its own outline, its veins down to the finest net, spots,
   a dry rim and a stalk (drawn by scripts/game_leaves.py into one picture that all of them share). Every kind has dried in its own way: one is curled along its rib, one across
   it, one is twisted; the back is paler than the front, and the sun shines through one that flies.

   The kinds they give to HOME.litter: leaf (autumn, seven sorts), momiji (of Japan), dead (brown and brittle), green (fresh, torn off).
   HOME.leafage(THREE, names, random)     the looks: [geometry, material] each, 1 long, lying flat, the stalk at +z; names: see SORTS
   HOME.scattered(THREE, names, places, random)     leaves that only lie there (on a wall, on a roof, beyond the fence): places: [x, y, z, size, nx, nz (how the ground leans)] each; { group } */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, COLS = 4, ROWS = 3;
  // at: which one it is in the picture; wide: WIDE in scripts/game_leaves.py; half: how far it reaches to a side; big: beside the others; bend: along its rib, across it, and how wavy its rim is; twist
  const SORTS = {
    maple: { at: 0, wide: 0.80, half: 0.63, big: 1.0, bend: [0.30, 0.20, 0.10] }, gold: { at: 2, wide: 0.80, half: 0.63, big: 0.94, bend: [-0.20, 0.34, 0.16], twist: 1 }, rust: { at: 4, wide: 0.80, half: 0.63, big: 0.98, bend: [0.62, 0.30, 0.20], twist: -1 },
    oak: { at: 1, wide: 1.15, half: 0.36, big: 1.06, bend: [0.85, 0.24, 0.16] }, beech: { at: 3, wide: 1.2, half: 0.35, big: 0.80, bend: [1.05, -0.20, 0.06] }, birch: { at: 5, wide: 1.15, half: 0.41, big: 0.66, bend: [-0.55, 0.22, 0.08] }, lime: { at: 6, wide: 1.0, half: 0.48, big: 0.84, bend: [0.42, 0.28, 0.10], twist: 1 },
    momiji: { at: 7, wide: 0.80, half: 0.61, big: 1.0, bend: [0.24, 0.32, 0.10] }, dead: { at: 8, wide: 1.15, half: 0.36, big: 1.0, bend: [1.5, 0.36, 0.26], twist: 1 }, husk: { at: 9, wide: 1.2, half: 0.35, big: 0.85, bend: [2.0, 0.30, 0.12] }, fresh: { at: 10, wide: 1.0, half: 0.48, big: 0.95, bend: [0.24, 0.20, 0.06] }, bay: { at: 11, wide: 1.3, half: 0.29, big: 1.0, bend: [0.50, -0.18, 0.05] },
  };
  const warm = function (shader) {                                // its back is pale and dull, and against the sun it glows
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n\tif (!gl_FrontFacing) { float grey = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey) * vec3(1.32, 1.02, 0.62), 0.42) * 1.10; }")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n\t{ float through = max(0.0, -dot(normal, directionalLights[0].direction)); reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.25, 0.95, 0.45) * through * 0.30; }\n#endif");
  };
  HOME.leafLook = function (THREE) {
    const pictures = HOME.leafPictures || [], look = new THREE.MeshStandardMaterial({ map: pictures[0] || null, normalMap: pictures[1] || null, alphaTest: 0.42, alphaToCoverage: true, roughness: 0.60, side: THREE.DoubleSide, envMapIntensity: 0.45 });
    look.userData.name = "leaves"; look.userData.also = warm; return look;
  };
  /** A sheet of few corners that is bent the way the leaf has dried; its outline is cut out of it by the picture. */
  const sheet = function (THREE, name, flat) {
    const sort = SORTS[name], bend = sort.bend, twist = sort.twist || 0, x0 = sort.at % COLS, y0 = Math.floor(sort.at / COLS), NX = flat ? 2 : 4, NY = flat ? 2 : 6, pos = [], uv = [], index = [], BIG = sort.big;
    const height = function (x, z) { const far = Math.hypot(x, z), a = Math.atan2(x, z); return bend[0] * x * x + bend[1] * z * z * 0.9 + bend[2] * Math.sin(a * 5 + sort.at * 2) * far * far + twist * 0.22 * x * z + 0.07 * Math.abs(x); }, on = function (x, y) { uv.push((x0 + 0.5 + x * 0.84 * sort.wide) / COLS, 1 - (y0 + 0.96 - y * 0.92) / ROWS); };
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const x = (i / NX * 2 - 1) * sort.half, y = -0.02 + 1.04 * j / NY, z = y - 0.45; pos.push(x * BIG, height(x, z) * BIG, -z * BIG); on(x, y); }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, c = a + NX + 1; index.push(a, a + 1, c, c, a + 1, c + 1); }
    if (!flat) { const s = pos.length / 3; for (let k = 0; k < 4; k++) [-1, 0, 1].forEach(function (d) { const t = k / 3, y = 0.05 - 0.34 * t; pos.push((0.07 * t * t + d * 0.012 * (1 + 0.7 * t)) * BIG, (height(0, -0.42) + 0.07 * t + (d ? 0 : 0.016)) * BIG, (0.45 - y) * BIG); on(d * 0.004, 0.14 + 0.1 * t); }); for (let k = 0; k < 3; k++) for (let c = 0; c < 2; c++) { const i = s + k * 3 + c; index.push(i, i + 1, i + 3, i + 1, i + 4, i + 3); } }      // the stalk
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); g.computeBoundingBox(); return g.translate(0, -g.boundingBox.min.y * 0.6, 0);
  };
  HOME.leafage = function (THREE, names) { const look = HOME.leafLook(THREE); return names.map(function (name) { return [sheet(THREE, name), look]; }); };
  /** The same leaves on a tree (HOME.foliage): they hang from their stalk, y up. */
  HOME.crownleaf = function (THREE, name) { const g = sheet(THREE, name, true); return g.translate(0, 0, -0.45).rotateX(-Math.PI / 2).rotateY(Math.PI); };

  HOME.scattered = function (THREE, names, places, random) {
    const group = new THREE.Group(), look = HOME.leafLook(THREE), d = new THREE.Object3D(), c = new THREE.Color(), tip = new THREE.Quaternion(); look.onBeforeCompile = warm; look.customProgramCacheKey = function () { return "strewn"; };
    names.forEach(function (name, k) {
      const mine = places.filter(function (_, n) { return n % names.length === k; }), mesh = new THREE.InstancedMesh(sheet(THREE, name), look, mine.length);
      mine.forEach(function (p, n) { d.position.set(p[0], p[1], p[2]); d.rotation.set((random() < 0.35 ? Math.PI : 0) + (random() - 0.5) * 0.4, random() * 6.283, (random() - 0.5) * 0.4); if (p[4] || p[5]) d.quaternion.premultiply(tip.set((p[5] || 0) / 2, 0, -(p[4] || 0) / 2, 1).normalize()); d.scale.setScalar(p[3] * (0.8 + random() * 0.4)); d.updateMatrix(); mesh.setMatrixAt(n, d.matrix); const t = 0.72 + random() * 0.4; mesh.setColorAt(n, c.setRGB(t, t * (0.94 + random() * 0.08), t * (0.88 + random() * 0.1))); });
      mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh);
    });
    return { group: group };
  };

  const WARM = [[1, 1, 1], [1.08, 1.02, 0.92], [0.90, 0.86, 0.84], [1.04, 0.92, 0.86], [0.78, 0.74, 0.72], [1.0, 1.05, 0.95]];
  const kind = function (names, more) {                           // bed: it makes a layer: how much higher every one of them makes the place where it lies (home_litter.js)
    return Object.assign({ pictured: true, size: 0.56, much: 3, bed: 0.045, step: 0, light: 2.3, drag: 4.5, falls: 1.15, lie: 0.05, flat: 1, looks: names.length, most: 1800, tones: WARM, dirt: [0.62, 0.32, 0.10], noise: ["home-leaf", 0.34], make: function (THREE) { return HOME.leafage(THREE, names); } }, more || {});
  };
  HOME.BITS = HOME.BITS || {};
  HOME.BITS.leaf = kind(["maple", "oak", "gold", "beech", "rust", "birch", "lime"]);
  HOME.BITS.momiji = kind(["momiji"], { size: 0.36, much: 6, most: 700, tones: [[1, 1, 1], [1.1, 0.95, 0.9], [0.85, 0.85, 0.85], [1.15, 1.3, 0.9]], dirt: [0.70, 0.14, 0.05] });
  HOME.BITS.dead = kind(["dead", "husk"], { size: 0.46, much: 5, most: 500, dirt: [0.36, 0.24, 0.14] });
  HOME.BITS.green = kind(["fresh", "bay"], { size: 0.38, much: 6, most: 400, dirt: [0.28, 0.46, 0.12], noise: ["home-petal", 0.26] });
})();
