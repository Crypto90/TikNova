/* What TikNova's 3D games share. A 3D game runs in one page, the window the streamer plays in (see the 3D part of
   tiknova/hosted.py); this file is the tool box its script builds the game from:

   P3.load()                      the 3D library (three.js), from the app itself, never from a CDN
   P3.extras()                    its add-ons for the fine picture: a mirror for the floor, glow around what shines
   P3.physics()                   the physics library (cannon-es): bodies that roll, slide, fall and knock each other over
   P3.models(game, names)         the models of a game (static/models/<game>, copied there by scripts/game_models.py)
   P3.copy(THREE, model, scale)   one more of a model, in a group whose middle is the model's middle, with its size
   P3.boot(THREE, canvas, quality) renderer, scene and camera that follow the size of the window
   P3.input()                     the keys that are held, as steering and throttle
   P3.label(THREE, text, colour)  a name that floats in the scene and always faces the camera
   P3.box(x, z, hx, hz, turn)     a box that stands firm, and P3.gap(world, x, z): how far a place is from what stands firm
   P3.Floor(THREE, options)       a floor with a layer of dirt that can be cleaned, thrown, pushed into heaps, and counted
   P3.Rider(options)              something that drives on the floor: speed, steering, grip, a shape that bumps into things
   P3.Reach(world, shape, …)      where the brushes of a rider can get to, so that no dirt lies where nothing can take it
   P3.Nav(floor, …)               the way to the nearest dirt around the furniture, for a pod that drives itself
   P3.Sparks(THREE, scene, most)  small lights that fly and fade
   P3.Grains(THREE, scene, most, landed)  grains of dirt in the air: they fall, drift, bounce and lie on the floor again
   P3.session(key)                the talk with the server: the seat, the report, the won round

   Everything is measured in metres; y is up, and the floor lies in x and z around the middle of the room. */
(function () {
  "use strict";
  const P3 = {};

  P3.load = function () { return import("/static/vendor/three/three.module.js"); };
  /** The add-ons, or null where they cannot be loaded (they find the library through the page's import map). */
  P3.extras = function () {
    const from = "/static/vendor/three/addons/";
    return Promise.all(["objects/Reflector.js", "postprocessing/EffectComposer.js", "postprocessing/RenderPass.js", "postprocessing/UnrealBloomPass.js", "postprocessing/OutputPass.js"].map(function (file) { return import(from + file); }))
      .then(function (parts) { return Object.assign.apply(Object, [{}].concat(parts)); })
      .catch(function (error) { console.warn("[TikNova] the fine picture's add-ons could not be loaded", error); return null; });
  };

  P3.boot = function (THREE, canvas, quality) {
    const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.1, 3000), fine = quality !== "low";
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.shadowMap.enabled = fine;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const kit = { THREE: THREE, renderer: renderer, scene: scene, camera: camera, fine: fine, tall: false, composer: null };
    /** Glow around everything that shines brighter than white (the fine picture only). */
    kit.glow = function (extras, strength, radius, threshold) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      kit.composer = new extras.EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 }));
      kit.composer.addPass(new extras.RenderPass(scene, camera));
      kit.composer.addPass(new extras.UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), strength, radius, threshold));
      kit.composer.addPass(new extras.OutputPass());
      kit.fit();
    };
    kit.draw = function () { if (kit.composer) kit.composer.render(); else renderer.render(scene, camera); };
    kit.fit = function () {
      const width = canvas.clientWidth || window.innerWidth, height = canvas.clientHeight || window.innerHeight;
      renderer.setPixelRatio(Math.min(fine ? 2 : 1, window.devicePixelRatio || 1));
      renderer.setSize(width, height, false);
      if (kit.composer) { kit.composer.setPixelRatio(renderer.getPixelRatio()); kit.composer.setSize(width, height); }
      camera.aspect = width / height;
      kit.tall = height > width;
      camera.updateProjectionMatrix();
    };
    window.addEventListener("resize", kit.fit);
    kit.fit();
    return kit;
  };

  /** The physics library, or null where it cannot be loaded: a game then leaves its loose things out. */
  P3.physics = function () { return import("/static/vendor/cannon-es/cannon-es.js").catch(function (error) { console.warn("[TikNova] the physics could not be loaded", error); return null; }); };

  /** The models a game asks for, by name; null where they cannot be loaded (the loader finds the library through the page's import map). */
  P3.models = function (game, names) {
    return import("/static/vendor/three/addons/loaders/GLTFLoader.js").then(function (module) {
      const loader = new module.GLTFLoader();
      return Promise.all(names.map(function (name) { return loader.loadAsync("/static/models/" + game + "/" + name + ".glb").then(function (file) { return [name, file.scene]; }); }));
    }).then(function (pairs) { const all = {}; pairs.forEach(function (pair) { all[pair[0]] = pair[1]; }); return all; })
      .catch(function (error) { console.warn("[TikNova] the models could not be loaded", error); return null; });
  };
  P3.copy = function (THREE, model, scale) {
    const item = model.clone(true), group = new THREE.Group();
    if (scale) item.scale.multiplyScalar(scale);                  // some kits are built smaller than a person
    item.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(item), size = box.getSize(new THREE.Vector3());
    item.position.sub(box.getCenter(new THREE.Vector3()));
    item.traverse(function (part) { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
    group.add(item);
    return { group: group, size: size };
  };

  /** The keys that are held. steer: -1 left … 1 right; throttle: -1 back … 1 forward. */
  P3.input = function () {
    const KEYS = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down" };
    const held = new Set(), input = { last: 0, pressed: {} };
    window.addEventListener("keydown", function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (KEYS[event.code]) { event.preventDefault(); held.add(KEYS[event.code]); input.last = performance.now(); }
      else if (input.pressed[event.code]) { event.preventDefault(); if (!event.repeat) { input.last = performance.now(); input.pressed[event.code](); } }
    });
    window.addEventListener("keyup", function (event) { held.delete(KEYS[event.code]); });
    window.addEventListener("blur", function () { held.clear(); });
    input.steer = function () { return (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0); };
    input.throttle = function () { return (held.has("up") ? 1 : 0) - (held.has("down") ? 1 : 0); };
    input.busy = function () { return held.size > 0; };
    /** Seconds since the streamer last touched a key. */
    input.idle = function () { return held.size ? 0 : (performance.now() - input.last) / 1000; };
    return input;
  };

  P3.label = function (THREE, text, colour) {
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d"), font = "800 44px " + getComputedStyle(document.body).fontFamily;
    g.font = font;
    canvas.width = Math.min(1024, Math.ceil(g.measureText(text).width) + 36);
    canvas.height = 64;
    g.font = font; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
    g.lineWidth = 10; g.strokeStyle = "rgba(4, 6, 26, .9)"; g.strokeText(text, canvas.width / 2, 34);
    g.fillStyle = colour || "#fde68a"; g.fillText(text, canvas.width / 2, 34);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false }));
    sprite.scale.set(canvas.width / 64 * 0.5, 0.5, 1);
    sprite.renderOrder = 20;
    return sprite;
  };

  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];      // the eight squares around a square

  /** A box that stands on the floor, turned about the upright the way a model is (group.rotation.y = turn). */
  P3.box = function (x, z, hx, hz, turn) { return { x: x, z: z, hx: hx, hz: hz, turn: turn || 0, cos: Math.cos(turn || 0), sin: Math.sin(turn || 0) }; };

  /** How far a place is from the nearest thing that stands firm in a world: the round wall of the room (radius), what is
      round (rounds: x, z, r) and what is square (boxes: P3.box). Below zero: the place is inside it. */
  P3.gap = function (world, x, z) {
    let gap = world.radius - Math.hypot(x, z);
    for (let i = 0; i < world.rounds.length; i++) { const thing = world.rounds[i], far = Math.hypot(x - thing.x, z - thing.z) - thing.r; if (far < gap) gap = far; }
    for (let i = 0; i < world.boxes.length; i++) {
      const box = world.boxes[i], dx = x - box.x, dz = z - box.z, lx = Math.abs(dx * box.cos - dz * box.sin) - box.hx, lz = Math.abs(dx * box.sin + dz * box.cos) - box.hz;
      const far = lx > 0 || lz > 0 ? Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) : Math.max(lx, lz);
      if (far < gap) gap = far;
    }
    return gap;
  };

  /** A floor with dirt on it. options: width, depth, cell (metres of one square of the count), looks, most, relief, bump.
      Two kinds of dirt lie on it, dust and slime. 1 is a plain layer; dust that is heaped (thrown on a heap, pushed
      together, or brought by something that piles it up) lies up to `most` layers high and really stands up from the
      floor: relief is how high a plain layer lies and how much every further layer adds, in metres. A heap does not
      stand steeper than dust can lie (settle). Slime gathers too, up to `thick` layers: puddles that stand a little
      proud of the floor, creep outwards (ooze) and are `sticky`: brushes need that many times the work for slime that
      they need for dust (floor.work says how much work lies at a place). Nothing is lost by itself: what is taken
      from a square is either gone for good (cleaned) or lies somewhere else afterwards. */
  P3.Floor = function (THREE, o) {
    const cols = Math.ceil(o.width / o.cell), rows = Math.ceil(o.depth / o.cell), size = cols * rows, most = o.most || 1.6, relief = o.relief || [0.012, 0.09], crest = relief[0] + relief[1] * (most - 1), thick = o.thick || 1, sticky = o.sticky || 1, pool = 0.012 + 0.014 * (thick - 1);      // pool: how high the thickest slime stands: a puddle is low and wide
    const open = new Uint8Array(size), room = new Float32Array(size), dust = new Float32Array(size), slime = new Float32Array(size), heaped = new Uint8Array(size), tall = [], pooled = new Uint8Array(size), deep = [];      // tall: the squares where dust is heaped, deep: where slime is; only they can slide or creep
    let cost = 0;                                                 // what the last take cost the brushes
    const floor = { cols: cols, rows: rows, cell: o.cell, open: open, room: room, dust: dust, slime: slime, sum: 0, squares: 0, most: most, thick: thick, crest: crest, took: [0, 0] };
    const layers = [dust, slime].map(function (grid, kind) {
      const bytes = new Uint8Array(size * 4), texture = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
      texture.magFilter = texture.minFilter = THREE.LinearFilter;
      const material = new THREE.MeshStandardMaterial(Object.assign({ alphaMap: texture, transparent: true, depthWrite: !kind, polygonOffset: true, polygonOffsetFactor: -2 - kind * 2 },
        kind ? (thick > 1 ? { displacementMap: texture, displacementScale: pool, bumpMap: texture, bumpScale: pool * 4 } : {}) : { displacementMap: texture, displacementScale: crest, bumpMap: texture, bumpScale: crest * (o.bump || 1) }, o.looks[kind]));      // dust stands up from the floor as high as it lies, and its slopes catch the light (bump: how much more than they really would)
      const edge = kind ? [0.06, 0.45] : [0.02, 0.5];             // where a layer ends it ends: a clear line, not a haze. A thin film still shows.
      material.onBeforeCompile = function (shader) {
        shader.fragmentShader = shader.fragmentShader.replace("#include <alphamap_fragment>", "#ifdef USE_ALPHAMAP\n\tdiffuseColor.a *= smoothstep( " + edge[0].toFixed(3) + ", " + edge[1].toFixed(3) + ", texture2D( alphaMap, vAlphaMapUv ).g );\n#endif");
      };
      material.customProgramCacheKey = function () { return "p3-floor-" + kind; };
      const mesh = new THREE.Mesh(kind && thick <= 1 ? new THREE.PlaneGeometry(o.width, o.depth) : new THREE.PlaneGeometry(o.width, o.depth, Math.ceil(cols / 2), Math.ceil(rows / 2)), material);      // what stands up needs corners to stand up on
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = kind ? 0.018 + relief[0] : 0.012;         // slime lies on a plain layer of dust
      mesh.renderOrder = 2 + kind;
      mesh.receiveShadow = true;
      if (!kind) {                                                // a heap throws a shadow, in the shape it really has; a plain layer is too flat to throw one
        const shade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, displacementMap: texture, displacementScale: crest, alphaMap: texture, alphaTest: 0.5 });
        shade.onBeforeCompile = function (shader) {
          shader.fragmentShader = shader.fragmentShader.replace("#include <alphamap_fragment>", "#ifdef USE_ALPHAMAP\n\tdiffuseColor.a *= step( " + ((relief[0] + relief[1] * 0.5) / crest).toFixed(4) + ", texture2D( alphaMap, vAlphaMapUv ).r );\n#endif");      // red is how high the dust lies
        };
        shade.customProgramCacheKey = function () { return "p3-floor-shade"; };
        mesh.castShadow = true;
        mesh.customDepthMaterial = shade;
      }
      return { grid: grid, bytes: bytes, texture: texture, mesh: mesh, dirty: true };
    });
    floor.meshes = layers.map(function (layer) { return layer.mesh; });
    const column = function (x) { return Math.floor((x + o.width / 2) / o.cell); }, row = function (z) { return Math.floor((o.depth / 2 - z) / o.cell); };
    floor.x = function (index) { return (index % cols + 0.5) * o.cell - o.width / 2; };
    floor.z = function (index) { return o.depth / 2 - (Math.floor(index / cols) + 0.5) * o.cell; };
    function show(index) {                                        // how a square looks follows from what lies on it: red is how high the dust lies, green how much of the floor it hides
      layers[0].bytes[index * 4] = Math.round(Math.min(1, (relief[0] * Math.min(1, dust[index]) + relief[1] * Math.max(0, dust[index] - 1)) / crest) * 255);
      if (dust[index] > 1.02 && !heaped[index]) { heaped[index] = 1; tall.push(index); }
      layers[0].bytes[index * 4 + 1] = Math.round(Math.min(1, dust[index] / 0.85) * 240); layers[1].bytes[index * 4 + 1] = Math.round(Math.min(1, slime[index] / 0.6) * 235);
      layers[1].bytes[index * 4] = Math.round(Math.min(1, (0.012 * Math.min(1, slime[index]) + 0.014 * Math.max(0, slime[index] - 1)) / pool) * 255);
      if (slime[index] > 1.02 && !pooled[index]) { pooled[index] = 1; deep.push(index); }
      layers[0].dirty = layers[1].dirty = true;
    }
    /** Send what changed to the graphics card; once a frame. */
    floor.flush = function () { layers.forEach(function (layer) { if (layer.dirty) { layer.texture.needsUpdate = true; layer.dirty = false; } }); };
    /** Which squares are floor at all: not under furniture, not outside the room, not where nothing could ever clean.
        inside(x, z) may also say how much dirt a square takes when dirt falls on it (0 to 1): less right beside what stands,
        so that the layer ends in a soft line along the furniture and not in the steps of the squares. */
    floor.shape = function (inside) {
      floor.squares = 0;
      for (let index = 0; index < size; index++) {
        const takes = inside(floor.x(index), floor.z(index));
        room[index] = takes === true ? 1 : Math.max(0, Math.min(1, +takes || 0));
        open[index] = room[index] > 0 ? 1 : 0; floor.squares += open[index];
      }
    };
    floor.fill = function (level) {                               // dust everywhere; level(x, z) says how much, 0 to 1
      floor.sum = 0;
      for (let index = 0; index < size; index++) {
        dust[index] = open[index] ? Math.max(0, Math.min(1, level(floor.x(index), floor.z(index)))) * room[index] : 0;
        slime[index] = 0;
        floor.sum += dust[index];
        show(index);
      }
    };
    function around(x, z, radius, each) {                         // every open square within a radius, with how far it is (0 to 1)
      const c0 = Math.max(0, column(x - radius)), c1 = Math.min(cols - 1, column(x + radius)), r0 = Math.max(0, row(z + radius)), r1 = Math.min(rows - 1, row(z - radius));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const index = r * cols + c;
        if (!open[index]) continue;
        const far = Math.hypot(floor.x(index) - x, floor.z(index) - z) / radius;
        if (far <= 1) each(index, far);
      }
    }
    function take(index, limit) {                                 // slime goes first: it lies on top, and it is sticky: it costs more of what the brushes can do
      const fromSlime = Math.min(slime[index], limit / sticky), fromDust = Math.min(dust[index], limit - fromSlime * sticky);
      cost = fromSlime * sticky + fromDust;
      if (fromSlime + fromDust <= 0) return 0;
      slime[index] -= fromSlime; dust[index] -= fromDust;
      floor.sum -= fromSlime + fromDust;
      floor.took[0] += fromDust; floor.took[1] += fromSlime;
      show(index);
      return fromSlime + fromDust;
    }
    /** Brushes that pass over a place: they remove no more than `budget` squares' worth, shared between the dirty squares
        in reach. Afterwards floor.took says how much of it was dust and how much slime. */
    floor.clean = function (x, z, radius, budget) {
      const found = [], weights = [];
      let weight = 0, removed = 0, spent = 0;
      floor.took[0] = floor.took[1] = 0;
      around(x, z, radius, function (index, far) { if (dust[index] + slime[index] > 0.001) { found.push(index); weights.push(1 - 0.75 * far * far); } });      // they press hardest in the middle of their reach
      for (let round = 0; round < 3 && budget - spent > 0.01; round++) {      // what one square does not need goes to the others: brushes that could take more do
        const left = budget - spent;
        weight = 0;
        for (let i = 0; i < found.length; i++) if (dust[found[i]] + slime[found[i]] > 0.0005) weight += weights[i];
        if (!weight) break;
        for (let i = 0; i < found.length; i++) if (dust[found[i]] + slime[found[i]] > 0.0005) { removed += take(found[i], left * weights[i] / weight); spent += cost; }
      }
      return removed;
    };
    /** Everything within a radius is clean at once (a wave, a pulse); with a limit, no more than so many layers are taken
        from a square (the top of a heap), and with `inner` only the ring from there to the radius is wiped. */
    floor.wipe = function (x, z, radius, limit, inner) {
      let removed = 0;
      floor.took[0] = floor.took[1] = 0;
      around(x, z, radius, function (index, far) { if (!inner || far * radius >= inner) removed += take(index, limit || most * 2); });
      return removed;
    };
    /** Dirt lands on a place: thick in the middle, thin at the rim. kind 0 = dust, 1 = slime. Without `pile` no square gets
        fuller than a plain layer; with it the dirt lies on top of what is there, up to `most`: heaps that grow. */
    floor.add = function (x, z, radius, amount, kind, pile) {
      const grid = kind ? slime : dust;
      let added = 0;
      around(x, z, radius, function (index, far) {
        const most_ = pile ? (kind ? (dust[index] > 1.02 ? 0 : thick - slime[index]) : most - dust[index] - slime[index]) : room[index] - dust[index] - slime[index];      // slime gathers on the floor or on a plain layer of dust, not on a heap
        const more = Math.min(most_, amount * (far < 0.55 ? 1 : (1 - far) / 0.45));
        if (more <= 0) return;
        grid[index] += more; floor.sum += more; added += more;
        show(index);
      });
      return added;
    };
    /** A given amount comes down at a place (a grain that lands, a splash): it lies where there is room, on a heap if need
        be, and what finds no room there lies a little further out. Returns what found a place. */
    floor.drop = function (x, z, amount, kind, radius) {
      const grid = kind ? slime : dust;
      let left = amount;
      for (let ring = 1; ring <= 3 && left > 0.0005; ring++) {
        const found = [], rooms = [];
        let room = 0;
        around(x, z, (radius || 0.3) * ring, function (index, far) { const free = (kind ? (dust[index] > 1.02 ? 0 : thick - slime[index]) : most - dust[index] - slime[index]) * (1 - 0.6 * far); if (free > 0.001) { found.push(index); rooms.push(free); room += free; } });
        if (!room) continue;
        const part = Math.min(1, left / room);
        for (let i = 0; i < found.length; i++) { grid[found[i]] += rooms[i] * part; show(found[i]); }
        floor.sum += room * part; left -= room * part;
      }
      return amount - left;
    };
    /** Something is pushed through the dust (a ball that rolls, brushes that are jammed): a share of what lies under it is
        shoved out to its rim, ahead and to the sides, and stays there as a ridge. (fx, fz): which way it moves. Returns what moved. */
    floor.plough = function (x, z, radius, fx, fz, share) {
      const from = [], to = [], much = [];
      around(x, z, radius, function (index, far) {
        if (dust[index] < 0.02) return;
        const dx = floor.x(index) - x + fx * radius * 0.7, dz = floor.z(index) - z + fz * radius * 0.7, long = Math.hypot(dx, dz) || 1;
        const c = column(x + dx / long * (radius + o.cell)), r = row(z + dz / long * (radius + o.cell));
        if (c < 0 || r < 0 || c >= cols || r >= rows || !open[r * cols + c]) return;
        from.push(index); to.push(r * cols + c); much.push(dust[index] * share * (1 - 0.5 * far));
      });
      let moved = 0;
      for (let i = 0; i < from.length; i++) {
        const amount = Math.min(much[i], dust[from[i]], most - dust[to[i]] - slime[to[i]]);
        if (amount <= 0) continue;
        dust[from[i]] -= amount; dust[to[i]] += amount; moved += amount;
        show(from[i]); show(to[i]);
      }
      return moved;
    };
    /** Dust that comes over the floor like a wave from a place: every square between two distances from it is as dusty
        as `level` afterwards. Returns what was added. */
    floor.flood = function (x, z, inner, outer, level) {
      const c0 = Math.max(0, column(x - outer)), c1 = Math.min(cols - 1, column(x + outer)), r0 = Math.max(0, row(z + outer)), r1 = Math.min(rows - 1, row(z - outer));
      let added = 0;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const index = r * cols + c;
        if (!open[index]) continue;
        const far = Math.hypot(floor.x(index) - x, floor.z(index) - z);
        if (far < inner || far >= outer) continue;
        const more = level * room[index] - dust[index] - slime[index];
        if (more > 0) { dust[index] += more; floor.sum += more; added += more; show(index); }
      }
      return added;
    };
    /** A heap does not stand steeper than dust can lie: what is too steep slides down to the squares beside it, a little every
        time this is called (once a frame). steep: how many layers one square may lie higher than the next. Only what is heaped
        moves: a plain layer stays where it lies, so a cleaned lane keeps its clear edge. Returns how much slid. */
    floor.settle = function (steep, rate) {
      let slid = 0;
      for (let n = tall.length - 1; n >= 0; n--) {
        const index = tall[n];
        if (dust[index] <= 1.02) { heaped[index] = 0; tall[n] = tall[tall.length - 1]; tall.pop(); continue; }
        const c = index % cols, r = (index - c) / cols;
        let moved = false;
        for (let k = 0; k < 8; k++) {                             // to all eight sides, so that a heap is round and not square; across a corner it is further
          const nc = c + SIDES[k][0], nr = r + SIDES[k][1], far = k < 4 ? 1 : 1.414;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || !open[nr * cols + nc]) continue;      // against a wall it leans
          const next = nr * cols + nc, slide = Math.min(dust[index] - 1, (dust[index] - dust[next] - slime[next] - steep * far) * rate / far);
          if (slide <= 0.002) continue;
          dust[index] -= slide; dust[next] += slide; slid += slide; moved = true;
          show(next);
        }
        if (moved) show(index);
      }
      return slid;
    };
    floor.heaps = function () { return tall.length; };
    /** Slime that lies thick creeps outwards until it is nearly level: a puddle spreads. Only what lies thicker than a plain
        layer moves, and not onto a heap of dust. Returns how much crept. */
    floor.ooze = function (steep, rate) {
      let crept = 0;
      for (let n = deep.length - 1; n >= 0; n--) {
        const index = deep[n];
        if (slime[index] <= 1.02) { pooled[index] = 0; deep[n] = deep[deep.length - 1]; deep.pop(); continue; }
        const c = index % cols, r = (index - c) / cols;
        let moved = false;
        for (let k = 0; k < 8; k++) {
          const nc = c + SIDES[k][0], nr = r + SIDES[k][1], far = k < 4 ? 1 : 1.414;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || !open[nr * cols + nc] || dust[nr * cols + nc] > 1.02) continue;
          const next = nr * cols + nc, creep = Math.min(slime[index] - 1, (slime[index] - slime[next] - steep * far) * rate / far);
          if (creep <= 0.002) continue;
          slime[index] -= creep; slime[next] += creep; crept += creep; moved = true;
          show(next);
        }
        if (moved) show(index);
      }
      return crept;
    };
    /** How much work lies at a place for brushes: the dust, and the slime as many times as it is sticky. */
    floor.work = function (x, z) {
      const c = column(x), r = row(z);
      return c < 0 || r < 0 || c >= cols || r >= rows ? 0 : dust[r * cols + c] + slime[r * cols + c] * sticky;
    };
    floor.at = function (x, z) {
      const c = column(x), r = row(z);
      return c < 0 || r < 0 || c >= cols || r >= rows ? 0 : dust[r * cols + c] + slime[r * cols + c];
    };
    /** The floor as text, for the server to keep, and back. Two signs for a square: the dust (a plain layer in a hundred
        steps, what is heaped on it in 155 more up to `most`) and the slime (the same way, up to `thick`). */
    floor.pack = function () {
      const signs = new Array(size);
      for (let index = 0; index < size; index++) {
        const lies = dust[index];
        const goo = slime[index];
        signs[index] = String.fromCharCode(lies <= 1 ? Math.round(lies * 100) : 100 + Math.min(155, Math.round((lies - 1) / (most - 1) * 155)), goo <= 1 || thick <= 1 ? Math.round(Math.min(1, goo) * 100) : 100 + Math.min(155, Math.round((goo - 1) / (thick - 1) * 155)));
      }
      return btoa(signs.join(""));
    };
    floor.unpack = function (text) {
      let bytes = "";
      try { bytes = atob(text || ""); } catch (error) { bytes = ""; }
      if (bytes.length !== size * 2) return false;
      floor.sum = 0;
      for (let index = 0; index < size; index++) {
        const code = bytes.charCodeAt(index * 2), goo = bytes.charCodeAt(index * 2 + 1);
        dust[index] = open[index] ? (code <= 100 ? code / 100 : 1 + (code - 100) / 155 * (most - 1)) : 0; slime[index] = open[index] ? (goo <= 100 ? goo / 100 : 1 + (goo - 100) / 155 * (thick - 1)) : 0;
        floor.sum += dust[index] + slime[index];
        show(index);
      }
      return true;
    };
    return floor;
  };

  /** Something that drives: a pod, a robot. heading 0 looks along +z; steering to the right turns towards -x.
      options: speed (metres a second at full throttle), turn (radians a second), grip, and its shape seen from above:
      a few circles (x to its left, z ahead, r) that together cover it, so that its
      nose and its corners bump into things and not only its middle. Without a shape it is one circle (radius).
      The world it drives in: radius (a round wall), rounds and boxes (what stands firm, see P3.gap), and soft (loose
      things: x, z, r, how fast each moves (vx, vz) and its share of a blow, its weight against the rider's).
      What it touches off its middle turns it, as a real thing is turned; against a wall it comes to a halt and does not shake. */
  P3.Rider = function (o) {
    const shape = o.shape || [{ x: 0, z: 0, r: o.radius }];
    const rider = { x: 0, z: 0, heading: 0, speed: 0, vx: 0, vz: 0, radius: o.radius, shape: shape, boost: 1, grip: o.grip || 7, bumped: 0, jolt: 0, touching: 0, ticks: 0 };
    rider.step = function (dt, throttle, steer, world) {
      const top = o.speed * rider.boost, wanted = throttle >= 0 ? throttle * top : throttle * top * 0.5;
      rider.speed += (wanted - rider.speed) * Math.min(1, dt * (throttle ? 2.6 : 1.8));
      rider.heading -= steer * o.turn * dt * Math.max(-1, Math.min(1, rider.speed / (o.speed * 0.3)));
      const hold = Math.min(1, dt * rider.grip);
      rider.vx += (Math.sin(rider.heading) * rider.speed - rider.vx) * hold;
      rider.vz += (Math.cos(rider.heading) * rider.speed - rider.vz) * hold;
      rider.x += rider.vx * dt; rider.z += rider.vz * dt;
      let hit = false, blocked = 0, sin = 0, cos = 1, ox = 0, oz = 0;
      rider.touching = 0;
      const push = function (nx, nz, deep, share) {               // out of what one of its circles ran into, and no further into it
        rider.x += nx * deep * share; rider.z += nz * deep * share;
        const into = rider.vx * nx + rider.vz * nz, lever = nx * oz - nz * ox, against = Math.max(0, -(sin * nx + cos * nz) * (rider.speed < 0 ? -1 : 1));      // against: 1 if it drives straight at it, 0 if it only brushes past
        let turned = lever * deep * share * 0.45;                 // what it touches off its middle turns it
        if (into < 0) {
          rider.vx -= into * nx * 1.3 * share; rider.vz -= into * nz * 1.3 * share;      // it bounces off softly
          rider.jolt = Math.max(rider.jolt, Math.min(1, -into * share / 4));
          turned -= lever * into * share * dt * 1.5;              // the harder it strikes, the more: at a flat angle it is turned to run along a wall
          if (share > 0.9 && into < -1.2) { hit = true; blocked = Math.max(blocked, against); }
        }
        rider.speed *= 1 - against * against * share * Math.min(1, dt * 7);      // what stands in its way takes its speed; what it slides along takes little
        rider.heading += Math.max(-0.06, Math.min(0.06, turned));
        rider.touching = Math.max(rider.touching, share);
      };
      const soft = world.soft || [];
      rider.ticks += 1;
      const shove = function (thing, nx, nz, deep) {              // a loose thing. The physics push it away; the rider feels its weight as a blow that takes some
        if (thing.stamp !== rider.ticks) {                        // of its speed. Only a thing that does not give way (the rider presses on, frame after frame, and
          const approach = -(rider.vx * nx + rider.vz * nz), away = -((thing.vx || 0) * nx + (thing.vz || 0) * nz), closing = away - approach, again = thing.stamp === rider.ticks - 1;      // it does not move off) becomes as solid as a wall.
          if (approach > 0.25) thing.pressed = away < approach * 0.5 ? (again ? (thing.pressed || 0) + 1 : 1) : 0;
          else if (!again) thing.pressed = 0;
          thing.stamp = rider.ticks;
          thing.stuck = Math.min(1, Math.max(0, ((thing.pressed || 0) - 1) / 3));
          const weight = Math.min(1, thing.share + thing.stuck);
          if (closing < 0) {
            rider.vx -= closing * nx * weight * (1 + 0.3 * thing.stuck); rider.vz -= closing * nz * weight * (1 + 0.3 * thing.stuck);
            rider.speed *= 1 - Math.max(0, -(sin * nx + cos * nz) * (rider.speed < 0 ? -1 : 1)) * weight * Math.min(1, -closing / Math.max(0.5, Math.abs(rider.speed)));
            rider.jolt = Math.max(rider.jolt, Math.min(1, -closing * weight / 4));
            if (thing.stuck >= 1 && closing < -1.2) hit = true;
          }
        }
        if (thing.stuck > 0) push(nx, nz, deep, thing.stuck);
        rider.touching = Math.max(rider.touching, thing.share);
      };
      for (let pass = 0; pass < 2; pass++) for (let k = 0; k < shape.length; k++) {
        const part = shape[k];
        sin = Math.sin(rider.heading); cos = Math.cos(rider.heading);
        ox = part.x * cos + part.z * sin; oz = part.z * cos - part.x * sin;
        const far = Math.hypot(rider.x + ox, rider.z + oz), out = far + part.r - world.radius;      // the round wall of the room
        if (out > 0 && far > 0) push(-(rider.x + ox) / far, -(rider.z + oz) / far, out, 1);
        for (let i = 0; i < world.rounds.length; i++) {
          const thing = world.rounds[i], dx = rider.x + ox - thing.x, dz = rider.z + oz - thing.z, gap = Math.hypot(dx, dz) || 0.001, deep = thing.r + part.r - gap;
          if (deep > 0) push(dx / gap, dz / gap, deep, 1);
        }
        for (let i = 0; i < world.boxes.length; i++) {
          const box = world.boxes[i], dx = rider.x + ox - box.x, dz = rider.z + oz - box.z, lx = dx * box.cos - dz * box.sin, lz = dx * box.sin + dz * box.cos;
          const ex = lx - Math.max(-box.hx, Math.min(box.hx, lx)), ez = lz - Math.max(-box.hz, Math.min(box.hz, lz)), gap = Math.hypot(ex, ez);
          if (gap >= part.r) continue;
          let nx = 0, nz = 0, deep = part.r - gap;
          if (gap > 0.0001) { nx = ex / gap; nz = ez / gap; }
          else {                                                  // its circle's middle is inside the box: out by the nearest side
            const sx = box.hx - Math.abs(lx), sz = box.hz - Math.abs(lz);
            if (sx < sz) { nx = lx < 0 ? -1 : 1; deep = sx + part.r; } else { nz = lz < 0 ? -1 : 1; deep = sz + part.r; }
          }
          push(nx * box.cos + nz * box.sin, nz * box.cos - nx * box.sin, deep, 1);
        }
        for (let i = 0; i < soft.length; i++) {
          const thing = soft[i], dx = rider.x + ox - thing.x, dz = rider.z + oz - thing.z, gap = Math.hypot(dx, dz) || 0.001, deep = thing.r + part.r - gap;
          if (deep > 0) shove(thing, dx / gap, dz / gap, deep);
        }
      }
      if (hit) { rider.speed *= 1 - 0.55 * blocked; rider.bumped = performance.now(); }      // a blow head-on takes more than half its speed, a glancing one little
      return hit;
    };
    return rider;
  };

  /** Where the brushes of a rider can get to. The room is cut into squares of a quarter of a metre; the rider is tried in
      every square with sixteen headings, starting where it stands (start: x, z, heading), and wherever it fits, the middle
      of its brushes (brush.z ahead of its own middle) is noted. Returns a function: can brushes that reach brush.r clean
      at (x, z)? So no dirt lies where nothing could ever take it. It errs on the careful side. */
  P3.Reach = function (world, shape, brush, width, depth, start) {
    const cell = 0.25, cols = Math.ceil(width / cell), rows = Math.ceil(depth / cell), size = cols * rows, turns = 16;
    const gap = new Float32Array(size), fits = new Int8Array(size * turns), seen = new Uint8Array(size * turns), mark = new Uint8Array(size), can = new Uint8Array(size);
    const cx = function (index) { return (index % cols + 0.5) * cell - width / 2; }, cz = function (index) { return depth / 2 - (Math.floor(index / cols) + 0.5) * cell; };
    const at = function (x, z) { const c = Math.floor((x + width / 2) / cell), r = Math.floor((depth / 2 - z) / cell); return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c; };
    for (let index = 0; index < size; index++) gap[index] = P3.gap(world, cx(index), cz(index));
    const fit = function (index, turn) {
      const key = index * turns + turn;
      if (fits[key]) return fits[key] > 0;
      const angle = turn / turns * Math.PI * 2, sin = Math.sin(angle), cos = Math.cos(angle), x = cx(index), z = cz(index);
      let ok = true;
      for (let k = 0; k < shape.length && ok; k++) { const part = shape[k], where = at(x + part.x * cos + part.z * sin, z + part.z * cos - part.x * sin); ok = where >= 0 && gap[where] >= part.r + 0.05; }
      fits[key] = ok ? 1 : -1;
      return ok;
    };
    let first = -1;
    const turn0 = ((Math.round((start.heading || 0) / (Math.PI * 2) * turns) % turns) + turns) % turns, home = at(start.x, start.z);
    for (let ring = 0; ring < 12 && first < 0 && home >= 0; ring++) for (let dr = -ring; dr <= ring && first < 0; dr++) for (let dc = -ring; dc <= ring && first < 0; dc++) {      // where it stands, or the nearest place it fits
      const c = home % cols + dc, r = Math.floor(home / cols) + dr;
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      for (let t = 0; t < turns && first < 0; t++) if (fit(r * cols + c, (turn0 + t) % turns)) first = (r * cols + c) * turns + (turn0 + t) % turns;
    }
    const queue = new Int32Array(size * turns);
    let head = 0, tail = 0;
    if (first >= 0) { queue[tail++] = first; seen[first] = 1; }
    while (head < tail) {
      const key = queue[head++], index = Math.floor(key / turns), turn = key % turns, c = index % cols, r = Math.floor(index / cols), angle = turn / turns * Math.PI * 2;
      const there = at(cx(index) + Math.sin(angle) * brush.z, cz(index) + Math.cos(angle) * brush.z);
      if (there >= 0) mark[there] = 1;
      for (let k = 0; k < 10; k++) {                              // turn a little on the spot, or move on to a square next to it
        let next;
        if (k < 2) next = index * turns + (turn + (k ? 1 : turns - 1)) % turns;
        else {
          const nc = c + [1, -1, 0, 0, 1, 1, -1, -1][k - 2], nr = r + [0, 0, 1, -1, 1, -1, 1, -1][k - 2];
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          next = (nr * cols + nc) * turns + turn;
        }
        if (seen[next] || !fit(Math.floor(next / turns), next % turns)) continue;
        seen[next] = 1; queue[tail++] = next;
      }
    }
    const far = brush.r - 0.2, steps = Math.ceil(far / cell);
    for (let index = 0; index < size; index++) {
      if (!mark[index]) continue;
      const c = index % cols, r = Math.floor(index / cols);
      can[index] = 1;
      if (c > 0 && c < cols - 1 && r > 0 && r < rows - 1 && mark[index - 1] && mark[index + 1] && mark[index - cols] && mark[index + cols]) continue;      // only the edge of what is marked has to be widened
      for (let dr = -steps; dr <= steps; dr++) for (let dc = -steps; dc <= steps; dc++) {
        if (Math.hypot(dc, dr) * cell > far || c + dc < 0 || r + dr < 0 || c + dc >= cols || r + dr >= rows) continue;
        can[(r + dr) * cols + c + dc] = 1;
      }
    }
    const reach = function (x, z) { const index = at(x, z); return index >= 0 && can[index] === 1; };
    reach.found = first >= 0;
    return reach;
  };

  /** The way around the furniture. The room is cut into squares of one metre; a square is closed if the rider
      would touch something there. path(x, z) finds the nearest square that is worth cleaning and the squares to
      drive through to get there. */
  P3.Nav = function (floor, world, clearance, width, depth) {
    const cols = Math.ceil(width), rows = Math.ceil(depth), size = cols * rows, closed = new Uint8Array(size), worth = new Float32Array(size), per = Math.round(1 / floor.cell);
    const nav = { cols: cols, rows: rows, worth: worth };
    const cx = function (index) { return index % cols + 0.5 - width / 2; }, cz = function (index) { return depth / 2 - (Math.floor(index / cols) + 0.5); };
    nav.x = cx; nav.z = cz;
    nav.index = function (x, z) { return Math.max(0, Math.min(rows - 1, Math.floor(depth / 2 - z))) * cols + Math.max(0, Math.min(cols - 1, Math.floor(x + width / 2))); };
    for (let index = 0; index < size; index++) closed[index] = P3.gap(world, cx(index), cz(index)) < clearance ? 1 : 0;
    /** How much dirt lies in every square of the way-finding; looked at a few times a second. */
    nav.survey = function () {
      worth.fill(0);
      for (let r = 0; r < floor.rows; r++) for (let c = 0; c < floor.cols; c++) {
        const dirt = floor.dust[r * floor.cols + c] + floor.slime[r * floor.cols + c];
        if (dirt > 0) worth[Math.min(rows - 1, Math.floor(r / per)) * cols + Math.min(cols - 1, Math.floor(c / per))] += dirt;
      }
    };
    nav.path = function (x, z, least) {
      const start = nav.index(x, z), from = new Int32Array(size).fill(-1), queue = [start];
      from[start] = start;
      for (let head = 0; head < queue.length; head++) {
        const here = queue[head];
        if (worth[here] >= least && here !== start) {
          const way = [];
          for (let step = here; step !== start; step = from[step]) way.push({ x: cx(step), z: cz(step) });
          return way.reverse();
        }
        const c = here % cols, r = Math.floor(here / cols);
        for (let k = 0; k < 8; k++) {                             // straight first, then across the corners if both sides are free
          const dc = [1, -1, 0, 0, 1, 1, -1, -1][k], dr = [0, 0, 1, -1, 1, -1, 1, -1][k], nc = c + dc, nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const next = nr * cols + nc;
          if (from[next] >= 0 || (closed[next] && worth[next] < least)) continue;
          if (k > 3 && (closed[r * cols + nc] || closed[nr * cols + c])) continue;
          from[next] = here;
          queue.push(next);
        }
      }
      return null;
    };
    return nav;
  };

  /** A soft round speck, for everything that is drawn as points: without it a point is a square. */
  let speck = null;
  P3.speck = function (THREE) {
    if (speck || typeof document === "undefined") return speck;
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.width = canvas.height = 32;
    const fade = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    fade.addColorStop(0, "rgba(255,255,255,1)"); fade.addColorStop(0.55, "rgba(255,255,255,.75)"); fade.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = fade; g.fillRect(0, 0, 32, 32);
    speck = new THREE.CanvasTexture(canvas);
    return speck;
  };

  /** Small lights that fly and fade: dust that is sucked up, sparks of a badge that is found. */
  P3.Sparks = function (THREE, scene, most) {
    const places = new Float32Array(most * 3), colours = new Float32Array(most * 3), live = [], geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(places, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.2, map: P3.speck(THREE), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    points.frustumCulled = false;
    points.renderOrder = 10;
    scene.add(points);
    let next = 0;
    for (let i = 0; i < most; i++) { places[i * 3 + 1] = -99; live.push(null); }
    return {
      points: points,
      /** One light: from a place, with a speed, a colour [r, g, b], a life in seconds and how hard it falls. */
      one(x, y, z, vx, vy, vz, colour, life, fall) { live[next] = { x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, colour: colour, life: life, age: 0, fall: fall || 0 }; next = (next + 1) % most; },
      burst(x, y, z, count, colour, power, life, fall) {
        for (let i = 0; i < count; i++) { const turn = Math.random() * 6.283, up = Math.random() * 0.9 + 0.1, speed = power * (0.4 + Math.random() * 0.6); this.one(x, y, z, Math.cos(turn) * speed, up * speed, Math.sin(turn) * speed, colour, life * (0.6 + Math.random() * 0.4), fall); }
      },
      step(dt) {
        for (let i = 0; i < most; i++) {
          const spark = live[i];
          if (!spark) continue;
          spark.age += dt;
          if (spark.age >= spark.life) { live[i] = null; places[i * 3 + 1] = -99; continue; }
          spark.vy -= spark.fall * dt;
          spark.x += spark.vx * dt; spark.y += spark.vy * dt; spark.z += spark.vz * dt;
          const glow = 1 - spark.age / spark.life;
          places[i * 3] = spark.x; places[i * 3 + 1] = spark.y; places[i * 3 + 2] = spark.z;
          colours[i * 3] = spark.colour[0] * glow; colours[i * 3 + 1] = spark.colour[1] * glow; colours[i * 3 + 2] = spark.colour[2] * glow;
        }
        geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
      },
    };
  };

  /** Grains of dirt in the air. Each has weight: it falls, the air slows it, wind carries it, it bounces a little and comes
      to rest; then it is handed to landed(grain) with what it carried (load, kind, who), so that what was thrown lies on
      the floor again. A grain with a `pull` (a place that may move: x, y, z) is sucked there and is gone when it arrives.
      grains.load is what is in the air right now; grains.wind (x, z) blows on every grain; grains.light dims them.
      size: how big one is drawn, in metres (0.17: a grain; much bigger and fainter: a puff of fine dust). */
  P3.Grains = function (THREE, scene, most, landed, size) {
    const places = new Float32Array(most * 3), colours = new Float32Array(most * 4), live = [], geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(places, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 4));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size: size || 0.17, map: P3.speck(THREE), vertexColors: true, transparent: true, depthWrite: false }));
    points.frustumCulled = false;
    points.renderOrder = 9;
    if (scene) scene.add(points);
    for (let i = 0; i < most; i++) { places[i * 3 + 1] = -99; live.push(null); }
    let next = 0;
    const grains = { points: points, load: 0, count: 0, wind: { x: 0, z: 0 }, light: 1 };
    const gone = function (i) { live[i] = null; places[i * 3 + 1] = -99; colours[i * 4 + 3] = 0; grains.count -= 1; };
    /** One grain: x, y, z, vx, vy, vz, colour [r, g, b], and what it may have: life (seconds, 4), fall (1 = as a stone falls),
        drag (how much the air slows it), bounces, load, kind, who, pull. False if there is no room for one more. */
    grains.one = function (spec) {
      for (let tries = 0; tries < most; tries++) {
        const i = next;
        next = (next + 1) % most;
        if (live[i]) continue;
        live[i] = Object.assign({ life: 4, fall: 1, drag: 0.6, bounces: 1, load: 0, kind: 0, who: null, pull: null, age: 0 }, spec);
        grains.load += live[i].load; grains.count += 1;
        return true;
      }
      return false;
    };
    grains.step = function (dt) {
      for (let i = 0; i < most; i++) {
        const grain = live[i];
        if (!grain) continue;
        grain.age += dt;
        let fade = 1;
        if (grain.pull) {                                         // sucked in: faster and faster towards the place that pulls
          const dx = grain.pull.x - grain.x, dy = grain.pull.y - grain.y, dz = grain.pull.z - grain.z, far = Math.hypot(dx, dy, dz);
          if (far < 0.2 || grain.age > grain.life) { grains.load -= grain.load; gone(i); continue; }
          const pace = Math.min(far, (2.5 + grain.age * 26) * dt);
          grain.x += dx / far * pace + grain.vx * dt; grain.y += dy / far * pace + grain.vy * dt; grain.z += dz / far * pace + grain.vz * dt;
          const calm = Math.exp(-dt * 7);
          grain.vx *= calm; grain.vy *= calm; grain.vz *= calm;
          fade = Math.min(1, far / 0.5);
        } else {
          const slow = Math.exp(-grain.drag * dt);
          grain.vy = (grain.vy - 9.81 * grain.fall * dt) * slow;
          grain.vx = grains.wind.x + (grain.vx - grains.wind.x) * slow; grain.vz = grains.wind.z + (grain.vz - grains.wind.z) * slow;
          grain.x += grain.vx * dt; grain.y += grain.vy * dt; grain.z += grain.vz * dt;
          if (grain.y <= 0.03) {
            if (grain.vy < -1.4 && grain.bounces > 0) { grain.y = 0.03; grain.vy *= -0.28; grain.vx *= 0.55; grain.vz *= 0.55; grain.bounces -= 1; }
            else { grains.load -= grain.load; gone(i); if (landed) landed(grain); continue; }
          } else if (grain.age > grain.life) { grains.load -= grain.load; gone(i); if (landed) landed(grain); continue; }
          if (!grain.load) fade = Math.min(1, (grain.life - grain.age) / 0.35);
        }
        places[i * 3] = grain.x; places[i * 3 + 1] = grain.y; places[i * 3 + 2] = grain.z;
        colours[i * 4] = grain.colour[0] * grains.light; colours[i * 4 + 1] = grain.colour[1] * grains.light; colours[i * 4 + 2] = grain.colour[2] * grains.light; colours[i * 4 + 3] = Math.max(0, fade) * (grain.colour[3] === undefined ? 1 : grain.colour[3]);
      }
      if (grains.load < 0.0001) grains.load = 0;
      geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
    };
    /** Everything out of the air, without landing (a new round). */
    grains.clear = function () { for (let i = 0; i < most; i++) if (live[i]) gone(i); grains.load = 0; grains.count = 0; grains.wind.x = grains.wind.z = 0; };
    return grains;
  };

  /** The talk with the server. Every page has a name of its own; the one that gets the seat plays. */
  P3.session = function (key) {
    const page = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);      // a name of its own for every time the page is loaded
    window.addEventListener("pagehide", function () {              // a window that is closed or loaded again gives its seat back at once
      if (navigator.sendBeacon) navigator.sendBeacon("/api/" + key + "/leave", new Blob([JSON.stringify({ page: page })], { type: "application/json" }));
    });
    const post = function (action, data) {
      return fetch("/api/" + key + "/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ page: page }, data || {})) })
        .then(function (response) { return response.json(); }).catch(function () { return { success: false }; });
    };
    return { page: page, post: post };
  };

  window.P3 = P3;
})();
