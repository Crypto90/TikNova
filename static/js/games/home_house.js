/* What every room of the house robot needs: a floor that is dull with dust and shines where it was cleaned, a deep rug on which one sees
   where the robot drove, light that comes back from the walls, the dark under furniture, and a camera that never stands behind a sofa.

   HOME.shade(THREE, width, depth, things)     how dark it is on the floor around and under what stands on it: { texture, at(x, z) };
                                               things: P3.box or { x, z, r }, with `lift` (how high its underside is, 0: it stands on the floor)
   HOME.ground(THREE, { floor, x, z, y, width, depth, map, normal, rough, tint, shade, mirror, dust, spill, thick, shine, washed, pile })      a hard floor or a part of it (pile: a carpet that is fitted, nothing on it shines), { mesh, uniforms };
                                               washed: { maps, every, tone, moss, wet: HOME.wetness }: a crust of dirt instead of dust, and wet ground where it was washed off;
                                               dust, spill: their colours [r, g, b]; thick: how little one sees through what was spilled (milk: 1)
   HOME.tiles(THREE, random, { tones, joint, specks, many, rough })      polished tiles of ours: [map, normal, rough], `many` to a side of the picture
   HOME.rug(THREE, { floor, x, z, width, depth, art, shade, random })      { group, high, on(x, z), brush(x, z, heading, r), uniforms }
   HOME.shafts(THREE, corners, { bars, long, floor })      light one can see in the air, behind a window; corners: three of its corners, bars: how many panes side by side; { mesh, step(sun, colour, strong, time) }
   HOME.probe(THREE, kit, [x, y, z])           the light of the room itself, taken where it is and thrown back: take(times, hidden); begin() before anything is made ready
   HOME.eye(kit, { width, depth, high, walls, sides, ground }) the camera behind the robot: step(dt, rider, turn, view), where it sees the robot now and in the next second;
                                               walls: P3.box with y0 and y1 (from where to where up it goes); sides: [x0, x1, z0, z1] where it may
                                               stand, if that is not the room; view: { zoom, lift }: nearer or further, higher or lower than it would
   HOME.guard(THREE, place, site, told)        what keeps that camera out of walls, things and trees, whatever the place has put there: P3.Guard with P3.air over the whole place (a generator,
                                               the game asks for it once a place is ready; a place has to do nothing for it)
   HOME.bodies(C, world, { width, depth, base, fall })      (base: how high the ground is, below hills and hollows it finds that out itself; fall: how strongly things fall, less under water; slip: how little they slide, 0.35 on a floor, 0.03 on ice) loose things with a real body: loosen(item, shape, mass, damp, turn, soft), still(shape, x, y, z, turn) (shape: or several, [[shape, where in it]]), firm: what stands firm, as plain blocks until HOME.firm gives them their shape,
                                               pusher(r) (something else that drives and pushes them), remove(body), step(dt, rider); soft: { r, share }: how
                                               big it is seen from above and its weight against the robot's, so that it holds it up where it is jammed */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2;

  HOME.shade = function (THREE, width, depth, things) {
    const cell = 0.2, cols = Math.ceil(width / cell), rows = Math.ceil(depth / cell), bytes = new Uint8Array(cols * rows * 4);
    const at = function (x, z) {
      let light = 1;
      things.forEach(function (t) {
        let gap;
        if (t.r) gap = Math.hypot(x - t.x, z - t.z) - t.r;
        else { const dx = x - t.x, dz = z - t.z, lx = Math.abs(dx * t.cos - dz * t.sin) - t.hx, lz = Math.abs(dx * t.sin + dz * t.cos) - t.hz; gap = lx > 0 || lz > 0 ? Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) : Math.max(lx, lz); }
        const lift = t.lift || 0, much = (t.much === undefined ? 0.5 : t.much) * (gap > 0 ? Math.exp(-gap / (0.55 + lift * 0.5)) * (lift ? 0.5 : 1) : lift ? 0.5 + 0.5 * (1 - Math.exp(gap / (lift * 0.8))) : 1);
        light *= 1 - much;
      });
      light *= 1 - 0.42 * Math.exp(-Math.max(0, things.edge ? things.edge(x, z) : Math.min(width / 2 - Math.abs(x), depth / 2 - Math.abs(z))) / 1.1);      // along the walls
      return light;
    };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const v = Math.round(255 * at((c + 0.5) / cols * width - width / 2, depth / 2 - (r + 0.5) / rows * depth)); bytes.fill(v, (r * cols + c) * 4, (r * cols + c) * 4 + 4); }
    const texture = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat); texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
    return { texture: texture, at: at };
  };

  // What both floors read: where one is, how much dust and what was spilled there, how dark it is, how long ago it was cleaned
  const READ = `
    varying vec3 vPlace; uniform sampler2D dustMap, spillMap, shadeMap, unrestMap; uniform vec2 dustSpan; uniform float dustBeat; uniform vec3 dustTone, spillTone; uniform float spillThick;
    float unrestAt(vec2 p) { return texture2D(unrestMap, p).r; }
    float freshAt(ivec2 at) { float when = floor(texelFetch(dustMap, clamp(at, ivec2(0), textureSize(dustMap, 0) - 1), 0).b * 255.0 + 0.5); return when > 254.5 ? 0.0 : exp(-mod(dustBeat - when + 255.0, 255.0) / 16.0 * 1.1); }
    float freshOn(vec2 at) {
      vec2 cellAt = at * vec2(textureSize(dustMap, 0)) - 0.5; ivec2 cell0 = ivec2(floor(cellAt)); vec2 part = fract(cellAt);
      return mix(mix(freshAt(cell0), freshAt(cell0 + ivec2(1, 0)), part.x), mix(freshAt(cell0 + ivec2(0, 1)), freshAt(cell0 + ivec2(1, 1)), part.x), part.y);
    }
    float softly(sampler2D map, vec2 at) { vec2 dot1 = 0.8 / vec2(textureSize(map, 0)); return texture2D(map, at).g * 0.36 + 0.16 * (texture2D(map, at + dot1).g + texture2D(map, at - dot1).g + texture2D(map, at + vec2(dot1.x, -dot1.y)).g + texture2D(map, at + vec2(-dot1.x, dot1.y)).g); }`;
  const shared = function (THREE, o) {
    const floor = o.floor;
    return { dustMap: { value: floor.texture }, spillMap: { value: floor.meshes[1].material.alphaMap }, shadeMap: { value: o.shade.texture }, unrestMap: { value: window.P3.unrest(THREE) }, dustSpan: { value: new THREE.Vector2(floor.cols * floor.cell, floor.rows * floor.cell) }, dustBeat: floor.beat,
      dustTone: { value: new THREE.Color().fromArray(o.dust || [0.31, 0.29, 0.262]) }, spillTone: { value: new THREE.Color().fromArray(o.spill || [0.050, 0.016, 0.006]) }, spillThick: { value: o.thick || 0 } };
  };

  /** A floor that is laid piece by piece (mats, boards, slabs), for HOME.ground's `sheet`: each piece shows its own part of the picture and lies its own way.
      pieces: [x, z, width, depth, u0, v0, u1, v1, turned] each: u runs along x, or along z where it is turned; at [x, z] the ground stands */
  HOME.quilt = function (THREE, pieces, at) {
    const pos = new Float32Array(pieces.length * 12), nor = new Float32Array(pieces.length * 12), uv = new Float32Array(pieces.length * 8), index = [], ox = at && at[0] || 0, oz = at && at[1] || 0;
    pieces.forEach(function (p, n) { [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s, k) { const i = n * 4 + k, a = (s[0] + 1) / 2, b = (s[1] + 1) / 2; pos.set([p[0] - ox + s[0] * p[2] / 2, -(p[1] - oz) + s[1] * p[3] / 2, 0], i * 3); nor[i * 3 + 2] = 1; uv.set(p[8] ? [p[4] + (p[6] - p[4]) * b, p[7] - (p[7] - p[5]) * a] : [p[4] + (p[6] - p[4]) * a, p[5] + (p[7] - p[5]) * b], i * 2); }); index.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3); });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setIndex(index); return g;
  };
  HOME.ground = function (THREE, o) {
    const material = new THREE.MeshStandardMaterial({ map: o.map, normalMap: o.normal, roughnessMap: o.rough, color: o.tint || 0xffffff }), uniforms = Object.assign(shared(THREE, o), { shine: { value: o.shine === undefined ? 0.6 : o.shine }, blurred: { value: o.polish ? 2.6 - 2.0 * o.polish : 2.6 } });
    const dirt = o.washed; if (dirt) Object.assign(uniforms, { grimeMap: { value: dirt.maps[0] }, grimeNor: { value: dirt.maps[1] }, grimeEvery: { value: 1 / (dirt.every || 6) }, grimeTone: { value: new THREE.Vector3().fromArray(dirt.tone || [1, 1, 1]) }, mossTone: { value: new THREE.Vector3().fromArray(dirt.moss || [0.05, 0.07, 0.02]) }, wetMap: { value: dirt.wet.texture }, wetSpan: { value: dirt.wet.span } });      // a crust that is washed off: what was under it is wet for a while (HOME.wetness)
    const crisp = o.crisp; if (crisp) Object.assign(uniforms, { crispMap: { value: crisp.maps[0] }, crispNor: { value: crisp.maps[1] }, crispEvery: { value: 1 / crisp.every }, crispBump: { value: crisp.bump === undefined ? 1 : crisp.bump } });      // a pattern that repeats, seen as sharp as it was drawn, wherever the floor's own (coarser) picture has no blue in its third part
    const runes = o.runes; if (runes) Object.assign(uniforms, { runeMap: { value: runes.map }, runes: { value: new THREE.Vector4(runes.strong === undefined ? 1 : runes.strong, 0, 0, 0) }, runesFrom: { value: new THREE.Vector2().fromArray(runes.from || [0, 0]) } });      // signs in the floor that shine as soon as nothing lies on them any more; runes: how bright, the time, how far a ring of light has gone from its middle and how bright that is
    if (o.bump) material.normalScale.setScalar(o.bump); if (o.waves) Object.assign(uniforms, { waveMap: { value: o.waves.texture }, waveSpan: { value: o.waves.span } });      // water: HOME.waves, its slopes bend what is mirrored
    const sheet = o.sheet || new THREE.PlaneGeometry(o.width, o.depth, o.heights ? Math.ceil(o.width / 0.5) : 1, o.heights ? Math.ceil(o.depth / 0.5) : 1); if (o.heights && !o.sheet) { const p = sheet.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, o.heights(p.getX(i) + (o.x || 0), -p.getY(i) + (o.z || 0))); sheet.computeVertexNormals(); }      // heights(x, z): a ground with hills
    const mesh = new THREE.Mesh(sheet, material); mesh.rotation.x = -Math.PI / 2; mesh.receiveShadow = true; mesh.position.set(o.x || 0, o.y || 0, o.z || 0);
    const mirror = o.mirror ? window.P3.Mirror(THREE, o.mirror, mesh, o.sharp || 720) : null;
    if (mirror) Object.assign(uniforms, { mirrorMap: { value: mirror.texture }, mirrorMatrix: { value: mirror.matrix } });
    material.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlace;" + (mirror ? "\nuniform mat4 mirrorMatrix; varying vec4 vMirror;" : ""))
        .replace("#include <project_vertex>", "#include <project_vertex>\n\tvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;" + (mirror ? "\n\tvMirror = mirrorMatrix * vec4(transformed, 1.0);" : ""));
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>" + READ + "\nuniform float shine, blurred;" + (crisp ? "\nuniform sampler2D crispMap, crispNor; uniform float crispEvery, crispBump;" : "") + (runes ? "\nuniform sampler2D runeMap; uniform vec4 runes; uniform vec2 runesFrom;" : "") + (dirt ? "\nuniform sampler2D grimeMap, grimeNor, wetMap; uniform float grimeEvery; uniform vec3 grimeTone, mossTone; uniform vec2 wetSpan;" : "") + (o.waves ? "\nuniform sampler2D waveMap; uniform vec2 waveSpan; float waveOn(vec2 p) { return texture2D(waveMap, vec2(p.x, -p.y) / waveSpan + 0.5).r; }" : "") + (mirror ? "\nuniform sampler2D mirrorMap; varying vec4 vMirror;" : ""))
        .replace("#include <map_fragment>", `#include <map_fragment>
          ${crisp ? "vec2 crispAt = vec2(vPlace.x, -vPlace.z) * crispEvery; float crispOn = 1.0 - smoothstep(0.35, 0.65, texture2D(roughnessMap, vRoughnessMapUv).b); diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(crispMap, crispAt).rgb * " + (crisp.tinted ? "diffuseColor.rgb * 2.0" : "diffuse") + ", crispOn);" : ""}
          vec2 spot = vPlace.xz, onDust = vec2(spot.x, -spot.y) / dustSpan + 0.5;
          float lies = softly(dustMap, onDust), wool = unrestAt(spot * 0.11), fine = unrestAt(spot * 0.83 + 0.4), lint = unrestAt(spot * vec2(3.1, 3.7));
          lies = clamp(lies + lies * (1.0 - lies) * 4.0 * (0.5 * (fine - 0.5) + 0.35 * (lint - 0.5)), 0.0, 1.0);
          float grit = unrestAt(spot * vec2(9.7, 8.9)), film = lies * (0.58 + 0.12 * smoothstep(0.30, 0.68, wool) + 0.10 * (fine - 0.5) + 0.22 * (grit - 0.5)), wet = softly(spillMap, onDust), pool = smoothstep(0.16, 0.34, wet + 0.10 * (fine - 0.5)), fresh = freshOn(onDust) * (1.0 - lies);
          ${dirt ? `float joint = 1.0 - texture2D(roughnessMap, vRoughnessMapUv).r, laid = texture2D(dustMap, onDust).g, crust = smoothstep(0.26, 0.46, laid + 0.30 * (fine - 0.5) + 0.22 * (grit - 0.5) + 0.16 * joint), wetNow = texture2D(wetMap, vec2(spot.x, -spot.y) / wetSpan + 0.5).r, soaked = smoothstep(0.10, 0.42, wetNow * 1.15 + 0.35 * joint - 0.42 * fine - 0.12 * lint + 0.10 * step(0.01, wetNow)) * step(0.004, wetNow);
          vec2 g1 = spot * grimeEvery, g2 = mat2(0.80, 0.60, -0.60, 0.80) * spot * grimeEvery * 0.47 + 0.3; float mixes = smoothstep(0.38, 0.62, wool); vec3 mud = mix(texture2D(grimeMap, g1).rgb, texture2D(grimeMap, g2).rgb, mixes) * grimeTone * (0.72 + 0.5 * wool); mud = mix(mud, mossTone * (0.7 + 0.6 * lint), smoothstep(0.52, 0.66, unrestAt(spot * 0.061 + 0.7)) * smoothstep(0.10, 0.45, joint + 0.35 * grit)); mud *= mix(1.0, 0.52, soaked);
          diffuseColor.rgb *= 1.0 - 0.52 * soaked; diffuseColor.rgb = mix(diffuseColor.rgb, mud, crust * mix(0.80, 1.0, clamp(joint * 2.0 + 0.4 * grit, 0.0, 1.0))); film = crust;` : `diffuseColor.rgb = mix(diffuseColor.rgb, dustTone * (0.90 + 0.22 * lint), clamp(film, 0.0, 1.0));`}
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * mix(vec3(0.40, 0.21, 0.11), spillTone, spillThick), spillTone, max(0.25 + 0.55 * smoothstep(0.3, 0.9, wet), spillThick)), pool);`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
          roughnessFactor = mix(mix(roughnessFactor * 0.74, roughnessFactor * 0.46, fresh * 0.7), 1.0, clamp(film * 1.7, 0.0, 1.0));
          ${dirt ? "roughnessFactor = mix(roughnessFactor, mix(0.26, 0.05, smoothstep(0.12, 0.42, joint + 0.25 * (wetNow - 0.6))), soaked * (1.0 - 0.55 * crust));" : ""}
          ${o.pile ? "float pile = " + (crisp && o.pile === "crisp" ? "crispOn" : "1.0") + "; roughnessFactor = mix(roughnessFactor, 1.0, pile); diffuseColor.rgb *= 1.0 + 0.22 * fresh * pile;" : ""} roughnessFactor = mix(roughnessFactor, 0.06, pool);`)
        .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>" + (o.pile ? "\n          { float dull = mix(1.0, 0.12, pile * (1.0 - pool)); material.specularColor *= dull; material.specularF90 *= dull; }" : ""))
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          ${crisp ? "{ vec3 cn = texture2D(crispNor, crispAt).xyz * 2.0 - 1.0; cn.xy *= crispBump; normal = normalize(mix(normal, normalize((viewMatrix * vec4(cn.x, cn.z, -cn.y, 0.0)).xyz), crispOn)); }" : ""}
          { vec2 by = 1.2 / vec2(textureSize(spillMap, 0)); vec2 slope = vec2(softly(spillMap, onDust - vec2(by.x, 0.0)) - softly(spillMap, onDust + vec2(by.x, 0.0)), softly(spillMap, onDust - vec2(0.0, by.y)) - softly(spillMap, onDust + vec2(0.0, by.y)));      // what is spilled stands up a little at its rim, and light catches there
            vec3 upright = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), edge = normalize((viewMatrix * vec4(slope.x * 0.55, 1.0, -slope.y * 0.55, 0.0)).xyz);
            ${dirt ? "{ vec2 by1 = 1.0 / vec2(textureSize(dustMap, 0)), rim = vec2(texture2D(dustMap, onDust - vec2(by1.x, 0.0)).g - texture2D(dustMap, onDust + vec2(by1.x, 0.0)).g, texture2D(dustMap, onDust - vec2(0.0, by1.y)).g - texture2D(dustMap, onDust + vec2(0.0, by1.y)).g); vec3 gn = mix(texture2D(grimeNor, g1).xyz, texture2D(grimeNor, g2).xyz, mixes) * 2.0 - 1.0; vec3 flatly_ = normalize((viewMatrix * vec4(gn.x * 1.1 + rim.x * 0.7, 1.0, -gn.y * 1.1 - rim.y * 0.7, 0.0)).xyz); normal = normalize(mix(mix(normal, upright, soaked * smoothstep(0.12, 0.45, joint) * 0.9), flatly_, crust * 0.78)); }" : ""} normal = normalize(mix(mix(normal, upright, ${dirt ? "0.0" : "clamp(film, 0.0, 1.0) * 0.8"}), edge, pool)); }${o.waves ? ` { vec2 e = vec2(0.30, 0.0); vec2 lean = vec2(waveOn(spot - e.xy) - waveOn(spot + e.xy), waveOn(spot - e.yx) - waveOn(spot + e.yx)) / 0.60; normal = normalize(normal + (viewMatrix * vec4(lean.x, 0.0, lean.y, 0.0)).xyz * 1.5); }` : ""}`)
        .replace("#include <aomap_fragment>", `float dim = texture2D(shadeMap, onDust).r; reflectedLight.indirectDiffuse *= dim; reflectedLight.indirectSpecular *= dim${mirror ? " * mix(0.35, 1.0, film)" : ""}; reflectedLight.directDiffuse *= mix(1.0, dim, 0.45);${mirror ? " reflectedLight.directSpecular *= 0.35;" : ""}`)
        .replace("#include <opaque_fragment>", mirror ? `
          { float flatly = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), much = (0.05 + 0.62 * pow(flatly, 3.0)) * shine * (1.0 - clamp(film * 1.6, 0.0, 1.0)) * smoothstep(0.15, 0.80, dim);      // as varnish does it: little when one looks down on it, more the flatter one looks; nothing under dust
            much = mix(much * (1.0 + 0.6 * fresh), 0.05 + 0.62 * pow(flatly, 3.2), pool);${dirt ? " much = mix(much, (0.05 + 0.60 * pow(flatly, 2.6)) * (0.55 + 0.45 * smoothstep(0.12, 0.42, joint)) * smoothstep(0.15, 0.80, dim), soaked * (1.0 - 0.9 * crust));" : ""}
            vec2 seenAt = vMirror.xy / vMirror.w + (normal.xy - normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz).xy) * 0.045;
            vec3 seen = texture2D(mirrorMap, seenAt, mix(blurred, 0.4, max(pool, ${dirt ? "soaked * 0.75" : "fresh * 0.4"}))).rgb;
            outgoingLight = outgoingLight * (1.0 - 0.5 * much) + min(seen, vec3(3.0)) * much; }
          #include <opaque_fragment>` : "#include <opaque_fragment>");
    };
    if (runes) { const before = material.onBeforeCompile; material.onBeforeCompile = function (shader) { before(shader); shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n { float r_ = length(spot - runesFrom), bare = 1.0 - smoothstep(0.03, 0.22, lies); totalEmissiveRadiance += texture2D(runeMap, vMapUv).rgb * bare * (runes.x * (0.70 + 0.30 * sin(runes.y * 1.3 - r_ * 0.45)) + 2.4 * fresh + runes.w * exp(-(r_ - runes.z) * (r_ - runes.z) * 0.35)); }"); }; }
    material.customProgramCacheKey = function () { return "home-ground" + (runes ? "-runes" : "") + (crisp ? "-crisp" : "") + (dirt ? "-washed" : "") + (mirror ? "-mirror" : "") + (o.waves ? "-waves" : "") + (o.pile ? "-pile" + (o.pile === "crisp" ? "-part" : "") : "") + (crisp && crisp.tinted ? "-tinted" : ""); };
    if (dirt) mesh.userData.keeps = dirt.maps.concat(dirt.wet ? [dirt.wet.texture] : []);
    return { mesh: mesh, mirror: mirror, uniforms: uniforms };
  };

  HOME.tiles = function (THREE, random, o) {
    const S = 1024, many = o.many || 4, t = S / many, kinds = [];
    const map = HOME.paint(THREE, S, S, function (g) {
      for (let r = 0; r < many; r++) for (let c = 0; c < many; c++) {
        const tone = o.tones[o.check ? (r + c) % 2 : Math.floor(random() * o.tones.length)], k = 1 + (random() - 0.5) * 0.07; kinds.push(random()); g.fillStyle = "rgb(" + tone.map(function (v) { return Math.round(v * k); }).join(",") + ")"; g.fillRect(c * t, r * t, t, t);
        g.save(); g.beginPath(); g.rect(c * t, r * t, t, t); g.clip(); g.translate(c * t, r * t);
        for (let n = 0; n < (o.specks || 0) * t * t / 1000; n++) { const s = 0.6 + Math.pow(random(), 4) * 3.4, light = random(); g.fillStyle = light < 0.45 ? "rgba(255,252,244," + (0.10 + random() * 0.30) + ")" : light < 0.85 ? "rgba(60,54,48," + (0.08 + random() * 0.26) + ")" : "rgba(150,96,60,.30)"; g.beginPath(); g.ellipse(random() * t, random() * t, s, s * (0.6 + random() * 0.4), random() * 3, 0, TAU); g.fill(); }
        for (let n = 0; n < (o.veins || 0); n++) { let x = random() * t, y = random() * t, a = random() * TAU; g.strokeStyle = (tone[0] > 120 ? "rgba(70,72,78," : "rgba(235,232,225,") + (0.10 + random() * 0.22) + ")"; g.lineWidth = 0.7 + random() * 2.6; g.beginPath(); g.moveTo(x, y); for (let i = 0; i < 26; i++) { a += (random() - 0.5) * 0.9; x += Math.cos(a) * t * 0.06; y += Math.sin(a) * t * 0.06; g.lineTo(x, y); } g.stroke(); }
        g.restore();
      }
      g.strokeStyle = o.joint || "#6d6a65"; g.lineWidth = o.seam || 3; for (let n = 0; n <= many; n++) { g.beginPath(); g.moveTo(n * t, 0); g.lineTo(n * t, S); g.moveTo(0, n * t); g.lineTo(S, n * t); g.stroke(); }
    }), plain = function (fill, line) { const p = HOME.paint(THREE, S, S, function (g) { g.fillStyle = fill; g.fillRect(0, 0, S, S); line(g); }); p.colorSpace = THREE.NoColorSpace; return p; };
    const nor = plain("rgb(128,128,255)", function (g) { for (let r = 0; r < many; r++) for (let c = 0; c < many; c++) { g.fillStyle = "rgb(" + Math.round(128 + (kinds[r * many + c] - 0.5) * 3) + "," + Math.round(128 + (kinds[c * many + r] - 0.5) * 3) + ",255)"; g.fillRect(c * t, r * t, t, t); } for (let n = 0; n <= many; n++) { [["rgb(96,128,250)", -2, 0], ["rgb(160,128,250)", 1, 0], ["rgb(128,160,250)", 0, -2], ["rgb(128,96,250)", 0, 1]].forEach(function (e) { g.fillStyle = e[0]; if (e[1]) g.fillRect(n * t + e[1], 0, 2, S); else g.fillRect(0, n * t + e[2], S, 2); }); } });      // no tile lies quite like the next one: what is mirrored breaks at the joints
    const arm = plain("rgb(255," + Math.round(255 * (o.rough || 0.28)) + ",0)", function (g) { g.strokeStyle = "rgb(200,210,0)"; g.lineWidth = o.seam || 3; for (let n = 0; n <= many; n++) { g.beginPath(); g.moveTo(n * t, 0); g.lineTo(n * t, S); g.moveTo(0, n * t); g.lineTo(S, n * t); g.stroke(); } });
    [map, nor, arm].forEach(function (p) { p.wrapS = p.wrapT = THREE.RepeatWrapping; p.repeat.set(o.repeat[0], o.repeat[1]); });
    return [map, nor, arm];
  };

  /** A picture of wool: thick yarn, every tuft of it a little different in height (red) and colour (green). */
  function yarn(THREE, random) {
    const tufts = 128, per = 4, w = tufts * per, bytes = new Uint8Array(w * w * 4), own = []; for (let i = 0; i < tufts * tufts; i++) own.push([random() - 0.5, random() - 0.5, 0.55 + random() * 0.45, random()]);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const cx = Math.floor(x / per), cy = Math.floor(y / per); let high = 0, tone = 0.5;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const t = own[((cy + j + tufts) % tufts) * tufts + (cx + i + tufts) % tufts], dx = (x + 0.5) / per - (cx + i + 0.5 + t[0] * 0.7), dy = (y + 0.5) / per - (cy + j + 0.5 + t[1] * 0.7), h = t[2] * Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / 0.62)); if (h > high) { high = h; tone = t[3]; } }
      const i = (y * w + x) * 4; bytes[i] = Math.round(high * 255); bytes[i + 1] = Math.round(tone * 255); bytes[i + 3] = 255;
    }
    const t = new THREE.DataTexture(bytes, w, w, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  }

  HOME.rug = function (THREE, o) {
    const random = o.random || Math.random, group = new THREE.Group(), HIGH = o.high || 0.13, cell = 0.14, cols = Math.ceil(o.width / cell), rows = Math.ceil(o.depth / cell), bytes = new Uint8Array(cols * rows * 4), lay = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = (r * cols + c) * 4, a = Math.sin(c * 0.11 + r * 0.05) * 2 + Math.sin(r * 0.13 - c * 0.07) * 2 + random() * 0.8; bytes[i] = 128 + Math.cos(a) * 62; bytes[i + 1] = 128 + Math.sin(a) * 62; bytes[i + 3] = 255; }      // people walked here all evening: it lies every way
    lay.magFilter = lay.minFilter = THREE.LinearFilter; lay.needsUpdate = true;
    const uniforms = Object.assign(shared(THREE, o), { yarnMap: { value: yarn(THREE, random) }, layMap: { value: lay }, rugAt: { value: new THREE.Vector4(o.x, o.z, o.width, o.depth) } }); group.userData.keeps = [lay, uniforms.yarnMap.value];
    const material = new THREE.MeshStandardMaterial({ map: o.art, roughness: 1, envMapIntensity: 0.95 });
    material.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlace;").replace("#include <project_vertex>", "#include <project_vertex>\n\tvPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>" + READ + "\nuniform sampler2D yarnMap, layMap; uniform vec4 rugAt;")
        .replace("#include <map_fragment>", `
          vec2 spot = vPlace.xz, onDust = vec2(spot.x, -spot.y) / dustSpan + 0.5, onRug = (spot - rugAt.xy) / rugAt.zw; vec3 sight = normalize(vPlace - cameraPosition);
          vec2 lean = texture2D(layMap, vec2(onRug.x + 0.5, 0.5 - onRug.y)).rg * 2.0 - 1.0, perTile = vec2(0.14), step1 = sight.xz / max(0.22, -sight.y) * ${(HIGH / 10).toFixed(4)};
          float blur = max(0.0, log2(max(length(dFdx(spot)), length(dFdy(spot))) * 0.14 * 512.0) - 0.3), level = 1.0; vec2 hit = spot; vec4 tuft = vec4(0.5);
          for (int n = 0; n < 11; n++) {                           // the eye goes down between the tufts until it meets one: one plain sheet, and yet it is deep
            level = 1.0 - float(n) * 0.09; hit = spot + step1 * float(n); tuft = textureLod(yarnMap, (hit - lean * level * level * 0.10) * perTile, blur);
            if (tuft.r > level) break;
          }
          float deep = mix(clamp(level, 0.0, 1.0), 0.72, clamp(blur * 0.32, 0.0, 1.0));
          diffuseColor *= texture2D(map, vec2(hit.x - rugAt.x, rugAt.y - hit.y) / rugAt.zw + 0.5);
          diffuseColor.rgb *= (0.30 + 0.80 * deep) * (0.90 + 0.20 * tuft.g) * (1.0 + 0.20 * dot(lean, normalize(sight.xz + 1e-4)));      // wool that leans away is lighter, wool that leans towards one is darker: that is all a lane on a rug is
          float lies = softly(dustMap, onDust), fine = unrestAt(spot * 0.83 + 0.4), film = lies * (0.62 + 0.26 * smoothstep(0.30, 0.68, unrestAt(spot * 0.13)) + 0.2 * (fine - 0.5)), wet = softly(spillMap, onDust), pool = smoothstep(0.10, 0.45, wet + 0.16 * (fine - 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, dustTone * 1.05 * (0.45 + 0.65 * deep), clamp(film * (0.35 + 0.75 * deep), 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * vec3(0.30, 0.15, 0.08), spillTone * (0.5 + 0.5 * deep), spillThick), pool * 0.85);`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(1.0, 0.85, pool);")
        .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(lean.x * 0.30 + (tuft.g - 0.5) * 0.35, 1.0, lean.y * 0.30 + (tuft.r - 0.5) * 0.35, 0.0)).xyz);")
        .replace("#include <aomap_fragment>", "float dim = texture2D(shadeMap, onDust).r; reflectedLight.indirectDiffuse *= dim; reflectedLight.indirectSpecular *= dim * 0.3; reflectedLight.directDiffuse *= mix(1.0, dim, 0.45);");
    };
    material.customProgramCacheKey = function () { return "home-rug-" + HIGH; };
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(o.width, o.depth), material); sheet.rotation.x = -Math.PI / 2; sheet.position.set(o.x, HIGH, o.z); sheet.receiveShadow = true;
    const hem = new THREE.Mesh(HOME.soft(THREE, o.width + 0.1, HIGH, o.depth + 0.1, HIGH * 0.48, 2), new THREE.MeshStandardMaterial({ color: o.hem || 0xb9ad99, roughness: 1 })); hem.position.set(o.x, HIGH / 2 - 0.012, o.z); hem.receiveShadow = true;
    group.add(sheet, hem);
    return { group: group, sheet: sheet, high: HIGH, uniforms: uniforms,
      /** how far onto the rug a place is: 0 beside it, 1 on it, in between on its rim */
      on: function (x, z) { return Math.max(0, Math.min(1, 0.5 + Math.min(o.width / 2 - Math.abs(x - o.x), o.depth / 2 - Math.abs(z - o.z)) / 0.5)); },
      /** brushes went over it: the wool lies the way they went */
      brush: function (x, z, heading, r) {
        const c0 = Math.max(0, Math.floor((x - r - o.x + o.width / 2) / cell)), c1 = Math.min(cols - 1, Math.floor((x + r - o.x + o.width / 2) / cell)), r0 = Math.max(0, Math.floor((o.z + o.depth / 2 - z - r) / cell)), r1 = Math.min(rows - 1, Math.floor((o.z + o.depth / 2 - z + r) / cell)), sx = Math.sin(heading) * 118, sz = Math.cos(heading) * 118;
        if (c0 > c1 || r0 > r1) return;
        for (let row = r0; row <= r1; row++) for (let c = c0; c <= c1; c++) {
          const far = Math.hypot((c + 0.5) * cell - o.width / 2 + o.x - x, o.z + o.depth / 2 - (row + 0.5) * cell - z) / r;
          if (far > 1) continue;
          const i = (row * cols + c) * 4, much = far > 0.86 ? 0.25 : 0.6; bytes[i] += (128 + sx - bytes[i]) * much; bytes[i + 1] += (128 + sz - bytes[i + 1]) * much;
        }
        lay.needsUpdate = true;
      } };
  };

  /** A block with soft edges; puff: how far its upper side bulges, as a cushion does. The pattern of a cloth lies on it in its real size (scale: units of one repeat). */
  HOME.soft = function (THREE, w, h, d, r, steps, puff, scale) {
    const n = steps || 4, seg = function (long) { return Math.max(1, Math.min(18, Math.round(long / 0.5))) + n * 2; }, g = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d)), p = g.attributes.position, uv = g.attributes.uv, a = new THREE.Vector3(), b = new THREE.Vector3(), normal = g.attributes.normal, size = scale || 3;
    const ease = function (v, half, count) {                      // more corners where it is round than where it is flat
      const t = (v / half + 1) / 2 * count, flat = count - n * 2;
      if (t <= n) return -half + r * (1 - Math.cos(t / n * Math.PI / 2)); if (t >= count - n) return half - r * (1 - Math.cos((count - t) / n * Math.PI / 2));
      return -half + r + (t - n) / flat * (2 * half - 2 * r);
    };
    for (let i = 0; i < p.count; i++) {
      a.set(ease(p.getX(i), w / 2, seg(w)), ease(p.getY(i), h / 2, seg(h)), ease(p.getZ(i), d / 2, seg(d)));
      b.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, a.x)), Math.max(-h / 2 + r, Math.min(h / 2 - r, a.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, a.z))); a.sub(b); const long = a.length(); if (long > 1e-6) a.multiplyScalar(r / long); a.add(b);
      if (puff) { const u = 1 - Math.pow(Math.abs(a.x) / (w / 2), 2.6), v = 1 - Math.pow(Math.abs(a.z) / (d / 2), 2.6), t = 1 - Math.pow(Math.abs(a.y) / (h / 2), 2.6); a.y += puff * Math.max(0, u) * Math.max(0, v) * (a.y / (h / 2)); a.x += puff * 0.35 * Math.max(0, t) * Math.max(0, v) * (a.x / (w / 2)); a.z += puff * 0.45 * Math.max(0, t) * Math.max(0, u) * (a.z / (d / 2)); }
      p.setXYZ(i, a.x, a.y, a.z); const nx = Math.abs(normal.getX(i)), ny = Math.abs(normal.getY(i)); uv.setXY(i, (nx > 0.5 ? a.z : a.x) / size + 0.5, (ny > 0.5 ? a.z : a.y) / size + 0.5);
    }
    return HOME.smooth(g);
  };
  /** One skin: corners that lie on each other get the same slope, so no seam catches the light. */
  HOME.smooth = function (g) {
    g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, sums = new Map(), key = function (i) { return Math.round(p.getX(i) * 500) + "," + Math.round(p.getY(i) * 500) + "," + Math.round(p.getZ(i) * 500); };
    for (let i = 0; i < p.count; i++) { const k = key(i), s = sums.get(k) || [0, 0, 0]; s[0] += n.getX(i); s[1] += n.getY(i); s[2] += n.getZ(i); sums.set(k, s); }
    for (let i = 0; i < p.count; i++) { const s = sums.get(key(i)), long = Math.hypot(s[0], s[1], s[2]) || 1; n.setXYZ(i, s[0] / long, s[1] / long, s[2] / long); }
    return g;
  };

  HOME.shafts = function (THREE, corners, o) {
    const SLICES = o.slices || 14, a = corners[0], u = corners[1].map(function (v, i) { return v - a[i]; }), v = corners[2].map(function (w, i) { return w - a[i]; }), at = [], own = [];
    for (let n = 0; n < SLICES; n++) { const h = (n + 0.5) / SLICES, quad = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]; quad.forEach(function (q) { at.push(q[0], q[1], h); own.push(0); }); for (let k = 0; k < 6; k++) { at.push(h, quad[k][1], quad[k][0]); own.push(1); } }      // slices along its height and across its width
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); g.setAttribute("own", new THREE.Float32BufferAttribute(own, 1));
    const look = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { from: { value: new THREE.Vector3().fromArray(a) }, u: { value: new THREE.Vector3().fromArray(u) }, v: { value: new THREE.Vector3().fromArray(v) }, way: { value: new THREE.Vector3(0, -1, 0) }, tone: { value: new THREE.Vector3() }, bars: { value: o.bars || 1 }, rows: { value: o.rows || 1 }, reach: { value: o.long || 24 }, ground: { value: o.floor || 0 }, time: { value: 0 }, unrest: { value: window.P3.unrest(THREE) }, glass: { value: o.glass || null } },
      vertexShader: "attribute float own; uniform vec3 from, u, v, way; uniform float reach; varying vec3 vAt, vOn; void main() { vec3 p = from + u * position.x + v * position.z + way * position.y * reach; vAt = p; vOn = position; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }",
      fragmentShader: "varying vec3 vAt, vOn; uniform vec3 tone; uniform float bars, rows, ground, time; uniform sampler2D unrest; void main() { if (vAt.y < ground) discard; float pane = abs(fract(vOn.x * bars) - 0.5), row = abs(fract(vOn.z * rows) - 0.5), open = smoothstep(0.5, 0.42, pane) * smoothstep(0.5, 0.40, row), drift = 0.55 + 0.9 * texture2D(unrest, vAt.xz * 0.035 + vec2(time * 0.006, vAt.y * 0.05)).r * texture2D(unrest, vAt.xy * 0.06 - time * 0.004).r * 2.0; gl_FragColor = vec4(tone * open * drift * clamp(1.0 - vOn.y, 0.0, 1.0) * smoothstep(0.0, 0.03, vOn.y), 1.0); }".replace("uniform vec3 tone;", o.glass ? "uniform vec3 tone; uniform sampler2D glass;" : "uniform vec3 tone;").replace("vec4(tone * open", o.glass ? "vec4(tone * textureLod(glass, vec2(vOn.x, vOn.z), 4.0).rgb" : "vec4(tone * open") });
    const mesh = new THREE.Mesh(g, look); mesh.frustumCulled = false; mesh.renderOrder = 3;
    return { mesh: mesh, step: function (sun, colour, strong, time) { const s = look.uniforms; s.way.value.copy(sun).multiplyScalar(-1); s.tone.value.set(colour.r, colour.g, colour.b).multiplyScalar(strong * 0.085); s.time.value = time; } };      // (a light of no strength stays in the picture: taken out, everything would be made ready anew)
  };

  HOME.probe = function (THREE, kit, at) {
    const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.4, 400, target), maker = new THREE.PMREMGenerator(kit.renderer);
    let made = null;
    const wear = function () { const before = made; made = maker.fromCubemap(target.texture); kit.scene.environment = made.texture; if (before) before.dispose(); };
    eye.position.fromArray(at); kit.scene.add(eye);
    return { begin: function () {                                 // no light yet, but of the same kind: materials that are made ready with none at all would all be made a second time later, while somebody plays
      const old = new THREE.Color(), clear = kit.renderer.getClearAlpha(); kit.renderer.getClearColor(old); kit.renderer.setClearColor(0x000000, 1);
      for (let side = 0; side < 6; side++) { kit.renderer.setRenderTarget(target, side); kit.renderer.clear(); }
      kit.renderer.setRenderTarget(null); kit.renderer.setClearColor(old, clear); wear();
    }, take: function (times, hidden) {                           // each time the light has gone from wall to wall once more
      const away = (hidden || []).filter(function (thing) { return thing.visible; }); away.forEach(function (thing) { thing.visible = false; });
      for (let n = 0; n < (times || 1); n++) { kit.renderer.shadowMap.needsUpdate = true; eye.update(kit.renderer, kit.scene); wear(); }
      away.forEach(function (thing) { thing.visible = true; });
    }, dispose: function () { kit.scene.remove(eye); target.dispose(); if (made) { if (kit.scene.environment === made.texture) kit.scene.environment = null; made.dispose(); made = null; } maker.dispose(); } };
  };

  /* The camera behind the robot. It has a few places it may take, all of them on the line behind the robot: the usual one, nearer and nearer ones that are a little higher each (a wall is
     behind the robot), higher ones that look over what stands there (a shelf, a sofa), and low ones (the robot is under a table). It takes the first one from which it sees the robot, now
     and in the next second, the way the robot drives and the view turns; so it has moved before a wall is reached. What still gets in its way is the business of P3.Guard. */
  HOME.eye = function (kit, o) {
    const camera = kit.camera, PLACES = [[5.4, 2.35], [4.7, 3.3], [4.2, 4.6], [3.6, 6.2], [2.6, 7.6], [1.6, 8.6]], NEAR = [0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.44, 0.36, 0.28, 0.2, 0.12, 0.05], SOON = [0, 0.2, 0.4, 0.62, 0.86, 1.12], ROOM = 0.7, now = { back: 5.4, high: 2.35, aim: 0.75, ahead: 3, hub: 0.95 };
    const sides = o.sides || [-o.width / 2 + ROOM, o.width / 2 - ROOM, -o.depth / 2 + ROOM, o.depth / 2 - ROOM], beyond = o.beyond === undefined ? -ROOM : o.beyond;      // edge: the wall of a room of any shape (P3.outline); beyond: how far the camera may look in over it from outside
    const spots = [{ near: 1 }].concat(NEAR.map(function (f) { return { near: f }; }), [1, 2, 3, 4, 5].map(function (n) { return { over: n }; }), [0.57, 0.4, 0.25].map(function (f) { return { low: f }; })), way = SOON.map(function () { return [0, 0, 0, 0]; });
    let air = null, last = spots.find(function (s) { return s.near === 0.12; }), chosen = spots[0], since = 0, before = null, turns = 0; const from = camera.position.clone();
    const roof = function (x, z, more) { let low = 99; o.walls.forEach(function (wall) { if (wall.y0 < 0.5 || wall.y0 > 4) return; const dx = x - wall.x, dz = z - wall.z; if (Math.abs(dx * wall.cos - dz * wall.sin) < wall.hx + more && Math.abs(dx * wall.sin + dz * wall.cos) < wall.hz + more) low = Math.min(low, wall.y0); }); return low; };
    /** From when on something is between the robot and this spot: a time of SOON, or 9. Something narrow does not count, nor what is over in a moment: the camera is past it at once. */
    const blocked = function (s) {
      let since = 9; for (let n = 0; n < way.length; n++) {
        const w = way[n], a = w[2], y = w[3] + s.high, h = w[3] + now.hub, open = function (more) { return air.reach(w[0], h, w[1], w[0] + Math.sin(a + more) * s.back, y, w[1] + Math.cos(a + more) * s.back, 0.45) === 1; };
        if (open(0) || open(0.11) && open(-0.11)) since = 9; else if (since < 9) return since; else since = SOON[n];
      }
      return 9;
    };
    const roomy = function (s) { const w = way[0]; return !s.shut && air.at(w[0] + Math.sin(w[2]) * s.back, w[3] + s.high, w[1] + Math.cos(w[2]) * s.back) > 0.45; };
    const it = { roof: roof, state: now, sides: sides,
      /** How far a spot is from the edge of where the camera may be. */
      lid: function (x, z) { const in_ = Math.min(x - sides[0], sides[1] - x, z - sides[2], sides[3] - z); return (o.edge ? Math.min(in_, o.edge(x, z) + beyond) : in_) + 0.5; },
      know: function (what) { air = what; },
      step: function (dt, rider, turn, view) {
        const land = o.ground ? o.ground(rider.x, rider.z) : 0; now.land = now.land === undefined || dt >= 1 ? land : now.land + (land - now.land) * (1 - Math.exp(-dt * 5));      // it goes up and down hills with the robot
        const calm = !!(view && view.calm), zoom = view ? view.zoom : 1, lift = view ? view.lift : 0, into = view && view.into || 0, tall = kit.tall, k = (tall ? 1.35 : 1) * zoom, big = 0.35 + 0.65 * zoom, top = Math.min(o.high - 1, o.ceil ? o.ceil(rider.x, rider.z) : 99, air ? air.top - 0.5 - now.land : 99);      // the last: no higher than it is known where there is room. into: 0 to 1, how much it looks down at something that has fallen to view.deep, from nearer by
        const up = function (n) { return Math.max(0.5, PLACES[n][1] * (tall ? 1.6 : 1) * big + lift); }, back0 = PLACES[0][0] * k, high0 = Math.min(up(0), top), most = Math.max(high0, Math.min(top, 0.9 + 3.3 * (tall ? 1.35 : 1) * big * Math.max(0.4, Math.min(1, 1 + lift / 6))));
        spots.forEach(function (s) {                              // cost: what it is like for whoever watches
          if (s.over) { s.back = PLACES[s.over][0] * k; s.high = up(s.over); s.shut = s.high > top; s.cost = 0.04 + 0.34 * s.over; } else if (s.low) { s.back = back0 * s.low; s.high = 0.62; s.cost = 2.7 - s.low; }
          else { const f = 1 - s.near; s.back = back0 * (1 - f); s.high = high0 + (most - high0) * f * (2 - f); s.cost = 1.7 * f + (calm && s.back < 1.6 ? 0.6 : 0); }      // so near that the picture tips up and down with every metre the robot drives: only if there is nothing else
          if (s === chosen) s.cost -= calm ? 0.26 : 0.06;         // who only watches would rather have it stay than go two steps back out
        }); spots.sort(function (a, b) { return a.cost - b.cost; });
        from.copy(camera.position); const spin = before === null || dt >= 1 ? 0 : Math.max(-6, Math.min(6, Math.atan2(Math.sin(turn - before), Math.cos(turn - before)) / Math.max(dt, 0.004))); before = turn; turns += (spin - turns) * (1 - Math.exp(-dt * 9));
        let quick = 1.4, under = false;
        if (air) {
          let hub = 0.95; for (let h = hub, most = 0; h > 0.4 && most < 0.42; h -= 0.09) { const free = air.at(rider.x, now.land + h, rider.z); if (free > most + 0.02) { most = free; hub = h; } } under = hub < 0.9; now.hub += (hub - now.hub) * (1 - Math.exp(-dt * 12)); if (dt >= 1) now.hub = hub;
          let x = rider.x, z = rider.z; for (let n = 0, stop = false; n < SOON.length; n++) { const w = way[n], nx = rider.x + rider.vx * SOON[n], nz = rider.z + rider.vz * SOON[n]; if (!stop && air.at(nx, now.land + 0.7, nz) > 0.5) { x = nx; z = nz; } else if (n) stop = true; w[0] = x; w[1] = z; w[2] = turn + Math.max(-1.1, Math.min(1.1, turns * SOON[n])); w[3] = now.land; }
          let best = null, late = null, when = -1; for (let n = 0; n < spots.length; n++) {
            const s = spots[n]; if (s.shut) continue; if (best && s.cost > best.cost + 0.9) break; const t = blocked(s); if (t > when + 0.1) { when = t; late = s; } if (t < 9) continue;
            const w = way[0], a = w[2], there = dt >= 1 || s === chosen || air.reach(from.x, from.y, from.z, w[0] + Math.sin(a) * s.back, w[3] + s.high, w[1] + Math.cos(a) * s.back, 0.3) === 1; if (there) { best = s; break; } if (!best) best = s;      // rather one that it can get to without a way round something
          } if (!best) best = when > 0 ? late : roomy(chosen) ? chosen : spots.find(roomy) || last;      // nobody sees it anywhere (it drives through the branches of a tree): it stays where there is room, and does not go in after it
          if (dt >= 1) { chosen = best; since = 0; quick = 50; }
          else if (best !== chosen) { const t = chosen.shut ? 0 : blocked(chosen); if (t < 9) { chosen = best; since = 0; } else { since += dt; if (since > (calm ? 3 : 0.7)) { chosen = best; since = 0; } } } else since = 0;
          const far = chosen.back - now.back, rise = chosen.high - now.high; quick = dt >= 1 ? 50 : far < -0.05 || rise > 0.05 && far < 0.05 ? calm ? 1.25 : 2.2 : calm ? 1 : 1.4;
        } else chosen = spots[0];
        const goal = { back: chosen.back, high: chosen.high, aim: under ? 0.55 : 0.75, ahead: 3 * Math.pow(Math.min(1, chosen.back / back0), 1.85) };
        ["back", "high", "aim", "ahead"].forEach(function (key) { P3.settle(now, key, goal[key], quick, dt); });
        const fov = tall ? 58 : 46; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
        const reach = now.back * (1 - 0.76 * into), sin = Math.sin(turn), cos = Math.cos(turn), ax = rider.x + sin * reach, az = rider.z + cos * reach, ahead = now.ahead * (1 - into);
        camera.up.set(0, 1, 0); camera.position.set(ax, o.ground ? Math.max(now.land + now.high, o.ground(ax, az) + 0.6) : now.high, az);
        camera.lookAt(rider.x - sin * ahead, (now.land + now.aim) * (1 - into) + (into ? view.deep * into : 0), rider.z - cos * ahead);
      } };
    kit.eye = it; return it;
  };

  /** What keeps the camera out of walls, things and trees: a generator, once a place is ready. → P3.Guard, and the eye of the place knows as well where there is room; also if the place
      has put something of its own round it (kit.eye: the last HOME.eye that was made).
      told: what place.step is told. eye.turns: { parts, far(x, y, z) } large things of a place that turn or drive all the time, and how far a spot is from the nearest of them now */
  HOME.guard = function* (THREE, place, site, told) {
    const turns = place.eye.turns, W = place.width / 2, D = place.depth / 2, last = site.kit.eye, own = place.eye.know ? place.eye : last && last.state === place.eye.state ? last : {}, s = own.sides || [-W, W, -D, D], from = place.tour(0), start = place.start, land = function (x, z) { return place.ground ? place.ground(x, z) : 0; }; let low = 0; for (let x = -W; x <= W; x += 2) for (let z = -D; z <= D; z += 2) { const y = land(x, z); if (y < low) low = y; }
    const span = function (half, a, b, c) { return [-half - 12 + Math.floor((Math.min(-half - 2, a - 1, c - 2) + half + 12) * 2) / 2, Math.max(half + 2, b + 1, c + 2)]; };
    const air = yield* P3.air(THREE, site.root, { x: span(W, s[0], s[1], from[0]), z: span(D, s[2], s[3], from[2]), y: [Math.floor(Math.max(-3, low)) - 1, Math.max(Math.min(place.high + 2, 15), from[1] + 1.5, place.clip ? 0 : Math.min(place.above || place.high, 24) + 1)], skip: [place.litter && place.litter.group, place.lawn && place.lawn.group].concat(place.floor && place.floor.meshes || [], turns ? turns.parts : []), more: turns && turns.far, loose: place.bodies ? place.bodies.loose : [], nudge: told && function () { for (let n = 1; n < 11; n++) place.step(0.05, n * 0.05, told); },
      free: [[start.x, land(start.x, start.z) + 0.9, start.z], [from[0], from[1], from[2]]], lid: own.lid });
    if (own.know) own.know(air); site.kit.eye = null; return P3.Guard(THREE, site.kit.camera, air);
  };

  HOME.bodies = function (C, world, room) {
    const space = new C.World({ gravity: new C.Vec3(0, -26, 0) }), loose = [], hull = new C.Body({ type: C.Body.KINEMATIC, allowSleep: false });
    space.broadphase = new C.SAPBroadphase(space); space.allowSleep = true; Object.assign(space.defaultContactMaterial, { friction: 0.35, restitution: 0.25 });
    const still = function (shape, x, y, z, turn) { const b = new C.Body({ type: C.Body.STATIC }); if (Array.isArray(shape)) shape.forEach(function (s) { b.addShape(s[0], s[1]); }); else b.addShape(shape); b.position.set(x, y, z); if (turn) b.quaternion.setFromEuler(turn[0], turn[1], turn[2]); b.updateAABB(); space.addBody(b); return b; };      // where it stands has to be known before it is entered: what looks for contacts sorts by it, and never asks again
    // The engine holds a thing back with its whole weight at each of its corners, and as if a second had gone by in every step: a box
    // that is hit would stand still at once. Here every pair shares its rubbing among its corners, for as long as the step is: it glides on.
    const STEP = 1 / 120, narrow = space.narrowphase, meet = narrow.getContacts, pairs = new Map();
    narrow.getContacts = function (a, b, world_, touching, before_, rubbing, pool) {
      meet.call(narrow, a, b, world_, touching, before_, rubbing, pool); pairs.clear();
      const key = function (one) { return one.bi.id * 65536 + one.bj.id; };
      for (let i = 0; i < rubbing.length; i++) pairs.set(key(rubbing[i]), (pairs.get(key(rubbing[i])) || 0) + 1);
      for (let i = 0; i < rubbing.length; i++) { const share = 2 * STEP / pairs.get(key(rubbing[i])); rubbing[i].minForce *= share; rubbing[i].maxForce *= share; }
    };
    const land = room && room.ground, foot = room && room.foot || land; let base = room && room.base || 0; if (land) { const s = 1, cols = Math.ceil(room.width / s) + 1, rows = Math.ceil(room.depth / s) + 1, data = []; for (let i = 0; i < cols; i++) { data.push([]); for (let j = 0; j < rows; j++) data[i].push(land(-room.width / 2 + i * s, room.depth / 2 - j * s) + 3); } if (room.base === undefined) data.forEach(function (row) { row.forEach(function (y) { base = Math.min(base, y - 3); }); }); still(new C.Heightfield(data, { elementSize: s }), -room.width / 2, -3, room.depth / 2, [-Math.PI / 2, 0, 0]); }      // hills, and hollows: the plane lies below the lowest of them
    still(new C.Plane(), 0, base, 0, [-Math.PI / 2, 0, 0]);
    if (room && room.fall) space.gravity.set(0, -room.fall, 0); if (room && room.slip !== undefined) space.defaultContactMaterial.friction = room.slip;
    const firm = world.rounds.map(function (r) { return { of: r, round: true, body: still(new C.Cylinder(r.r, r.r, 3, 14), r.x, 1.5, r.z) }; }).concat(world.boxes.map(function (b) { return { of: b, round: false, body: still(new C.Box(new C.Vec3(b.hx, 3, b.hz)), b.x, 3, b.z, [0, b.turn, 0]) }; }));      // plain blocks, until HOME.firm gives them the shape of what one sees there
    if (world.edge) world.edge.line.forEach(function (a, n, line) { const b = line[(n + 1) % line.length], dx = b[0] - a[0], dz = b[1] - a[1], long = Math.hypot(dx, dz); if (long < 0.01) return; const s = world.edge((a[0] + b[0]) / 2 + dz / long * 0.5, (a[1] + b[1]) / 2 - dx / long * 0.5) < 0 ? 1 : -1; still(new C.Box(new C.Vec3(long / 2 + 0.1, 3, 0.5)), (a[0] + b[0]) / 2 + s * dz / long * 0.5, 3, (a[1] + b[1]) / 2 - s * dx / long * 0.5, [0, Math.atan2(-dz, dx), 0]); });      // the wall of a room of any shape
    hull.addShape(new C.Cylinder(0.98, 0.98, 0.72, 20), new C.Vec3(0, 0.42, 0)); space.addBody(hull);
    let before = null; const rubs = space.defaultContactMaterial.friction * -space.gravity.y;
    const drop = function (one) { loose.splice(loose.indexOf(one), 1); space.removeBody(one.body); if (one.soft) world.soft.splice(world.soft.indexOf(one.soft), 1); return one.item; };
    return { space: space, loose: loose, still: still, firm: firm,
      /** Something else that drives: { body, to(x, z, dt), away() }. */
      pusher: function (r) { const b = new C.Body({ type: C.Body.KINEMATIC, allowSleep: false }); b.addShape(new C.Cylinder(r, r, 0.5, 14), new C.Vec3(0, 0.3, 0)); b.position.set(0, -9, 0); space.addBody(b); return { body: b, to: function (x, z, dt) { if (b.position.y > -1) b.velocity.set((x - b.position.x) / dt, 0, (z - b.position.z) / dt); b.position.set(x, land ? land(x, z) : 0, z); }, away: function () { space.removeBody(b); } }; },
      remove: function (body) { const one = loose.find(function (other) { return other.body === body; }); return one ? drop(one) : null; },
      loosen: function (item, shape, mass, damp, turn, soft) { const b = new C.Body({ mass: mass, linearDamping: damp, angularDamping: damp, sleepSpeedLimit: 0.18, sleepTimeLimit: 0.6 }); b.addShape(shape, new C.Vec3(), turn); b.position.copy(item.position); b.quaternion.copy(item.quaternion); space.addBody(b); const one = { item: item, body: b, soft: soft ? { x: b.position.x, z: b.position.z, r: soft.r, vx: 0, vz: 0, share: soft.share || 0.1 } : null }; if (one.soft) world.soft.push(one.soft); loose.push(one); return b; },
      step: function (dt, rider) {
        hull.position.set(rider.x, foot ? foot(rider.x, rider.z) : 0, rider.z); hull.quaternion.setFromEuler(0, rider.heading, 0); hull.velocity.set(rider.vx, 0, rider.vz); hull.angularVelocity.set(0, before === null ? 0 : (rider.heading - before) / dt, 0); before = rider.heading;
        if (Math.abs(rider.speed) > 0.1) loose.forEach(function (one) {      // what it leans against gives way, however it lies: a pouf on its side is narrow where the bumper meets it
          const p = one.body.position, v = one.body.velocity, dx = p.x - rider.x, dz = p.z - rider.z, far = Math.hypot(dx, dz) || 1; if (!one.soft || p.y > 1.7 || far > one.soft.r + 1.04) return;
          const pushes = rider.speed * (Math.sin(rider.heading) * dx + Math.cos(rider.heading) * dz) / far, goes = (v.x * dx + v.z * dz) / far; if (pushes < 0.1) return;
          one.body.wakeUp(); if (goes < pushes) { const more = Math.min(pushes - goes, (pushes - goes) * Math.min(1, dt * 14) + rubs * dt) / far; v.x += dx * more; v.z += dz * more; }      // rubs: what the floor holds back, or a slow robot would never get anything going
        });
        space.step(STEP, dt, 6);
        loose.forEach(function (one) { const v = one.body.velocity; if (v.y > 2.4) v.y = 2.4; });      // what is squeezed between the robot and a table hops, it does not fly
        if (room) loose.forEach(function (one) { const p = one.body.position, v = one.body.velocity, w = room.width / 2 - 0.12, d = room.depth / 2 - 0.12; if (Math.abs(p.x) > w) { p.x = Math.sign(p.x) * w; if (v.x * p.x > 0) v.x *= -0.3; } if (Math.abs(p.z) > d) { p.z = Math.sign(p.z) * d; if (v.z * p.z > 0) v.z *= -0.3; }
          if (world.edge) { const near = world.edge(p.x, p.z); if (near < 0.12) { const h = 0.2, gx = world.edge(p.x + h, p.z) - world.edge(p.x - h, p.z), gz = world.edge(p.x, p.z + h) - world.edge(p.x, p.z - h), long = Math.hypot(gx, gz) || 1, into = (v.x * gx + v.z * gz) / long; p.x += gx / long * (0.12 - near); p.z += gz / long * (0.12 - near); if (into < 0) { v.x -= gx / long * into * 1.3; v.z -= gz / long * into * 1.3; } } }
        });      // and it is never pressed through a wall
        loose.forEach(function (one) { one.item.position.copy(one.body.position); one.item.quaternion.copy(one.body.quaternion); if (one.soft) { const p = one.body.position; one.soft.x = p.y < 1.7 ? p.x : 1e6; one.soft.z = p.z; one.soft.vx = one.body.velocity.x; one.soft.vz = one.body.velocity.z; } });      // what flies over the robot is not in its way
      } };
  };
})();
