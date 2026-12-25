/* What every place of the house robot is put together with. A place is a function* of the site it is built on; it adds what stands there,
   says what is firm, loose and dirty, and returns itself (static/js/games/home_living.js is the first one to read). The game
   (static/js/games/home.js) knows nothing of sofas and trees: it asks the place.

   HOME.ORDER                     the places the app was made with, in the order of a tour, the same as DECKS in tiknova/home.py. One that came later is not
                                  among them: what it is called and what its gifts are there comes with the state (WORLD.learn in home.html), and its own
                                  script puts its tune, its feel and whatever is new in it into the tables: HOME.TUNES.x, HOME.FEEL.places.x, HOME.BANDS.x …
   HOME.PLACES[name]              function* (site): what is built there
   HOME.unlock(name)              gets the scripts of a place that is not part of the app (tiknova/levels.py): a promise, true if it can be built then
   HOME.library(THREE)            the loaders and the light of the sky, fetched once
   HOME.site(THREE, options)      an empty site. options: kit, C (physics), sky, extras (the mirror), sound, library, seed, much, taken
     site.root                    everything belongs in here; site.away() clears the site and frees all of it
                                  (what a mesh does not wear itself, a shape for far away or a picture only its shader reads: mesh.userData.keeps = [..])
     site.random()                chance that is the same for the same round; site.again(seed) starts it anew
     site.world, dark, low        what stands firm (P3.gap), what darkens the floor (HOME.shade), what the camera looks around (HOME.eye)
     site.mesh(geometry, material, x, y, z, shadow)
     site.maps(name, rx, ry, other)   a surface: colours, bumps, roughness; other: another picture of its colours
     site.look(name, rx, ry, more, other)      the same as a material
     site.model(name, x, z, turn, scale, y, only)     a piece of furniture; only: which parts of the model
     site.stand(thing)            something of home_things.js, with all it says about itself
     site.tall(x, z, hx, hz, y1, turn, solid)   a box that stands there, y1 high
     site.floor(options)          the floor and its dirt, once everything stands: { floor, nav, reach, start }

   What a place returns:
     mode "vacuum" | "mower", width, depth, floor, nav, start, world, bodies, litter, lawn, rug, mirror, probe, glow, eye, hours: [from, to],
     door: [x, z] (where helpers come in), high (how high something can fall from), above (how high the camera looks down from, if not from there), wet: what is spilled there (POUR in home.js) or "grass" (it makes something grow), chart: the colour of its dirt on the map
     ground(x, z)                 how high the robot drives there
     step(dt, seconds, now)       what moves by itself, and the light; now: { cut, party, wild, share, rider, up }
     shadows(count)               which lights draw their shadows in this picture
     listen(now)                  what is heard there
     swept(x, z, heading, r, took, who)   something has just cleaned there
     ring(x, z, from, to, last)   a wave runs over the floor from there (last: the one that ends the round)
     tour(seconds)                where the camera is when it goes round: [x, y, z, to x, to y, to z] */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {}, FROM = "/static/models/home/";
  HOME.ORDER = ["living", "garden", "japan", "market", "corner", "play", "pool", "snow", "ice", "egypt", "moon", "lake", "clouds", "candy", "magic", "spooky", "street", "carnival", "horror", "crypt", "xmas", "church", "field", "barn", "build", "autumn", "stadium", "football", "cinema", "drivein", "museum", "toyshop", "saloon", "restaurant", "joinery", "pirate", "island", "jungle", "castle", "dungeon", "billiard"];
  HOME.PLACES = HOME.PLACES || {};
  HOME.SHAPE = [{ x: 0, z: 0, r: 0.98 }]; HOME.BRUSH = { z: 0.12, r: 1.02 };      // the robot seen from above, and where its brushes clean

  HOME.dice = function (seed) { let at = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return function () { at = (at * 16807) % 2147483647; return at / 2147483647; }; };

  HOME.library = function (THREE) {
    const add = "/static/vendor/three/addons/";
    return Promise.all([import(add + "loaders/GLTFLoader.js"), import(add + "loaders/HDRLoader.js"), import(add + "lights/RectAreaLightUniformsLib.js")]).then(function (found) {
      found[2].RectAreaLightUniformsLib.init();
      const pictures = new THREE.TextureLoader(); return Promise.all([new found[1].HDRLoader().loadAsync(FROM + "light/garden_nook.hdr"), pictures.loadAsync(FROM + "look/leaves/map.webp"), pictures.loadAsync(FROM + "look/leaves/nor.webp")]).then(function (got) { got[0].mapping = THREE.EquirectangularReflectionMapping; got[1].colorSpace = THREE.SRGBColorSpace; got[1].anisotropy = got[2].anisotropy = 4; HOME.leafPictures = [got[1], got[2]]; return { models: new found[0].GLTFLoader(), pictures: pictures, hdr: got[0] }; });
    });
  };

  /* What a level needs besides the app's own files comes with the level. Building blocks that several levels share are loaded once; a file
     without its own place ("home_horror.kit.js") is as good as the whole one until that place itself is played. */
  const loaded = {}, open = {}; let replaced = -1;
  HOME.unlock = function (name) {
    if (!open.living) Object.keys(HOME.PLACES).forEach(function (own) { open[own] = true; });      // what the page itself has loaded
    const from = "/levels/home/" + name + "/"; if (open[name] && !(HOME.PLACES[name] && HOME.PLACES[name].from)) return Promise.resolve(true);
    return fetch(from + "scripts").then(function (answer) { return answer.json(); }).then(function (answer) {
      // A better version of a level has arrived while this window was open: it starts anew, so that old scripts never meet new surfaces. The round is kept by the server.
      if (replaced >= 0 && answer.replaced > replaced) { location.reload(); return new Promise(function () { /* the page goes */ }); }
      if (answer.replaced !== undefined) replaced = answer.replaced; if (open[name]) return true;
      (answer.sounds || []).forEach(function (file) { window.SFX.from(file.replace(/^.*\/|\.mp3$/g, ""), from + file); });
      return (answer.scripts || []).reduce(function (before, file) {
        const part = file.replace(/^.*home_|(\.kit)?\.js$/g, ""), whole = !/\.kit\.js$/.test(file);
        if (loaded[part] === "whole" || (loaded[part] && !whole)) return before;
        return before.then(function () { return new Promise(function (done, failed) { const s = document.createElement("script"); s.src = from + file; s.onload = function () { loaded[part] = whole ? "whole" : "kit"; done(); }; s.onerror = function () { failed(new Error("could not load " + file)); }; document.head.appendChild(s); }); });
      }, Promise.resolve());
    }).then(function () { if (HOME.PLACES[name]) { HOME.PLACES[name].from = from; open[name] = true; } return !!open[name]; }).catch(function (error) { console.warn("[TikNova] the level could not be loaded", name, error); return !!open[name]; });
  };

  HOME.site = function (THREE, o) {
    const from = o.from || FROM;                                  // where its surfaces and models are: a level that is not part of the app brings its own
    const P3 = window.P3, root = new THREE.Group(), world = { radius: 200, rounds: [], boxes: [], soft: [] }, dark = [], low = [], trash = [];
    let dice = HOME.dice(o.seed || 1);
    o.kit.scene.add(root);
    const site = { THREE: THREE, kit: o.kit, C: o.C, sky: o.sky, extras: o.extras, sound: o.sound, fine: o.kit.fine, much: o.much || 1, taken: o.taken, root: root, world: world, dark: dark, low: low, trash: trash,
      random: function () { return dice(); }, again: function (seed) { dice = HOME.dice(seed); },
      add: function () { root.add.apply(root, arguments); return arguments[0]; },
      mesh: function (geometry, material, x, y, z, shadow) { const m = new THREE.Mesh(geometry, material); m.position.set(x || 0, y || 0, z || 0); m.castShadow = shadow !== false; m.receiveShadow = true; root.add(m); return m; },
      tall: function (x, z, hx, hz, y1, turn, solid) { const b = Object.assign(P3.box(x, z, hx, hz, turn), { y0: 0, y1: y1 }); low.push(b); if (solid !== false) { world.boxes.push(b); dark.push(Object.assign({}, b, { much: 0.55 })); } return b; },
      stand: function (thing) { root.add(thing.group); (thing.solid || []).forEach(function (s) { (s.r ? world.rounds : world.boxes).push(s); }); (thing.low || []).forEach(function (b) { low.push(b); }); (thing.shade || []).forEach(function (s) { dark.push(s); }); return thing; },
      picture: function (file, colours) { return o.library.pictures.loadAsync(from + "look/" + file + ".webp").then(function (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = o.kit.fine ? 8 : 2; if (colours) t.colorSpace = THREE.SRGBColorSpace; trash.push(t); return t; }); },
      maps: function (name, rx, ry, other) { return Promise.all([site.picture(name + "/" + (other || "map"), true), site.picture(name + "/nor"), site.picture(name + "/arm")]).then(function (three) { three.forEach(function (t) { t.repeat.set(rx, ry); }); return three; }); },
      look: function (name, rx, ry, more, other) { return site.maps(name, rx, ry, other).then(function (t) { return new THREE.MeshStandardMaterial(Object.assign({ map: t[0], normalMap: t[1], roughnessMap: t[2], aoMap: t[2] }, more || {})); }); },
      load: function (name) { return o.library.models.loadAsync(from + "things/" + name + ".glb").then(function (file) { return file.scene; }); },
      model: function (name, x, z, turn, scale, y, only) {
        return site.load(name).then(function (item) {
          if (only) item.children.slice().forEach(function (c) { if (!only.test(c.name)) item.remove(c); else c.position.set(0, 0, 0); });
          item.scale.setScalar(HOME.SCALE * (scale || 1)); item.rotation.y = turn || 0; item.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(item), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
          item.position.set(x - (only ? 0 : mid.x), (y || 0) - box.min.y, z - (only ? 0 : mid.z));
          item.traverse(function (p) { if (!p.isMesh) return; p.castShadow = p.receiveShadow = true; if (p.material.map) p.material.map.anisotropy = o.kit.fine ? 8 : 2; if (p.material.transparent && /glass/i.test(p.material.name)) { p.material.depthWrite = false; p.material.map = null; p.material.opacity = 0.14; p.castShadow = false; } else if (p.material.transparent) { p.material.transparent = false; p.material.alphaTest = 0.5; } });      // leaves have edges, they are no glass
          root.add(item); return { item: item, size: size };
        });
      },
      floor: function (f) {
        const start = f.start, floor = P3.Floor(THREE, { width: f.width, depth: f.depth, cell: 0.125, thick: f.thick || 1, sticky: f.sticky || 1, looks: [{}, {}] }), nav = P3.Nav(floor, world, 1.15, f.width, f.depth), reach = P3.Reach(world, HOME.SHAPE, HOME.BRUSH, f.width, f.depth, start);
        floor.shape(function (x, z) { return (!f.bare || !f.bare(x, z)) && P3.gap(world, x, z) > 0.02 && reach(x, z) ? 1 : 0; });
        floor.meshes.forEach(function (mesh) { trash.push(mesh.geometry, mesh.material); }); trash.push(floor.texture, floor.meshes[1].material.alphaMap);
        return { floor: floor, nav: nav, reach: reach, start: start };
      },
      /** Where dirt lies when only a part of the place is dirty: patches, another pattern in every round. */
      patches: function () { if (site.much >= 1) return function () { return true; }; const a = site.random() * 6, b = site.random() * 6, c = site.random() * 6, least = 1.15 - 2.2 * site.much; return function (x, z) { return Math.sin(x * 0.19 + a) * Math.sin(z * 0.23 + b) * 1.2 + 0.7 * Math.sin(x * 0.11 - z * 0.13 + c) > least; }; },
      /** Dust in the light: specks that float. */
      motes: function (count, box, size, colour) {
        const at = new Float32Array(count * 3); for (let i = 0; i < count; i++) at.set([box[0] + site.random() * (box[1] - box[0]), 0.4 + site.random() * box[4], box[2] + site.random() * (box[3] - box[2])], i * 3);
        const dots = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)), new THREE.PointsMaterial({ size: size, color: colour, transparent: true, opacity: 0.5, depthWrite: false, map: P3.speck(THREE) })); root.add(dots);
        return { dots: dots, step: function (dt, seconds, drift) { for (let i = 0; i < count; i++) { at[i * 3] += dt * (drift + 0.05 * Math.sin(seconds * 0.3 + i)); at[i * 3 + 1] += dt * 0.05 * Math.sin(seconds * 0.5 + i * 1.7); if (at[i * 3] > box[1]) at[i * 3] = box[0]; } dots.geometry.attributes.position.needsUpdate = true; } };
      },
      away: function () {
        o.kit.scene.remove(root);
        const seen = new Set(), free = function (thing) { if (thing && thing.dispose && !seen.has(thing)) { seen.add(thing); thing.dispose(); } };
        root.traverse(function (part) {
          if (part.geometry) free(part.geometry);
          (part.userData.keeps || []).forEach(free); (part.userData.looks || []).forEach(function (look) { free(look[1]); });      // what it does not wear at the moment: how it looks from farther away, and the pictures only its shader knows
          (Array.isArray(part.material) ? part.material : [part.material]).forEach(function (m) { if (!m) return; Object.keys(m).forEach(function (key) { if (m[key] && m[key].isTexture) free(m[key]); }); free(m); });
          if (part.isInstancedMesh || part.isLight) free(part);
        });
        trash.forEach(free);
      } };
    return site;
  };
})();
