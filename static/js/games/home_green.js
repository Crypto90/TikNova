/* What grows around a garden in the second 3D game: leaves by the thousand, each one a real leaf that catches the sun, lets it shine
   through and trembles in the wind. A hedge and a tree are such leaves on wood.

   HOME.foliage(THREE, { sun, shine, around })   makes the leaves of one garden look alike; it gives
     leaves(list, options)                  many leaves at once. list: [x, y, z, nx, ny, nz (where it looks), size, shade (0 to 1, how deep inside)]
     hedge(from, to, high, deep, random)    a clipped hedge between two places [x, z]
     (sun, shine, around: where the light comes from, its colour and strength, and what the sky adds, as HOME.sky keeps them)
     tree(x, z, high, wide, random, leaves) a tree: its trunk, its boughs and its crown (leaves: options for its leaves, their colours; y: how high it stands; fork: where the trunk ends, a share of `high`; spread: how much flatter its boughs run; thick, many: its trunk, its leaves; glow: the colour in which light shines through them); { group, trunk }: trunk is how thick it is at the foot
     blossoms(list, colour)                 small flowers in a hedge or a bush
     lavender(bushes, random)               bushes of lavender, each [x, z, size]
     step(time, wind)                       once a frame */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, TAU = Math.PI * 2, THIN = 24, LEAST = 0.22;      // from so far away on a crown has fewer leaves, and larger ones

  const lots = function (seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; };      // the same lots every time: buds and stalks have to turn alike

  HOME.foliage = function (THREE, o) {
    const P3 = window.P3, all = { breeze: { value: new THREE.Vector2(0, 1) }, sway: { value: 0 }, sun: { value: o.sun }, shine: { value: o.shine || new THREE.Vector3(1, 0.86, 0.66) }, around: { value: o.around || new THREE.Vector3(0.40, 0.46, 0.54) }, unrest: { value: P3.unrest(THREE) } };
    const UP = new THREE.Vector3(0, 1, 0); let was = 0;
    // One leaf: folded along its middle, pointed at its end
    const leaf = function () {
      const g = new THREE.BufferGeometry(), p = [0, 0, 0, -0.26, 0.30, 0.08, -0.29, 0.60, 0.09, 0, 1, 0.02, 0.29, 0.60, 0.09, 0.26, 0.30, 0.08], index = [0, 3, 2, 0, 2, 1, 0, 4, 3, 0, 5, 4];      // four triangles: there are tens of thousands of them
      g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals();
      return g;
    }();
    const SWAY = `
      { vec3 stands = instanceMatrix[3].xyz; float when = breeze.x, much = breeze.y;
        float slow = texture2D(unrest, stands.xz / 34.0 + vec2(when * -0.055, stands.y * 0.02)).r - 0.5, fast = sin(sway + stands.x * 3.1 + stands.y * 2.3 + stands.z * 1.7);
        stood.xyz += vec3(slow * 0.9, slow * 0.15, slow * 0.55) * much * clamp(stands.y / 14.0, 0.05, 1.0) + vec3(0.02, 0.03, 0.02) * fast * much * position.y; }`;
    const patch = function (material, through, warm, glow) {
      material.onBeforeCompile = function (shader) {
        Object.assign(shader.uniforms, all);
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\n" + HOME.SPARE + "uniform vec2 breeze; uniform float sway; uniform sampler2D unrest; attribute float inside; varying float vInside; varying vec2 vLeaf;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\n\ttransformed *= spareSize((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz, " + THIN.toFixed(1) + ", " + LEAST.toFixed(2) + ");\n\tvInside = inside; vLeaf = position.xy;")
          .replace("#include <project_vertex>", THREE.ShaderChunk.project_vertex.replace("mvPosition = modelViewMatrix * mvPosition;", "vec4 stood = mvPosition;" + SWAY + "\n\tmvPosition = modelViewMatrix * stood;"));
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 sun, shine, around; varying float vInside; varying vec2 vLeaf;")
          .replace("#include <color_fragment>", `#include <color_fragment>
            diffuseColor.rgb *= mix(1.0, 0.30, vInside) * (0.86 + 0.28 * smoothstep(0.0, 1.0, vLeaf.y));
            ${material.map ? "" : "diffuseColor.rgb *= 1.0 + 0.35 * smoothstep(0.035, 0.0, abs(vLeaf.x));      // its middle rib"}`)
          .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
            vec3 sunSeen = normalize((viewMatrix * vec4(sun, 0.0)).xyz);
            float behind = max(0.0, -dot(normal, sunSeen)), into = pow(max(0.0, dot(-normalize(vViewPosition), sunSeen)), 3.0);
            totalEmissiveRadiance += shine * diffuseColor.rgb * ${glow ? "vec3(" + glow.map(function (v) { return v.toFixed(2); }) + ")" : warm ? "vec3(1.45, 1.10, 0.40)" : "vec3(1.25, 1.55, 0.45)"} * (behind * 0.8 + into * 1.4) * (1.0 - vInside) * ${(through === undefined ? 1 : through).toFixed(2)};`)
          .replace("#include <lights_fragment_maps>", "").replace("#include <envmap_fragment>", "")      // what the sky adds is told in one colour (around)
          .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n\tfloat sheen = pow(max(0.0, dot(normal, normalize(sunSeen + normalize(vViewPosition)))), 22.0);\n\treflectedLight.indirectDiffuse += around * diffuseColor.rgb * mix(1.0, 0.45, vInside); reflectedLight.directDiffuse += reflectedLight.directDiffuse * sheen * 2.2 * (1.0 - vInside);");
      };
      material.customProgramCacheKey = function () { return "home-leaf-" + through + (warm ? "w" : "") + (glow || "") + (material.map ? "m" : ""); };
      return material;
    };
    /** What is seen between the leaves of a hedge: more leaves, painted. */
    const thicket = function (long, high) {
      const canvas = document.createElement("canvas"), pen = canvas.getContext("2d"); canvas.width = canvas.height = 512;
      pen.fillStyle = "#0d1a07"; pen.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 1500; i++) {
        const deep = i / 1500, x = Math.random() * 512, y = Math.random() * 512, r = 11 + Math.random() * 9;
        pen.fillStyle = "hsl(" + (88 + Math.random() * 22) + "," + (48 + Math.random() * 14) + "%," + (7 + deep * 15 + Math.random() * 5) + "%)";
        for (let dx = -512; dx <= 512; dx += 512) for (let dy = -512; dy <= 512; dy += 512) { if (x + dx < -30 || x + dx > 542 || y + dy < -30 || y + dy > 542) continue; pen.save(); pen.translate(x + dx, y + dy); pen.rotate(i * 2.4); pen.beginPath(); pen.moveTo(0, -r); pen.quadraticCurveTo(r * 0.75, -r * 0.1, 0, r); pen.quadraticCurveTo(-r * 0.75, -r * 0.1, 0, -r); pen.fill(); pen.restore(); }
      }
      const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(long / 5, high / 5); map.anisotropy = 4;
      return map;
    };
    const green = {
      group: new THREE.Group(),
      leaves: function (list, more) {
        more = more || {};
        const material = patch(new THREE.MeshLambertMaterial(Object.assign({ color: 0xffffff, side: THREE.DoubleSide }, more.map ? { map: more.map, alphaTest: 0.4, alphaToCoverage: true } : {})), more.through, more.warm, more.glow);
        const geometry = (more.shape || leaf).clone(), mesh = new THREE.InstancedMesh(geometry, material, list.length), inside = new Float32Array(list.length), dummy = new THREE.Object3D(), to = new THREE.Vector3(), colour = new THREE.Color(), from = more.colours || [[0.045, 0.118, 0.016], [0.112, 0.205, 0.030]], random = more.random || Math.random;
        list.forEach(function (one, n) {
          dummy.position.set(one[0], one[1], one[2]); to.set(one[0] + one[3], one[1] + one[4], one[2] + one[5]); dummy.up.set(random() - 0.5, random() * 0.6 + 0.1, random() - 0.5); if (more.stand) { dummy.quaternion.setFromUnitVectors(UP, to.set(one[3], one[4], one[5]).normalize()); dummy.rotateY(random() * TAU); } else { dummy.lookAt(to); dummy.rotateX(-0.5 - random() * 0.5); } dummy.scale.setScalar(one[6]); dummy.updateMatrix();
          mesh.setMatrixAt(n, dummy.matrix); inside[n] = one[7] || 0;
          const mix = random(), pale = random() < 0.05 ? 1.5 : 1;
          mesh.setColorAt(n, colour.setRGB((from[0][0] + (from[1][0] - from[0][0]) * mix) * pale, (from[0][1] + (from[1][1] - from[0][1]) * mix) * pale, (from[0][2] + (from[1][2] - from[0][2]) * mix) * pale));
        });
        geometry.setAttribute("inside", new THREE.InstancedBufferAttribute(inside, 1));
        mesh.castShadow = more.shadow !== false; mesh.receiveShadow = true; mesh.computeBoundingSphere(); mesh.userData.thin = THIN; mesh.userData.least = LEAST; mesh.userData.reach = 0.6;
        green.group.add(mesh);
        return mesh;
      },
      hedge: function (from, to, high, deep, random) {
        const dx = to[0] - from[0], dz = to[1] - from[1], long = Math.hypot(dx, dz), ax = dx / long, az = dz / long, nx = -az, nz = ax, list = [];      // it looks to the right of the way from `from` to `to`
        const dark = new THREE.Mesh(new THREE.BoxGeometry(long, high - 0.25, deep - 0.5), new THREE.MeshLambertMaterial({ map: thicket(long, high) }));
        dark.position.set((from[0] + to[0]) / 2, (high - 0.25) / 2, (from[1] + to[1]) / 2); dark.rotation.y = Math.atan2(-az, ax); dark.castShadow = dark.receiveShadow = true; green.group.add(dark);
        const swell = function (s, y) { return Math.sin(s * 0.9 + y * 0.5) * 0.10 + Math.sin(s * 2.3 - y * 1.7) * 0.06; };      // no gardener cuts it perfectly straight
        const face = Math.round(long * high * 40), roof = Math.round(long * deep * 24);
        for (let i = 0; i < face + roof; i++) {
          const up = i >= face, s = random() * long, sunk = random(), depth = sunk * sunk * 0.42, y = up ? high + swell(s, 3) * 0.6 - depth : random() * high, w = up ? (random() - 0.5) * deep : deep / 2 + swell(s, y) - depth;
          const side = up ? 0 : 1, wild = 0.75, size = 0.25 + random() * 0.16;
          list.push([from[0] + ax * s + nx * w, Math.max(0.05, y), from[1] + az * s + nz * w, nx * side + (random() - 0.5) * wild, (up ? 1 : 0.25) + (random() - 0.5) * wild, nz * side + (random() - 0.5) * wild, size, Math.min(1, depth * 2.1 + (up ? 0 : 0.35 * Math.max(0, 1 - y / 1.4)))]);
        }
        return green.leaves(list, { random: random, shadow: false });      // its shadow is that of the box inside
      },
      tree: function (x, z, high, wide, random, look) {
        const bark = look && look.bark || new THREE.MeshStandardMaterial({ color: 0x7a6654, roughness: 0.95, bumpMap: P3.unrest(THREE), bumpScale: 6 }), own = look && look.bark, wood = [], tips = [], up = new THREE.Vector3(0, 1, 0);
        const bough = function (at, way, long, thick, level) {      // every bough bends a little, and ends in thinner ones
          const steps = 4, points = [at.clone()], turn = new THREE.Vector3((random() - 0.5) * 0.5, 0.12, (random() - 0.5) * 0.5);
          for (let n = 1; n <= steps; n++) points.push(points[n - 1].clone().addScaledVector(way.clone().addScaledVector(turn, n / steps).normalize(), long / steps));
          for (let n = 0; n < steps; n++) {
            const a = points[n], b = points[n + 1], far = a.distanceTo(b), g = new THREE.CylinderGeometry(thick * (1 - (n + 1) / steps * 0.42), thick * (1 - n / steps * 0.42), far * 1.06, level ? 7 : own ? 28 : 14, own && !level ? 5 : 1, true);
            if (own) {                                            // real bark: as long as it is wide on every bough, and the foot of the trunk runs out into roots
              const uv = g.attributes.uv, round = Math.max(1, Math.round(thick * 6.28 / 3)); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, (uv.getY(i) + n) * far / 3);
              if (!level) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const h = n * far + p.getY(i) + far / 2, a_ = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.05 * Math.sin(a_ * 7 + h) + Math.exp(-h / (thick * 1.1)) * (0.35 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(a_ * 5 + 1.3), 2)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals(); }
            }
            g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); wood.push(g.toNonIndexed());
            if (n === steps - 1) wood.push(HOME.plug(THREE, g, g.parameters.radialSegments, function (i) { return i; }, 1, 0.5).toNonIndexed());      // where it ends it is closed: seen from above it would be a pipe
          }
          const end = points[steps], went = end.clone().sub(points[steps - 1]).normalize();
          if (level >= 1) { tips.push(end); tips.push(points[steps - 1].clone().lerp(end, 0.4)); }
          if (level === 3) return;
          const many = level ? 3 : 6, spun = random() * TAU;
          for (let k = 0; k < many; k++) {
            const a = spun + k / many * TAU + (random() - 0.5) * 0.5, tilt = level ? 0.55 + random() * 0.35 : 0.7 + (look && look.spread || 0) + random() * 0.35, side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
            side.addScaledVector(went, -side.dot(went)).normalize();
            const start = level ? end : points[steps - 1 - (k % 2)].clone().lerp(end, random() * 0.8);
            bough(start, went.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt)).normalize(), (level ? long * 0.68 : wide * 0.42) * (0.8 + random() * 0.4), thick * (level ? 0.52 : 0.42), level + 1);
          }
        };
        const foot = high * 0.045 * (look && look.thick || 1);
        bough(new THREE.Vector3(x, (look && look.y || 0) - 0.1, z), new THREE.Vector3((random() - 0.5) * 0.1, 1, (random() - 0.5) * 0.1).normalize(), high * (look && look.fork || 0.42), foot, 0);
        const trunk = new THREE.Mesh(P3.geometry.mergeGeometries(wood), bark); trunk.castShadow = trunk.receiveShadow = true; green.group.add(trunk);
        const list = [], middle = new THREE.Vector3(); tips.forEach(function (tip) { middle.add(tip); }); middle.divideScalar(tips.length);
        tips.forEach(function (tip) {
          const r = wide * 0.125;
          for (let i = 0; i < (look && look.many || 88); i++) {
            const a = random() * TAU, y = random() * 2 - 1, q = Math.sqrt(1 - y * y), d = r * Math.pow(random(), 0.45), px = tip.x + Math.cos(a) * q * d, py = tip.y + y * d * 0.75, pz = tip.z + Math.sin(a) * q * d;
            if (look && py < look.clear) continue;                // nothing hangs lower than that: a robot and its camera pass below
            const out = Math.min(1, Math.hypot(px - middle.x, (py - middle.y) * 1.25, pz - middle.z) / (wide * 0.5));
            list.push([px, py, pz, Math.cos(a) * q + (random() - 0.5), y * 0.6 + 0.35, Math.sin(a) * q + (random() - 0.5), (0.27 + random() * 0.17) * (look && look.size || 1), Math.max(0, 0.8 - out * 0.8)]);
          }
        });
        const crown = green.leaves(list, Object.assign({ random: random, colours: [[0.030, 0.082, 0.010], [0.082, 0.150, 0.018]], through: 1.15 }, look || {}));
        return { trunk: foot, wood: trunk, crown: crown, tips: tips };
      },
      blossoms: function (list, colour, random) {
        const parts = [];
        for (let i = 0; i < 5; i++) { const g = leaf.clone(); g.scale(0.9, 0.62, 0.9); g.rotateX(0.9); g.rotateZ(i / 5 * TAU); parts.push(g); }
        const shape = P3.geometry.mergeGeometries(parts), c = new THREE.Color(colour);
        return green.leaves(list, { shape: shape, random: random, colours: [[c.r * 0.75, c.g * 0.75, c.b * 0.75], [c.r, c.g, c.b]], shadow: false, through: 0.5 });
      },
      lavender: function (bushes, random) {
        const stalk = new THREE.CylinderGeometry(0.008, 0.012, 1, 3, 1, true).toNonIndexed(), buds = [], stalks = [], cushion = []; stalk.translate(0, 0.5, 0);
        for (let n = 0; n < 8; n++) { const g = new THREE.OctahedronGeometry(0.056 - n * 0.004, 0), a = n * 2.4; g.scale(0.85, 1.15, 0.85); g.rotateY(n); g.translate(Math.cos(a) * 0.020, 0.84 + n * 0.050 + (n > 0 ? 0.035 : 0), Math.sin(a) * 0.020); buds.push(g); }
        bushes.forEach(function (bush) {
          for (let i = 0; i < 64; i++) { const a = random() * TAU, d = Math.sqrt(random()), r = d * 0.34 * bush[2]; stalks.push([bush[0] + Math.cos(a) * r, 0.02, bush[1] + Math.sin(a) * r, Math.cos(a) * d * 0.62, 1, Math.sin(a) * d * 0.62, bush[2] * (1.25 + random() * 0.45 - d * 0.25), 0]); }
          for (let i = 0; i < 90; i++) { const a = random() * TAU, d = Math.sqrt(random()), r = d * 0.42 * bush[2]; cushion.push([bush[0] + Math.cos(a) * r, random() * 0.35 * bush[2], bush[1] + Math.sin(a) * r, Math.cos(a) * d, 0.9, Math.sin(a) * d, bush[2] * (0.3 + random() * 0.2), random() * 0.5]); }
        });
        const blade = leaf.clone(); blade.scale(0.28, 1, 0.28);
        green.leaves(stalks, { shape: stalk, stand: true, random: P3.dice ? P3.dice(7) : lots(7), colours: [[0.09, 0.15, 0.05], [0.13, 0.20, 0.07]], shadow: false });
        green.leaves(stalks, { shape: P3.geometry.mergeGeometries(buds), stand: true, random: P3.dice ? P3.dice(7) : lots(7), colours: [[0.115, 0.075, 0.50], [0.235, 0.165, 0.74]], through: 0.7 });
        return green.leaves(cushion, { shape: blade, stand: true, random: random, shadow: false, colours: [[0.10, 0.16, 0.08], [0.18, 0.25, 0.13]] });
      },
      step: function (time, wind) { all.sway.value = (all.sway.value + Math.max(0, Math.min(0.1, time - was)) * (1.4 + 2.6 * wind)) % TAU; was = time; all.breeze.value.set(time % 10000, wind); },      // the wind changes: how far the leaves have swayed is added up
    };
    return green;
  };
})();
