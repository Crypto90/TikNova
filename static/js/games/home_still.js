/* The shadows of what stands still. Walls, trees and shelves throw the same shadow in every picture, and yet they are most of the work when shadows are drawn. So theirs are drawn
   once and kept; for every picture a copy of them is laid down and only what moves (the robot, a ball it has pushed, a cat) is drawn on top of it. As soon as something that stood
   still is moved, they are drawn anew.

   A light that wanders (the sun, as the day goes on) would have them drawn anew all the time. Instead the next ones are made beside those that are shown, a few things in every
   picture, and take their place as soon as they are finished. How many pictures that may take follows from how fast the shadows go: never so many that anybody sees them step.

   Round the robot itself the shadows are drawn in every picture, whatever the place says about how often a light has its turn: a shadow that comes a picture late hops beside the
   thing that throws it. That is a small part of the shadow picture and costs next to nothing.

   HOME.still(THREE, kit, root, lights) → { step(now, who) after the lights were set and before the picture, end(), count, drawn }        lights: those that throw shadows (directional and
                       spot); who: { x, z, up } where the robot is, and how high
                       A mesh whose shadow changes without the mesh moving (dirt that is dug up, something that bends in the wind) says so: userData.moves = true */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, KEPT = 5, NONE = 7;      // layers: who stands still, and one that nobody is in
  const HIGH = 4, STEP = 0.8, SEEN = 0.2, FEW = 3, MANY = 24;      // a thing so high (four robots) may have its shadow move by STEP dots of the shadow picture at once; less than SEEN is not worth a new one; in how many parts it is made
  const REACH = 2.7, LATE = 3;                                    // how far round the robot its part of the shadows goes; after how many pictures a lamp has its turn, whatever the place says

  HOME.still = function (THREE, kit, root, lights) {
    const renderer = kit.renderer, nothing = { step: function () {}, end: function () {}, count: 0, drawn: 0 }, gl = renderer.getContext && renderer.properties && renderer.getContext(); if (!gl || !gl.blitFramebuffer || !renderer.shadowMap.enabled || !lights.length) return nothing;
    let other = false; root.traverse(function (l) { if (l.isLight && l.castShadow && lights.indexOf(l) < 0) other = true; }); if (other || lights.some(function (l) { return l.isPointLight; })) return nothing;
    const list = [], same = function (a, b) { for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-4) return false; return true; }, seen = function (m) { for (let p = m; p; p = p === root ? null : p.parent) if (!p.visible) return false; return true; };
    root.updateMatrixWorld(true);
    root.traverse(function (m) {
      if (!m.isMesh || !m.castShadow || !m.layers.mask || m.isSkinnedMesh || m.userData.moves || m.customDepthMaterial || !m.frustumCulled || m.geometry.isInstancedBufferGeometry || m.isInstancedMesh && m.instanceMatrix.usage === THREE.DynamicDrawUsage || m.geometry.attributes.position.usage === THREE.DynamicDrawUsage) return;
      const g = m.geometry; list.push({ m: m, at: Float32Array.from(m.matrixWorld.elements), seen: seen(m), version: m.isInstancedMesh ? m.instanceMatrix.version : g.attributes.position.version, ends: Math.min(g.index ? g.index.count : g.attributes.position.count, g.drawRange.start + g.drawRange.count) }); m.layers.enable(KEPT); m.castShadow = false;
    });
    // A shadow picture as three.js makes one, but its colours, which nobody looks at, take a quarter of the room
    const most = renderer.capabilities.maxTextureSize, sheet = function (size) {
      const w = Math.min(size.x, most), h = Math.min(size.y, most), t = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat }), d = t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; return t;
    };
    const twin = function (light) {                               // the same light in a stage of its own, where only what stands still throws shadows
      const t = light.isSpotLight ? new THREE.SpotLight(0xffffff, 1, light.distance, light.angle, light.penumbra, light.decay) : new THREE.DirectionalLight(0xffffff, 1), to = t.shadow, from = light.shadow; t.castShadow = true; t.layers.set(NONE); to.mapSize.copy(from.mapSize); to.autoUpdate = false; to.camera.layers.set(KEPT);
      if (!light.isSpotLight) ["left", "right", "top", "bottom", "near", "far"].forEach(function (k) { to.camera[k] = from.camera[k]; }); else { to.camera.near = from.camera.near; to.camera.far = from.camera.far; } to.camera.updateProjectionMatrix(); to.map = sheet(from.mapSize);
      t.matrixWorldAutoUpdate = t.target.matrixWorldAutoUpdate = false; return t;
    };
    const eye = new THREE.PerspectiveCamera(), dot = new THREE.WebGLRenderTarget(4, 4), stage = new THREE.Scene(), own = lights.map(function (light) {
      light.shadow.autoUpdate = false; const near = new THREE.Frustum(), asked = light.shadow.getFrustum;
      const o = { light: light, twin: twin(light), next: null, stale: true, job: null, pace: 0, age: 0, part: null, near: near, at: new THREE.Vector3(1e9, 0, 0), to: new THREE.Vector3(), want: light.position.clone(), aim: light.target.position.clone(), asked: asked };
      if (asked) light.shadow.getFrustum = function () { return o.part ? near : asked.apply(light.shadow, arguments); }; return o;      // round the robot only what stands there has to be drawn
    });
    stage.matrixWorldAutoUpdate = false; eye.layers.set(NONE);

    const clear = renderer.clear, frame = function (target) { return renderer.properties.get(target).__webglFramebuffer; }; let goes = false;      // goes: a part of it is drawn already, this is the next
    const lay = function () {                                     // three.js wipes a shadow picture before it draws into it: instead, the shadows of what stands still are laid down
      const target = renderer.getRenderTarget(); if (goes && target && target !== dot) return undefined;
      const o = target && own.find(function (k) { return k.light.shadow.map === target; }), kept = o && o.twin.shadow.map; if (!kept || o.stale || !frame(kept) || kept.width !== target.width || kept.height !== target.height) return clear.apply(renderer, arguments);
      const p = o.part || [0, 0, kept.width, kept.height]; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frame(kept)); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame(target)); gl.blitFramebuffer(p[0], p[1], p[2], p[3], p[0], p[1], p[2], p[3], gl.DEPTH_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, frame(target)); return undefined;
    };
    renderer.clear = lay;
    /** Draws the shadows of some of what stands still into the picture of a twin. ones: [mesh, from, many] each, from and many: which corners of it, if not all; first: whether the picture is still empty. */
    const draw = function (t, ones, first) {
      const was = renderer.getRenderTarget(), mirror = renderer.shadowMap.needsUpdate; stage.children = [t, t.target]; ones.forEach(function (one) { stage.children.push(one[0]); one[0].castShadow = true; if (one[2]) { const r = one[0].geometry.drawRange; one[3] = [r.start, r.count]; one[0].geometry.setDrawRange(one[1], one[2]); } });
      goes = !first; t.shadow.needsUpdate = renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(dot); renderer.render(stage, eye); renderer.setRenderTarget(was); renderer.shadowMap.needsUpdate = mirror; goes = false;
      ones.forEach(function (one) { one[0].castShadow = false; if (one[2]) one[0].geometry.setDrawRange(one[3][0], one[3][1]); }); stage.children = []; still.drawn += 1;
    };
    /** Puts a twin where the light is wanted now. */
    const pose = function (o, t) {
      const l = o.light, x = l.position.x, y = l.position.y, z = l.position.z, a = l.target.position.x, b = l.target.position.y, c = l.target.position.z; l.position.copy(o.want); l.target.position.copy(o.aim);
      if (l.parent) l.updateWorldMatrix(true, false); else l.updateMatrixWorld(); if (l.target.parent) l.target.updateWorldMatrix(true, false); else l.target.updateMatrixWorld(); t.matrixWorld.copy(l.matrixWorld); t.target.matrixWorld.copy(l.target.matrixWorld); if (l.isSpotLight) { t.angle = l.angle; t.distance = l.distance; }
      l.position.set(x, y, z); l.target.position.set(a, b, c);
    };
    const all = function () { return list.filter(function (k) { return k.seen; }).map(function (k) { return [k.m, 0, 0]; }); };
    const parts = function (many) {                               // what stands still, in so many parts of about the same work; what is more than one part by itself is cut
      const work = function (k) { return k.ends / 3 * (k.m.isInstancedMesh ? k.m.count : 1); }, here = list.filter(function (k) { return k.seen; }), whole = here.reduce(function (sum, k) { return sum + work(k); }, 0), much = Math.max(2000, whole / many), out = []; let ones = [], sum = 0;
      here.forEach(function (k) {
        const mine = work(k), cuts = Math.ceil(mine / much); if (cuts > 1) { const each = Math.ceil(k.ends / 3 / cuts) * 3; for (let from = k.m.geometry.drawRange.start; from < k.ends; from += each) out.push([[k.m, from, Math.min(each, k.ends - from)]]); return; }
        ones.push([k.m, 0, 0]); sum += mine; if (sum >= much) { out.push(ones); ones = []; sum = 0; }
      });
      if (ones.length || !out.length) out.push(ones); return out;
    };
    const u = new THREE.Vector3(), v = new THREE.Vector3(), four = new THREE.Vector4(), crop = new THREE.Matrix4(), both = new THREE.Matrix4();
    /** By how many dots of the shadow picture the shadow of a thing of HIGH goes on if the light is put where it is wanted. */
    const shift = function (o) {
      const c = o.light.shadow.camera, wide = o.twin.shadow.map.width; u.copy(o.at).sub(o.to); v.copy(o.want).sub(o.aim);
      if (o.light.isSpotLight) return (o.want.distanceTo(o.at) + o.aim.distanceTo(o.to)) * wide / Math.max(1, 2 * v.length() * Math.tan(o.light.angle));
      return u.normalize().distanceTo(v.normalize()) * HIGH / Math.max(0.12, Math.abs(v.y)) * wide / Math.max(1, c.right - c.left);
    };
    /** The part of the shadow picture in which the robot is, [left, bottom, right, top] in dots, or null; and what of the place is in it. */
    const round = function (o, who) {
      const s = o.light.shadow, w = s.map.width, h = s.map.height, up = who.up || 0; let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (let n = 0; n < 8; n++) { four.set(who.x + (n & 1 ? REACH : -REACH), up + (n & 2 ? REACH : -0.8), who.z + (n & 4 ? REACH : -REACH), 1).applyMatrix4(s.matrix); if (four.w < 0.05) return null; const x = four.x / four.w, y = four.y / four.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const a = Math.max(0, Math.floor(x0 * w)), b = Math.max(0, Math.floor(y0 * h)), c = Math.min(w, Math.ceil(x1 * w)), d = Math.min(h, Math.ceil(y1 * h)); if (c - a < 2 || d - b < 2) return null;
      const l = a / w * 2 - 1, r = c / w * 2 - 1, lo = b / h * 2 - 1, hi = d / h * 2 - 1; crop.set(2 / (r - l), 0, 0, -(r + l) / (r - l), 0, 2 / (hi - lo), 0, -(hi + lo) / (hi - lo), 0, 0, 1, 0, 0, 0, 0, 1);
      both.multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse).premultiply(crop); o.near.setFromProjectionMatrix(both); return [a, b, c, d];
    };
    const still = { count: list.length, drawn: 0, list: list, lights: own,
      step: function (now, who) {
        let changed = false;
        for (let n = list.length - 1; n >= 0; n--) {
          const k = list[n], m = k.m, version = m.isInstancedMesh ? m.instanceMatrix.version : m.geometry.attributes.position.version, sees = seen(m);
          if (!m.parent || version !== k.version || !same(m.matrixWorld.elements, k.at)) { m.layers.disable(KEPT); m.castShadow = true; list.splice(n, 1); changed = true; }      // it was pushed: from now on it is one of those that move
          else if (sees !== k.seen) { k.seen = sees; changed = true; }
        }
        // One lamp more has its turn in this picture: the one that has waited longest
        let turn = null; own.forEach(function (o) { o.age += 1; if (o.light.shadow.needsUpdate) o.age = 0; else if (o.light.shadow.map && o.light.intensity > 0.001 && o.age >= LATE && (!turn || o.age > turn.age)) turn = o; }); if (turn && who) { turn.light.shadow.needsUpdate = true; turn.age = 0; }
        own.forEach(function (o) {
          const l = o.light, whole = l.shadow.needsUpdate; if (!l.shadow.map) { if (!whole) return; l.shadow.map = sheet(l.shadow.mapSize); l.shadow.camera.updateProjectionMatrix(); }      // only a light that is asked for its shadows gets a picture for them: an empty one is refused by the graphics card, none at all means light everywhere
          if (!l.position.equals(o.at)) o.want.copy(l.position); if (!l.target.position.equals(o.to)) o.aim.copy(l.target.position);      // whoever moves the light sets where it is to be: here it goes there in steps
          if (changed) { o.stale = true; o.job = null; }
          if (!o.stale && !frame(o.twin.shadow.map)) { o.stale = true; o.job = null; }      // the graphics card has forgotten everything (its driver was started again)
          if (o.stale) { if (whole) { pose(o, o.twin); draw(o.twin, all(), true); o.stale = false; o.at.copy(o.want); o.to.copy(o.aim); o.job = null; o.pace = 0; } }
          else {
            const job = o.job; if (job && job.left.length === 0 && whole) { const t = o.twin; o.twin = o.next; o.next = t; o.at.copy(job.at); o.to.copy(job.to); o.job = null; }
            const far = shift(o); o.pace += (far / (o.job ? o.job.age + 1 : 1) - o.pace) * 0.2;
            if (!o.job && far > SEEN) { if (!o.next) o.next = twin(l); pose(o, o.next); o.job = { left: parts(Math.max(FEW, Math.min(MANY, Math.round(STEP / Math.max(0.01, o.pace))))), at: o.want.clone(), to: o.aim.clone(), first: true, age: 0 }; }
            if (o.job) { o.job.age += 1; if (o.job.left.length) { draw(o.next, o.job.left.shift(), o.job.first); o.job.first = false; } }
          }
          if (o.at.x < 1e8) { l.position.copy(o.at); l.target.position.copy(o.to); }
          const map = l.shadow.map; o.part = !whole && !o.stale && who && l.intensity > 0.001 && frame(map) ? round(o, who) : null; map.scissorTest = !!o.part; if (o.part) { map.scissor.set(o.part[0], o.part[1], o.part[2] - o.part[0], o.part[3] - o.part[1]); l.shadow.needsUpdate = true; }
        });
      },
      /** The place is left. */
      end: function () { renderer.clear = clear; stage.children.length = 0; own.forEach(function (o) { [o.twin, o.next].forEach(function (t) { if (t) { t.shadow.map.dispose(); t.dispose(); } }); if (o.asked) o.light.shadow.getFrustum = o.asked; o.part = null; if (o.light.shadow.map) o.light.shadow.map.scissorTest = false; }); dot.dispose(); } };
    return still;
  };
})();
