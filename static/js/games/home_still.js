/* The shadows of what stands still. Walls, trees and shelves throw the same shadow in every picture, and yet they are most of the work when shadows are drawn. So theirs are drawn
   once and kept; for every picture a copy of them is laid down and only what moves (the robot, a ball it has pushed, a cat) is drawn on top of it. As soon as something that stood
   still is moved, or the sun has gone on a little, they are drawn anew.

   HOME.still(THREE, kit, root, lights) → { step(now) after the lights were set and before the picture, end(), count, drawn }        lights: those that throw shadows (directional and spot)
                       A mesh whose shadow changes without the mesh moving (dirt that is dug up, something that bends in the wind) says so: userData.moves = true */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, KEPT = 5, NONE = 7;      // layers: who stands still, and one that nobody is in

  HOME.still = function (THREE, kit, root, lights) {
    const renderer = kit.renderer, nothing = { step: function () {}, end: function () {}, count: 0, drawn: 0 }, gl = renderer.getContext && renderer.properties && renderer.getContext(); if (!gl || !gl.blitFramebuffer || !renderer.shadowMap.enabled || !lights.length) return nothing;
    let other = false; root.traverse(function (l) { if (l.isLight && l.castShadow && lights.indexOf(l) < 0) other = true; }); if (other || lights.some(function (l) { return l.isPointLight; })) return nothing;
    const list = [], same = function (a, b) { for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-4) return false; return true; }, seen = function (m) { for (let p = m; p; p = p === root ? null : p.parent) if (!p.visible) return false; return true; };
    root.updateMatrixWorld(true);
    root.traverse(function (m) {
      if (!m.isMesh || !m.castShadow || !m.layers.mask || m.isSkinnedMesh || m.userData.moves || m.customDepthMaterial || !m.frustumCulled || m.geometry.isInstancedBufferGeometry || m.isInstancedMesh && m.instanceMatrix.usage === THREE.DynamicDrawUsage || m.geometry.attributes.position.usage === THREE.DynamicDrawUsage) return;
      list.push({ m: m, at: Float32Array.from(m.matrixWorld.elements), seen: seen(m), version: m.isInstancedMesh ? m.instanceMatrix.version : m.geometry.attributes.position.version }); m.layers.enable(KEPT); m.castShadow = false;
    });
    const stage = new THREE.Scene(), eye = new THREE.PerspectiveCamera(), dot = new THREE.WebGLRenderTarget(4, 4), own = lights.map(function (light) {
      const twin = light.isSpotLight ? new THREE.SpotLight(0xffffff, 1, light.distance, light.angle, light.penumbra, light.decay) : new THREE.DirectionalLight(0xffffff, 1), to = twin.shadow, from = light.shadow; twin.castShadow = true; twin.layers.set(NONE); to.mapSize.copy(from.mapSize); to.autoUpdate = false; to.camera.layers.set(KEPT); from.autoUpdate = false;
      if (!light.isSpotLight) ["left", "right", "top", "bottom", "near", "far"].forEach(function (k) { to.camera[k] = from.camera[k]; }); else { to.camera.near = from.camera.near; to.camera.far = from.camera.far; } to.camera.updateProjectionMatrix();
      twin.matrixWorldAutoUpdate = twin.target.matrixWorldAutoUpdate = false; return { light: light, twin: twin, stale: true, when: -1e9, at: new THREE.Vector3(1e9, 0, 0), to: new THREE.Vector3() };
    });
    stage.matrixWorldAutoUpdate = false; eye.layers.set(NONE); own.forEach(function (o) { stage.children.push(o.twin, o.twin.target); }); stage.children.push(root);      // the place has its parent already: it is only lent to this stage

    const clear = renderer.clear, frame = function (target) { return renderer.properties.get(target).__webglFramebuffer; };
    const lay = function () {                                     // three.js wipes a shadow picture before it draws into it: instead, the shadows of what stands still are laid down
      const target = renderer.getRenderTarget(), o = target && own.find(function (k) { return k.light.shadow.map === target; }), kept = o && o.twin.shadow.map; if (!kept || !kept.depthTexture || kept.width !== target.width || kept.height !== target.height) return clear.apply(renderer, arguments);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frame(kept)); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame(target)); gl.blitFramebuffer(0, 0, kept.width, kept.height, 0, 0, kept.width, kept.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, frame(target));
    };
    renderer.clear = lay;
    const draw = function (due) {
      const was = renderer.getRenderTarget(), mirror = renderer.shadowMap.needsUpdate; list.forEach(function (k) { k.m.castShadow = true; }); own.forEach(function (o) { o.twin.shadow.needsUpdate = false; });
      due.forEach(function (o) { const l = o.light, t = o.twin; if (l.parent) l.updateWorldMatrix(true, false); if (l.target.parent) l.target.updateWorldMatrix(true, false); else l.target.updateMatrixWorld(); t.matrixWorld.copy(l.matrixWorld); t.target.matrixWorld.copy(l.target.matrixWorld); if (l.isSpotLight) { t.angle = l.angle; t.distance = l.distance; } t.shadow.needsUpdate = true; });
      renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(dot); renderer.render(stage, eye); renderer.setRenderTarget(was); renderer.shadowMap.needsUpdate = mirror; list.forEach(function (k) { k.m.castShadow = false; }); still.drawn += 1;
    };
    const place = new THREE.Vector3(), aim = new THREE.Vector3(), still = { count: list.length, drawn: 0, list: list,
      step: function (now) {
        let changed = false;
        for (let n = list.length - 1; n >= 0; n--) {
          const k = list[n], m = k.m, v = m.isInstancedMesh ? m.instanceMatrix.version : m.geometry.attributes.position.version, sees = seen(m);
          if (!m.parent || v !== k.version || !same(m.matrixWorld.elements, k.at)) { m.layers.disable(KEPT); m.castShadow = true; list.splice(n, 1); changed = true; }      // it was pushed: from now on it is one of those that move
          else if (sees !== k.seen) { k.seen = sees; changed = true; }
        }
        const due = own.filter(function (o) {
          if (changed) o.stale = true; if (!o.light.shadow.needsUpdate) return false;
          const l = o.light; place.copy(l.position); aim.copy(l.target.position); const gone = place.distanceTo(o.at) + aim.distanceTo(o.to); if (gone > 1e-4 && (now - o.when > 420 || gone > 6)) o.stale = true;
          if (o.stale) { o.stale = false; o.when = now; o.at.copy(place); o.to.copy(aim); return true; }
          if (gone > 1e-4) { l.position.copy(o.at); l.target.position.copy(o.to); } return false;      // a light that wanders goes in steps too small to be seen
        });
        if (due.length) draw(due);
      },
      /** The place is left. */
      end: function () { renderer.clear = clear; stage.children.length = 0; own.forEach(function (o) { if (o.twin.shadow.map) o.twin.shadow.map.dispose(); o.twin.dispose(); }); dot.dispose(); } };
    return still;
  };
})();
