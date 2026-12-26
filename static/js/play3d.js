/* What TikNova's 3D games share. A 3D game runs in one page, the window the streamer plays in (see the 3D part of
   tiknova/hosted.py); this file is the tool box its script builds the game from:

   P3.load()                      the 3D library (three.js), from the app itself, never from a CDN
   P3.extras()                    its add-on for the fine picture: a mirror for the floor
   P3.physics()                   the physics library (cannon-es): bodies that roll, slide, fall and knock each other over
   P3.models(game, names)         the models of a game (static/models/<game>, copied there by scripts/game_models.py)
   P3.copy(THREE, model, scale)   one more of a model, in a group whose middle is the model's middle, with its size
   P3.shapes()                    three.js' tools for shapes, which P3.weld needs
   P3.weld(THREE, group)          everything in a group that never moves, made into as few shapes as it has materials
   P3.boot(THREE, canvas, quality) renderer, scene and camera that follow the size of the window, as sharp as the computer can draw fluently
   kit.cuts([rect, …])            more pictures than one from the same drawing: what lies around the window is drawn as well, where another picture shows it (static/js/pictures.js)
   P3.Loading(node)               the loading screen: how far it is, and the way it opens
   P3.build(work, told)           builds a game step by step, so that the loading screen moves while it does
   P3.input(pad)                  the keys that are held, as steering and throttle; pad: a controller as well (static/js/pad.js), whose buttons do what the keys do
   P3.view(canvas, pad)           the camera is the streamer's: dragging turns it, the wheel or two fingers go nearer and further; the right stick does both, too
   P3.label(THREE, text, colour)  a name that floats in the scene and always faces the camera
   P3.tag(THREE, who, colour)     a viewer in the scene: the profile picture in a ring, and the name under it
   P3.names                       all names that float in the scene, and names.apart(true): every picture hangs them up itself
   P3.names.face(paint)           for a thing with a viewer's picture or letter on it: paint(secret) paints it anew, without them if secret; → away()
   P3.Stars(THREE, count, far)    stars that are points of light and twinkle, not dots in a picture
   P3.Mirror(THREE, extras, …)    what a polished floor reflects, and P3.polish(material, …): a floor that shows it
   P3.Spring(stiff, damp)         a value that swings to where it should be, as a thing on a spring does
   P3.box(x, z, hx, hz, turn)     a box that stands firm, and P3.gap(world, x, z): how far a place is from what stands firm
   P3.outline(points, smooth)     a room of any shape: world.edge
   P3.Floor(THREE, options)       a floor with a layer of dirt that can be cleaned, thrown, pushed into heaps, and counted
   P3.Rider(options)              something that drives on the floor: speed, steering, grip, a shape that bumps into things
   P3.Reach(world, shape, …)      where the brushes of a rider can get to, so that no dirt lies where nothing can take it
   P3.Nav(floor, …)               the way to the nearest dirt around the furniture, for a pod that drives itself
   P3.Auto(floor, world, nav, …)  the driver of a pod that drives itself: long lanes, each close beside the last one
   P3.Sparks(THREE, scene, most)  small lights that fly and fade
   P3.Grains(THREE, scene, most, landed)  grains of dirt in the air: they fall, drift, bounce and lie on the floor again
   P3.session(key)                the talk with the server: the seat, the report, the won round

   Everything is measured in metres; y is up, and the floor lies in x and z around the middle of the room. */
(function () {
  "use strict";
  const P3 = { over: { value: 1 } };                              // over: how many times higher the drawing is than the window (more than 1 where it makes several pictures: kit.cuts), as a uniform for whatever works out the size of a point

  P3.load = function () { return import("/static/vendor/three/three.module.js"); };
  /** The mirror for the floor, or null where it cannot be loaded (it finds the library through the page's import map). */
  P3.extras = function () {
    const from = "/static/vendor/three/addons/";
    return import(from + "objects/Reflector.js")
      .catch(function (error) { console.warn("[TikNova] the fine picture's add-ons could not be loaded", error); return null; });
  };

  P3.boot = function (THREE, canvas, quality) {
    const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: quality === "low", powerPreference: "high-performance" });
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, 0.1, 3000), fine = quality !== "low";
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.shadowMap.enabled = fine;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const kit = { THREE: THREE, renderer: renderer, scene: scene, camera: camera, fine: fine, tall: false, picture: null, bloom: null, mirror: null, share: 1, dots: 0, over: { x: 1, y: 1 }, wider: null, after: null, lead: 0 };      // dots: a scene that costs a lot may say how many dots it draws at most, also where the window has more; after(): once a picture is drawn, while it can still be copied; lead: how far to the right (dots of a stream, see kit.cuts) a game has put what matters right now, to make room for a panel in its own window
    /** The fine picture: the scene is drawn once, smooth and with more light than a screen can show; what is brighter than `threshold` gets a
        soft glow (made from smaller and smaller copies, so it costs little), and both go to the window in one last step. The glow is there
        to make lamps look lit, not to put a haze over the picture: keep `strength` low. */
    kit.glow = function (strength, threshold) {
      const vertex = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", head = "varying vec2 vUv; uniform sampler2D map; uniform vec2 dot1;\n";
      const pass = function (fragment, more, uniforms) { return new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({ map: { value: null }, dot1: { value: new THREE.Vector2() } }, uniforms || {}), vertexShader: vertex, fragmentShader: head + fragment, depthTest: false, depthWrite: false }, more || {})); };
      const five = "vec3 c = texture2D(map, vUv).rgb * 4.0 + texture2D(map, vUv + dot1).rgb + texture2D(map, vUv - dot1).rgb + texture2D(map, vUv + vec2(dot1.x, -dot1.y)).rgb + texture2D(map, vUv + vec2(-dot1.x, dot1.y)).rgb; c /= 8.0;";
      const bright = pass("uniform float threshold; void main() { " + five + " float most = max(c.r, max(c.g, c.b)), over = max(0.0, most - threshold); gl_FragColor = vec4(min(c * over / max(most, 0.001), vec3(6.0)), 1.0); }", {}, { threshold: { value: threshold } });
      const down = pass("void main() { " + five + " gl_FragColor = vec4(c, 1.0); }");
      const up = pass("void main() { vec3 c = texture2D(map, vUv + vec2(-dot1.x * 2.0, 0.0)).rgb + texture2D(map, vUv + vec2(dot1.x * 2.0, 0.0)).rgb + texture2D(map, vUv + vec2(0.0, dot1.y * 2.0)).rgb + texture2D(map, vUv - vec2(0.0, dot1.y * 2.0)).rgb + 2.0 * (texture2D(map, vUv + dot1).rgb + texture2D(map, vUv - dot1).rgb + texture2D(map, vUv + vec2(dot1.x, -dot1.y)).rgb + texture2D(map, vUv + vec2(-dot1.x, dot1.y)).rgb); gl_FragColor = vec4(c / 12.0 * 0.82, 1.0); }", { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true });
      const last = pass(`uniform sampler2D soft; uniform float strength; uniform float time;
        void main() {
          gl_FragColor = vec4(texture2D(map, vUv).rgb + texture2D(soft, vUv).rgb * strength, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;      // a trace of grain: no steps in the dark of space
        }`, {}, { soft: { value: null }, strength: { value: strength }, time: { value: 0 } });
      const stage = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), last);
      sheet.frustumCulled = false; stage.add(sheet);
      const whole = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 }), steps = [1, 2, 3, 4, 5].map(function () { return new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, depthBuffer: false }); });
      const draw = function (material, from, to, clear) { sheet.material = material; material.uniforms.map.value = from.texture; material.uniforms.dot1.value.set(0.5 / to.width, 0.5 / to.height); renderer.setRenderTarget(to); renderer.autoClear = clear; renderer.render(stage, eye); };
      kit.bloom = { strength: last.uniforms.strength, threshold: bright.uniforms.threshold, on: true };
      kit.picture = {
        target: whole,
        size: function (width, height) { whole.setSize(width, height); steps.forEach(function (step, n) { step.setSize(Math.max(4, Math.round(width / Math.pow(2, n + 1))), Math.max(4, Math.round(height / Math.pow(2, n + 1)))); }); },
        render: function () {
          renderer.setRenderTarget(whole); renderer.autoClear = true; renderer.render(scene, camera);
          const shadows = renderer.shadowMap.autoUpdate;
          renderer.shadowMap.autoUpdate = false;
          if (kit.bloom.on) {
            draw(bright, whole, steps[0], true);
            for (let n = 1; n < steps.length; n++) draw(down, steps[n - 1], steps[n], true);
            for (let n = steps.length - 1; n > 0; n--) { up.uniforms.dot1.value.set(0, 0); sheet.material = up; up.uniforms.map.value = steps[n].texture; up.uniforms.dot1.value.set(0.5 / steps[n].width, 0.5 / steps[n].height); renderer.setRenderTarget(steps[n - 1]); renderer.autoClear = false; renderer.render(stage, eye); }
          }
          last.uniforms.soft.value = steps[0].texture; last.uniforms.time.value = performance.now() % 1000;
          sheet.material = last; last.uniforms.map.value = whole.texture; renderer.setRenderTarget(null); renderer.autoClear = true; renderer.render(stage, eye);
          renderer.shadowMap.autoUpdate = shadows;
        },
      };
      kit.fit();
    };
    let turns = 0;
    kit.draw = function () {
      // dull: hardly anything can be seen in the floor right now, so every second picture is enough. beat: a game that counts its pictures has the floor mirror in the even ones and draws its shadows in the odd ones
      if (kit.mirror && (kit.beat === undefined ? !kit.dull || ++turns % 2 : kit.beat % 2 === 0)) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); if (kit.reflecting) kit.reflecting(true); kit.mirror.render(renderer, scene, camera); if (kit.reflecting) kit.reflecting(false); }
      if (mask) mask.visible = true;                              // only while the picture itself is drawn: what else looks at the scene (the floor mirror, which sees it the other way round, the light that is caught in a room) sees everything
      if (kit.picture) kit.picture.render(); else renderer.render(scene, camera);
      if (mask) mask.visible = false;
      if (kit.after) kit.after();
    };
    /** More pictures than one, from one drawing. Every rect ({ x0, y0, x1, y1 }) says what another picture shows, counted from the middle of the
        window's own picture, x to the right and y up, in the dots of a stream: the window is 1080 of them high, a tall window 1920. What lies outside
        the window is drawn as well where a rect needs it: the camera of the game stays as it is and only looks further to the sides, and the canvas
        is larger than the window, which shows its own part. The corners that no picture shows are laid shut first, so they cost next to nothing.
        kit.wider then says what the canvas holds: { width, height: of the canvas in its own dots, left, top, wide, high: the window's part of it, dot: how
        many of them one dot of the stream is, x, y: the middle of the window's picture }, and kit.over how many times further than the window the
        drawing reaches on its farther side. `sharp`: how many real dots one of those of the stream is where the largest of them is shown. */
    let rects = [], needed = 0, mask = null;
    kit.cuts = function (list, sharp) { rects = (list || []).slice(); needed = sharp || 0; kit.fit(); };
    const shut = function (wide, high, holes) {                   // everything outside the holes ([left, top, right, bottom] in dots), as faces right before the eye
      const cut = function (n, most) { return Array.from(new Set([0, most].concat(holes.map(function (h) { return h[n]; }), holes.map(function (h) { return h[n + 2]; })).map(function (v) { return Math.max(0, Math.min(most, v)); }))).sort(function (a, b) { return a - b; }); };
      const xs = cut(0, wide), ys = cut(1, high), at = [], px = function (x) { return x / wide * 2 - 1; }, py = function (y) { return 1 - y / high * 2; };
      for (let i = 1; i < xs.length; i++) for (let k = 1; k < ys.length; k++) {
        const x = (xs[i - 1] + xs[i]) / 2, y = (ys[k - 1] + ys[k]) / 2; if (holes.some(function (h) { return x > h[0] && x < h[2] && y > h[1] && y < h[3]; })) continue;
        const a = px(xs[i - 1]), b = px(xs[i]), c = py(ys[k]), d = py(ys[k - 1]); at.push(a, c, 0, b, c, 0, b, d, 0, a, c, 0, b, d, 0, a, d, 0);
      }
      if (mask) { mask.geometry.dispose(); if (!at.length) { scene.remove(mask); mask.material.dispose(); mask = null; return; } }
      if (!at.length) return;
      if (!mask) {
        mask = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ vertexShader: "void main() { gl_Position = vec4(position.xy, -1.0, 1.0); }", fragmentShader: "void main() { gl_FragColor = vec4(0.0); }", colorWrite: false, side: THREE.DoubleSide }));
        Object.assign(mask, { frustumCulled: false, renderOrder: -1e9, visible: false, name: "outside every picture" }); mask.userData.moves = mask.userData.whole = true; scene.add(mask);
      }
      mask.geometry = new THREE.BufferGeometry(); mask.geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    };
    const spread = function (width, height) {                     // the canvas, larger than the window: on whole dots, so that the window shows exactly what it would show alone
      const wide = canvas.width, high = canvas.height, dot = high / (kit.tall ? 1920 : 1080), x = wide / 2, y = high / 2, holes = rects.map(function (r) { return [x + r.x0 * dot, y - r.y1 * dot, x + r.x1 * dot, y - r.y0 * dot]; });
      const beyond = function (n, edge, way) { return Math.max(0, Math.ceil(holes.reduce(function (most, h) { return Math.max(most, (h[n] - edge) * way); }, 0) - 0.01)); };
      const left = beyond(0, 0, -1), top = beyond(1, 0, -1), right = beyond(2, wide, 1), bottom = beyond(3, high, 1), all = { width: wide + left + right, height: high + top + bottom, left: left, top: top, wide: wide, high: high, dot: dot, x: x + left, y: y + top };
      shut(all.width, all.height, holes.concat([[0, 0, wide, high]]).map(function (h) { return [h[0] + left - 6, h[1] + top - 6, h[2] + left + 6, h[3] + top + 6]; }));      // a little more than is seen: a blurred floor reaches over the edge
      canvas.width = all.width; canvas.height = all.height;       // not through the renderer: it goes on counting with the window's height, and so every spark keeps its size
      const ratio = renderer.getPixelRatio(), one = width / wide; renderer.setViewport(0, 0, all.width / ratio, all.height / ratio);
      Object.assign(canvas.style, { inset: "auto", left: -left * one + "px", top: -top * one + "px", width: all.width * one + "px", height: all.height * one + "px" });
      camera.setViewOffset(wide, high, -left, -top, all.width, all.height);
      kit.over = { x: 1 + 2 * Math.max(left, right) / wide, y: 1 + 2 * Math.max(top, bottom) / high }; kit.wider = all;
    };
    kit.fit = function () {
      if (!rects.length && kit.wider) {                           // one picture again: first of all, because the canvas is measured next, and it has to have the size of the window for that
        kit.wider = null; kit.over = { x: 1, y: 1 }; camera.clearViewOffset(); shut(1, 1, [[0, 0, 1, 1]]); ["inset", "left", "top", "width", "height"].forEach(function (side) { canvas.style[side] = ""; });
      }
      const width = rects.length ? window.innerWidth : canvas.clientWidth || window.innerWidth, height = rects.length ? window.innerHeight : canvas.clientHeight || window.innerHeight;
      let most = Math.min(fine ? 2 : 1, window.devicePixelRatio || 1, kit.dots ? Math.sqrt(kit.dots / (width * height)) : Math.max(1, Math.sqrt((fine ? 2.6e6 : 1.4e6) / (width * height))));      // a stream is 1920 x 1080 at most: much more than that nobody sees
      if (fine && rects.length) most = Math.max(most, Math.min(1, needed) * (height > width ? 1920 : 1080) / height);      // the streamer plays in a small window, but the other pictures are as large as the stream: they are drawn as sharp as that
      renderer.setPixelRatio(Math.max(0.6, most * kit.share));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      kit.tall = height > width;
      if (rects.length) spread(width, height);
      P3.over.value = kit.wider ? kit.wider.height / kit.wider.high : 1;
      if (kit.picture) { const size = renderer.getDrawingBufferSize(new THREE.Vector2()); kit.picture.size(kit.wider ? kit.wider.width : size.x, kit.wider ? kit.wider.height : size.y); }
      camera.updateProjectionMatrix();
    };
    /** Fluent before sharp: told how long every frame took, it draws fewer dots where the computer cannot keep up, and more again
        when it can. Where fewer dots do not help (a source that only asks for thirty pictures a second), it leaves the picture as it was. */
    /** Has the graphics card make ready all it needs for the scene, away from the picture: without this the first picture, and
        every first look at something, would stand still for a moment. Resolves when it is done, or after ten seconds at the latest. */
    kit.warm = function () {
      if (kit.picture) renderer.setRenderTarget(kit.picture.target);      // what is drawn into the fine picture's buffer is made differently from what goes straight to the window
      let ready;
      try { ready = renderer.compileAsync(scene, camera); } catch (error) { ready = Promise.resolve(); console.warn("[TikNova] the scene could not be made ready ahead", error); }
      renderer.setRenderTarget(null);
      return Promise.race([ready, new Promise(function (done) { setTimeout(done, 10000); })]).then(function () { return null; });
    };
    const beats = [], pace = { before: 0, from: 1, tries: 0, wait: 1, easy: 0, calm: 0, top: 1 };      // top: sharper than this has already been too much here
    kit.pace = function (ms) {
      if (ms > 250) { beats.length = 0; return; }                 // the window was covered, or something was loaded
      beats.push(ms);
      if (beats.length < 31) return;
      const usual = beats.sort(function (a, b) { return a - b; }).slice(0, 29).reduce(function (sum, one) { return sum + one; }, 0) / 29;      // all but the two slowest: a picture that comes late now and then is what the eye sees as stutter, and the middle one of them would not show it
      beats.length = 0;
      if (pace.wait > 0) { pace.wait -= 1; return; }
      if (usual > 17.7) {
        pace.easy = pace.calm = 0;
        if (pace.tries && usual > pace.before * 0.98) {           // it was not the dots
          if (pace.tries >= 2) { kit.share = pace.from; pace.tries = 0; pace.wait = 120; kit.fit(); return; }
        } else pace.tries = 0;
        if (kit.share <= 0.45) { pace.wait = 20; return; }
        if (!pace.tries) { pace.before = usual; pace.from = kit.share; }
        pace.tries += 1;
        pace.top = Math.max(0.5, kit.share * 0.97);
        kit.share = Math.max(0.45, kit.share * Math.max(0.78, Math.sqrt(16.4 / usual)));
        kit.fit();
      } else {
        pace.tries = 0; pace.calm += 1; if (pace.calm % 24 === 0) pace.top = Math.min(1, pace.top * 1.08);      // what was too much a while ago (a crowd of helpers, a first look round) need not be too much for ever
        if (usual < 17.1 && kit.share < pace.top) { pace.easy += 1; if (pace.easy >= 6) { pace.easy = 0; kit.share = Math.min(pace.top, kit.share * 1.06); pace.wait = 1; kit.fit(); } }      // it has been easy for a while: a little sharper
      }
    };
    /** Something new is on the screen: it may cost less than what was there before, so it may try to be sharper again. */
    kit.afresh = function (elsewhere) { beats.length = 0; Object.assign(pace, { tries: 0, wait: elsewhere ? 3 : 1, easy: 0, calm: 0, top: elsewhere ? 1 : Math.min(1, pace.top * 1.12) }); if (elsewhere && kit.share < 0.8) { kit.share = 0.8; kit.fit(); } };      // elsewhere: another place altogether, so nothing learnt before counts
    window.addEventListener("resize", kit.fit);
    kit.fit();
    if (P3.booted) P3.booted(kit);                                // whoever shows more pictures of the same drawing (static/js/pictures.js)
    return kit;
  };

  /** Waits until the window has shown a picture; a window nobody sees shows none, so not longer than a tenth of a second. */
  const shown = function () { return new Promise(function (done) { let gone = false; const go = function () { if (!gone) { gone = true; done(); } }; requestAnimationFrame(function () { setTimeout(go, 0); }); setTimeout(go, 100); }); };
  /** A big scene takes a few seconds to build, and nothing on the page moves while it is being built in one go. So a game builds itself
      in a generator (function* start) and pauses between two steps with `yield [share, word]`: how far it is (0 to 1) and what comes
      next, which is told to told(share, word). `yield` with a promise waits for it and gives what it brought. Resolves with what the generator returns. */
  P3.build = function (work, told) {
    const on = function (got) {
      const step = work.next(got);
      if (step.done) return step.value;
      if (step.value && step.value.then) return step.value.then(on);
      told(step.value[0], step.value[1]);
      return shown().then(on);
    };
    return shown().then(on);
  };
  /** The loading screen. node: an element that covers the window and draws itself from `--share` (0 to 1); it is closed by default and gets
      the class "open" for the way it goes away, and "gone" after that. to(share, word) says how far it is: it never runs back. open()
      waits until it has been seen (it would only flash by on a fast computer), opens it, and resolves as soon as the game may start. */
  P3.Loading = function (node, words) {
    const word = node.querySelector("[data-word]"), number = node.querySelector("[data-share]");
    let far = 0, born = performance.now();
    return {
      to: function (share, key) {
        far = Math.max(far, Math.min(1, share));
        node.style.setProperty("--share", far.toFixed(3));
        if (number) number.textContent = Math.round(far * 100) + " %";
        if (word && key && words[key]) word.textContent = words[key];
      },
      open: function () {
        this.to(1);
        return new Promise(function (done) {
          setTimeout(function () { node.classList.add("open"); setTimeout(function () { if (node.classList.contains("open")) node.classList.add("gone"); }, 1500); done(); }, Math.max(650, 1600 - (performance.now() - born)));
        });
      },
      /** The way it opened, backwards: the place behind it can be built anew. */
      close: function () {
        far = 0; node.style.setProperty("--share", 0); if (number) number.textContent = "0 %"; if (word) word.textContent = "";
        node.classList.remove("gone", "open"); node.classList.add("closing");
        return new Promise(function (done) { setTimeout(function () { node.classList.remove("closing"); born = performance.now(); done(); }, 950); });
      },
      /** Out of the way at once: this page does not play, or it cannot. */
      away: function () { node.classList.add("gone"); },
      back: function () { node.classList.remove("gone", "open"); },
    };
  };

  /** The physics library, or null where it cannot be loaded: a game then leaves its loose things out. */
  P3.physics = function () { return import("/static/vendor/cannon-es/cannon-es.js").catch(function (error) { console.warn("[TikNova] the physics could not be loaded", error); return null; }); };

  /** The models a game asks for, by name; null where they cannot be loaded (the loader finds the library through the page's import map). */
  P3.models = function (game, names) {
    const from = "/static/vendor/three/addons/", looks = {};
    return Promise.all([import(from + "loaders/GLTFLoader.js"), P3.shapes()]).then(function (modules) {
      const loader = new modules[0].GLTFLoader();
      return Promise.all(names.map(function (name) { return loader.loadAsync("/static/models/" + game + "/" + name + ".glb").then(function (file) { return [name, file.scene]; }); }));
    }).then(function (pairs) {
      const all = {};
      pairs.forEach(function (pair) {                             // the models of a kit share their few materials, so what stands together can be drawn together
        pair[1].traverse(function (part) {
          if (!part.isMesh || Array.isArray(part.material)) return;
          const look = part.material, key = [pair[0].split("/")[0], look.name, look.color && look.color.getHexString(), look.map ? "map" : "", look.metalness, look.roughness, look.transparent].join("|");
          part.material = looks[key] || (looks[key] = look);
        });
        all[pair[0]] = pair[1];
      });
      return all;
    }).catch(function (error) { console.warn("[TikNova] the models could not be loaded", error); return null; });
  };
  P3.geometry = null;                                             // three.js' tools for shapes, once they are loaded
  P3.shapes = function () { return import("/static/vendor/three/addons/utils/BufferGeometryUtils.js").then(function (module) { P3.geometry = module; return module; }).catch(function (error) { console.warn("[TikNova] the tools for shapes could not be loaded: everything is drawn one by one", error); return null; }); };
  /** Everything in a group that never moves on its own becomes one shape for each material: a hundred things are drawn with a
      few strokes. The group keeps its place; what is in it cannot be moved one by one any more. */
  P3.weld = function (THREE, group) {
    if (!P3.geometry) return group;
    const sets = new Map(), back = new THREE.Matrix4();
    group.updateMatrixWorld(true);
    back.copy(group.matrixWorld).invert();
    group.traverse(function (part) {
      if (!part.isMesh || Array.isArray(part.material)) return;
      const key = [part.material.uuid, part.castShadow, part.receiveShadow, part.renderOrder].join("|");
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(part);
    });
    sets.forEach(function (parts) {
      if (parts.length < 2) return;
      const shapes = parts.map(function (part) {
        const shape = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
        Object.keys(shape.attributes).forEach(function (name) { if (name !== "position" && name !== "normal" && name !== "uv") shape.deleteAttribute(name); });
        if (!shape.attributes.uv) shape.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(shape.attributes.position.count * 2), 2));
        ["position", "normal", "uv"].forEach(function (name) {    // a kit may store its numbers in a short form: written out, they all fit together
          const from = shape.attributes[name], wide = new Float32Array(from.count * from.itemSize);
          for (let i = 0; i < from.count; i++) for (let k = 0; k < from.itemSize; k++) wide[i * from.itemSize + k] = from.getComponent(i, k);
          shape.setAttribute(name, new THREE.BufferAttribute(wide, from.itemSize));
        });
        shape.morphAttributes = {};
        return shape.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, part.matrixWorld));
      });
      const whole = P3.geometry.mergeGeometries(shapes);
      if (!whole) return;
      const mesh = new THREE.Mesh(whole, parts[0].material);
      Object.assign(mesh, { castShadow: parts[0].castShadow, receiveShadow: parts[0].receiveShadow, renderOrder: parts[0].renderOrder });
      parts.forEach(function (part) { while (part.children.length) group.attach(part.children[0]); part.removeFromParent(); });
      group.add(mesh);
    });
    return group;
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
  P3.input = function (pad) {
    const KEYS = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down" };
    const held = new Set(), input = { last: 0, pressed: {} };
    window.addEventListener("keydown", function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.code === "Space" || event.code === "Enter") && event.target && /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;      // they belong to the button the focus is on
      if (KEYS[event.code]) { event.preventDefault(); held.add(KEYS[event.code]); input.last = performance.now(); }
      else if (input.pressed[event.code]) { event.preventDefault(); if (!event.repeat) { input.last = performance.now(); input.pressed[event.code](); } }
    });
    window.addEventListener("keyup", function (event) { held.delete(KEYS[event.code]); });
    window.addEventListener("blur", function () { held.clear(); });
    if (pad) pad.press = function (button) { const run = input.pressed[P3.BUTTONS[button]]; if (run) run(); };
    const with_ = function (keys, stick) { return Math.max(-1, Math.min(1, keys + stick)); };
    input.steer = function () { return with_((held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0), pad ? pad.steer() : 0); };
    input.throttle = function () { return with_((held.has("up") ? 1 : 0) - (held.has("down") ? 1 : 0), pad ? pad.throttle() : 0); };
    input.busy = function () { return held.size > 0 || (!!pad && pad.busy()); };
    /** Seconds since the streamer last touched a key, or the controller. */
    input.idle = function () { return input.busy() ? 0 : (performance.now() - Math.max(input.last, pad ? pad.last : 0)) / 1000; };
    return input;
  };

  /** The camera is the streamer's: dragging turns it (yaw, pitch), the wheel (or two fingers) goes nearer and further (zoom), a double click puts it
      back. at: when they last turned it; free(): are they turning it right now? back(): as at the start. Bringing it back behind what drives is the game's part. */
  P3.BUTTONS = { south: "Space", west: "KeyC", north: "KeyQ", back: "KeyM", east: "KeyH" };      // the key each button of a controller stands for
  P3.view = function (canvas, pad) {
    const held = new Map(), view = { yaw: 0, pitch: 0, zoom: 1, at: 0, held: held }, reach = function (by) { view.zoom = Math.max(0.42, Math.min(1.9, view.zoom * by)); };
    let pinch = 0, stick = -1e9;
    view.free = function () { return performance.now() - stick < 100 || Array.from(held.values()).some(function (one) { return one[2]; }); };
    view.back = function () { Object.assign(view, { yaw: 0, pitch: 0, zoom: 1, at: 0 }); };
    const turn = function (x, y) { const yaw = view.yaw - x; view.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); view.pitch = Math.max(-1.2, Math.min(1.2, view.pitch + y)); };
    const drop = function (event) { held.delete(event.pointerId); pinch = 0; if (!held.size) canvas.style.cursor = "grab"; };
    canvas.style.touchAction = "none"; canvas.style.cursor = "grab";
    canvas.addEventListener("pointerdown", function (event) { held.set(event.pointerId, [event.clientX, event.clientY, false]); pinch = 0; if (canvas.setPointerCapture) try { canvas.setPointerCapture(event.pointerId); } catch (error) { /* the pointer is gone again already */ } canvas.style.cursor = "grabbing"; });
    canvas.addEventListener("pointermove", function (event) {
      const from = held.get(event.pointerId);
      if (!from) return;
      if (event.pointerType === "mouse" && !event.buttons) { drop(event); return; }      // the button was let go somewhere else
      const dx = event.clientX - from[0], dy = event.clientY - from[1], span = Math.min(window.innerWidth, window.innerHeight);
      if (!from[2] && Math.hypot(dx, dy) < 6) return;            // a click is not a drag
      held.set(event.pointerId, [event.clientX, event.clientY, true]);
      view.at = performance.now();
      if (held.size > 1) {
        const two = Array.from(held.values()), wide = Math.hypot(two[0][0] - two[1][0], two[0][1] - two[1][1]);
        if (pinch) reach(pinch / Math.max(20, wide));
        pinch = wide;
        return;
      }
      turn(dx / span * 3.4, dy / span * 2.2);
    });
    if (pad) {
      pad.looks(function (x, y, near, dt) { if (!x && !y && !near) return; view.at = stick = performance.now(); turn(x * dt * 2.7, y * dt * 1.5); if (near) reach(Math.exp(-near * dt * 1.1)); });
      pad.pressed.stick_right = view.back;
    }
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (name) { canvas.addEventListener(name, drop); });
    window.addEventListener("blur", function () { held.clear(); pinch = 0; });
    canvas.addEventListener("wheel", function (event) { event.preventDefault(); reach(Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.0022)); }, { passive: false });
    canvas.addEventListener("dblclick", view.back);
    canvas.addEventListener("contextmenu", function (event) { event.preventDefault(); });
    return view;
  };

  /** The names that float in the scene. While there is one picture they are a part of it. Where one drawing makes several pictures (kit.cuts), they are
      taken out of it: a name would be cut in two at the edge of one of them, and not every picture shows them. Then every picture hangs them up itself. */
  const hung = new Set(); let apart = false;
  P3.names = { all: hung, apart: function (on) { apart = !!on; hung.forEach(function (sprite) { sprite.layers.mask = apart ? 0 : 1; }); },
    /** A viewer's picture that is painted on a thing of the scene cannot be taken out of one picture alone: while any of them shows nothing from the viewers' platform, it
        is painted nowhere. paint(secret) is called whenever that changes. → what to call when the thing is gone */
    secret: false, faces: new Set(), face: function (paint) { P3.names.faces.add(paint); return function () { P3.names.faces.delete(paint); }; },
    hide: function (on) { if (P3.names.secret === !!on) return; P3.names.secret = !!on; P3.names.faces.forEach(function (paint) { paint(P3.names.secret); }); } };
  const hang = function (sprite, canvas) {
    const look = sprite.material; sprite.userData.canvas = canvas; sprite.layers.mask = apart ? 0 : 1; hung.add(sprite);
    sprite.addEventListener("added", function () { hung.add(sprite); });      // one that was away for a while and comes back
    look.addEventListener("dispose", function () { hung.delete(sprite); });
    return sprite;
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
    return hang(sprite, canvas);
  };

  /** A viewer in the scene: the profile picture in a ring of a colour, the name under it. The picture is drawn when it has
      arrived; until then, and where it cannot be had, the first letter of the name stands there. sprite.away() frees it. */
  P3.tag = function (THREE, who, colour, size) {
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d"), family = getComputedStyle(document.body).fontFamily, name = String(who.nickname || who.username || "");
    canvas.width = 384; canvas.height = 256;
    const texture = new THREE.CanvasTexture(canvas), sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false }));
    texture.colorSpace = THREE.SRGBColorSpace;
    let gone = false;
    const draw = function (picture) {
      g.clearRect(0, 0, 384, 256);
      g.fillStyle = "rgba(4, 6, 26, .85)"; g.beginPath(); g.arc(192, 86, 84, 0, 6.284); g.fill();
      g.save(); g.beginPath(); g.arc(192, 86, 72, 0, 6.284); g.clip();
      if (picture) g.drawImage(picture, 120, 14, 144, 144);
      else {
        g.fillStyle = colour; g.globalAlpha = 0.55; g.fillRect(120, 14, 144, 144); g.globalAlpha = 1;
        g.fillStyle = "#fff"; g.font = "900 88px " + family; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText((Array.from(name)[0] || "?").toUpperCase(), 192, 92);
      }
      g.restore();
      g.strokeStyle = colour; g.lineWidth = 9; g.beginPath(); g.arc(192, 86, 76, 0, 6.284); g.stroke();
      let points = 46;
      do { g.font = "800 " + points + "px " + family; points -= 3; } while (g.measureText(name).width > 356 && points > 22);
      g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.lineWidth = 10; g.strokeStyle = "rgba(4, 6, 26, .92)";
      g.strokeText(name, 192, 214, 372); g.fillStyle = "#fff"; g.fillText(name, 192, 214, 372);
      texture.needsUpdate = true;
    };
    draw(null);
    if (who.avatar_url) {
      const picture = new Image();
      picture.crossOrigin = "anonymous";                          // a picture from elsewhere may only be used if its server allows it
      picture.addEventListener("load", function () { if (!gone) draw(picture); });
      picture.src = who.avatar_url;
    }
    sprite.scale.set(1.5 * (size || 1), size || 1, 1);
    sprite.renderOrder = 20;
    sprite.away = function () { gone = true; texture.dispose(); sprite.material.dispose(); };
    return hang(sprite, canvas);
  };

  /** Stars all around, as points of light: sharp at any size of the window, a few of them bright, all of them twinkling a little. */
  P3.Stars = function (THREE, count, far) {
    const places = new Float32Array(count * 3), looks = new Float32Array(count * 4), tints = [[1, 1, 1], [1, 0.86, 0.66], [0.7, 0.84, 1], [1, 0.76, 0.84]];
    for (let i = 0; i < count; i++) {
      const y = Math.random() * 2 - 1, turn = Math.random() * 6.283, flat = Math.sqrt(1 - y * y), tint = tints[Math.floor(Math.random() * Math.random() * 4)], bright = 0.25 + 0.75 * Math.pow(Math.random(), 7);
      places.set([Math.cos(turn) * flat * far, y * far, Math.sin(turn) * flat * far], i * 3);
      looks.set([tint[0] * bright, tint[1] * bright, tint[2] * bright, Math.random() * 6.283], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(places, 3));
    geometry.setAttribute("look", new THREE.BufferAttribute(looks, 4));
    const stars = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, ratio: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: "attribute vec4 look; uniform float time; uniform float ratio; varying vec3 vLook;\nvoid main() { float full = max(look.r, max(look.g, look.b)); vLook = look.rgb * (0.78 + 0.22 * sin(time * (0.7 + fract(look.a) * 2.0) + look.a * 7.0)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = (1.3 + 3.4 * full * full) * ratio; }",
      fragmentShader: "varying vec3 vLook;\nvoid main() { float far = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vLook * 1.7 * pow(max(0.0, 1.0 - far), 1.6), 1.0); }",
    }));
    stars.frustumCulled = false;
    /** once a frame: the time in seconds, and how many dots of the screen one point is */
    stars.step = function (seconds, ratio) { stars.material.uniforms.time.value = seconds; stars.material.uniforms.ratio.value = ratio; };
    return stars;
  };

  /** What a polished floor reflects: the scene seen from under it, drawn into a picture of its own just before the scene is.
      The floor's own material shows it (P3.polish), so the floor is drawn once, not as a mirror with a pane of glass on it. */
  P3.Mirror = function (THREE, extras, floor, size) {
    const plane = new extras.Reflector(floor.geometry, { clipBias: 0.003, textureWidth: size || 1024, textureHeight: size || 1024, multisample: 2 }), target = plane.getRenderTarget();
    target.texture.generateMipmaps = true; target.texture.minFilter = THREE.LinearMipmapLinearFilter;      // smaller copies of itself: what is far from the floor is reflected softly
    const view = new THREE.Frustum(), box = new THREE.Box3(), m4 = new THREE.Matrix4();
    return {
      /** Whether any of the floor is in the picture at all. */
      seen: function (camera) { if (!floor.geometry.boundingBox) floor.geometry.computeBoundingBox(); return view.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsBox(box.copy(floor.geometry.boundingBox).applyMatrix4(floor.matrixWorld)); },
      dispose: function () { plane.dispose(); },
      texture: target.texture, matrix: plane.material.uniforms.textureMatrix.value, hidden: [],
      /** hidden: what is not worth drawing twice */
      render: function (renderer, scene, camera) {
        if (!this.seen(camera)) return;
        const hidden = this.hidden.filter(function (thing) { return thing.visible; });
        hidden.forEach(function (thing) { thing.visible = false; });
        floor.visible = false;
        plane.matrixWorld.copy(floor.matrixWorld);
        plane.onBeforeRender(renderer, scene, camera);
        floor.visible = true;
        hidden.forEach(function (thing) { thing.visible = true; });
      },
    };
  };
  /** Makes a floor's material polished: it shows the mirror's picture, more of it the flatter one looks, and where P3.Floor has
      just been cleaned a sheen runs over it and dries. options: mirror, floor (P3.Floor), strength, uniforms and glow: more
      GLSL that may add to `totalEmissiveRadiance`, with `spot` (the place, x and z in metres) and `fresh` (1: just cleaned). */
  P3.polish = function (THREE, material, o) {
    const uniforms = Object.assign({ dustMap: { value: o.floor.texture }, dustSpan: { value: new THREE.Vector2(o.floor.cols * o.floor.cell, o.floor.rows * o.floor.cell) }, dustBeat: o.floor.beat, shine: { value: o.strength || 1 } },
      o.mirror ? { mirrorMap: { value: o.mirror.texture }, mirrorMatrix: { value: o.mirror.matrix } } : {}, o.uniforms || {});
    material.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vSpot;" + (o.mirror ? "\nuniform mat4 mirrorMatrix; varying vec4 vMirror;" : ""))
        .replace("#include <project_vertex>", "#include <project_vertex>\n\tvSpot = (modelMatrix * vec4(transformed, 1.0)).xz;" + (o.mirror ? "\n\tvMirror = mirrorMatrix * vec4(transformed, 1.0);" : ""));
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        varying vec2 vSpot; uniform sampler2D dustMap; uniform vec2 dustSpan; uniform float dustBeat; uniform float shine;
        ${o.mirror ? "uniform sampler2D mirrorMap; varying vec4 vMirror;" : ""}
        ${o.head || ""}
        float freshAt(ivec2 at) {                                  // when a square was cleaned stands in blue, in sixteenths of a second that count round; 255: long ago
          float when = floor(texelFetch(dustMap, clamp(at, ivec2(0), textureSize(dustMap, 0) - 1), 0).b * 255.0 + 0.5);
          return when > 254.5 ? 0.0 : exp(-mod(dustBeat - when + 255.0, 255.0) / 16.0 * 1.35);
        }`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        vec2 spot = vSpot, cellAt = (vec2(spot.x, -spot.y) / dustSpan + 0.5) * vec2(textureSize(dustMap, 0)) - 0.5;
        ivec2 cell0 = ivec2(floor(cellAt)); vec2 cellPart = fract(cellAt);
        float fresh = mix(mix(freshAt(cell0), freshAt(cell0 + ivec2(1, 0)), cellPart.x), mix(freshAt(cell0 + ivec2(0, 1)), freshAt(cell0 + ivec2(1, 1)), cellPart.x), cellPart.y);
        ${o.glow || ""}`)
        .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>" + (o.mirror ? "\n\treflectedLight.directSpecular = min(reflectedLight.directSpecular * 0.22, vec3(0.30));" : ""))      // what shines is already in the mirror: a lamp must not lie on the floor a second time, as a white spot
        .replace("#include <opaque_fragment>", o.mirror ? `
        {
          float flatly = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          float much = (0.17 + 0.56 * pow(flatly, 2.4)) * shine;      // as glass does it: little when one looks down on it, more the flatter one looks
          vec2 seenAt = vMirror.xy / vMirror.w;
          vec3 seen = texture2D(mirrorMap, seenAt, 0.3).rgb;
          outgoingLight = outgoingLight * (1.0 - 0.55 * much) + min(seen, vec3(2.4)) * much * (1.0 + 0.5 * fresh);      // a lamp is not as bright in the glass as it is itself
        }
        #include <opaque_fragment>` : "#include <opaque_fragment>");
    };
    material.customProgramCacheKey = function () { return "p3-polish-" + (o.name || "") + (o.mirror ? "-mirror" : ""); };
    return uniforms;
  };

  /** A value on a spring: it swings to where it should be and past it, and comes to rest. push(speed) knocks it. */
  P3.Spring = function (stiff, damp) {
    return {
      at: 0, speed: 0,
      push: function (speed) { this.speed += speed; },
      step: function (goal, dt) {                                 // in small steps, so that it is as calm at twenty pictures a second as at sixty
        for (let left = Math.min(0.1, dt); left > 0; left -= 0.008) { const part = Math.min(0.008, left); this.speed += ((goal - this.at) * stiff - this.speed * damp) * part; this.at += this.speed * part; }
        return this.at;
      },
    };
  };

  /** Soft chance as a small picture that repeats: looking it up costs far less than working it out for every dot of the screen, and from afar it blurs instead of flickering. */
  let unrest = null;
  P3.unrest = function (THREE) {
    if (unrest) return unrest;
    const cells = 32, per = 8, w = cells * per, knots = new Float32Array(cells * cells), bytes = new Uint8Array(w * w * 4);
    for (let i = 0; i < knots.length; i++) knots[i] = Math.random();
    const smooth = function (f) { return f * f * (3 - 2 * f); }, knot = function (x, y) { return knots[(y % cells) * cells + x % cells]; };
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const i = Math.floor(x / per), j = Math.floor(y / per), a = smooth(x / per - i), b = smooth(y / per - j);
      bytes.fill(Math.round(255 * ((knot(i, j) * (1 - a) + knot(i + 1, j) * a) * (1 - b) + (knot(i, j + 1) * (1 - a) + knot(i + 1, j + 1) * a) * b)), (y * w + x) * 4, (y * w + x) * 4 + 4);
    }
    unrest = new THREE.DataTexture(bytes, w, w, THREE.RGBAFormat);
    unrest.wrapS = unrest.wrapT = THREE.RepeatWrapping; unrest.magFilter = THREE.LinearFilter; unrest.minFilter = THREE.LinearMipmapLinearFilter; unrest.generateMipmaps = true; unrest.anisotropy = 4; unrest.needsUpdate = true;
    return unrest;
  };

  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];      // the eight squares around a square

  /** A box that stands on the floor, turned about the upright the way a model is (group.rotation.y = turn). */
  P3.box = function (x, z, hx, hz, turn) { return { x: x, z: z, hx: hx, hz: hz, turn: turn || 0, cos: Math.cos(turn || 0), sin: Math.sin(turn || 0) }; };

  /** The wall of a room that is neither round nor square: its corners in order, [x, z] each; smooth: into how many pieces every side is cut
      so that the line runs round its corners (0: straight sides). Gives edge(x, z): how far a place is from the wall, below zero outside; it is
      worked out once, on a fine net, and only looked up afterwards. edge.line: the corners it really has. */
  P3.outline = function (points, smooth) {
    const many = points.length, line = [];
    for (let i = 0; i < many; i++) {
      const a = points[(i + many - 1) % many], b = points[i], c = points[(i + 1) % many], d = points[(i + 2) % many];
      if (!smooth) { line.push([b[0], b[1]]); continue; }
      for (let n = 0; n < smooth; n++) { const t = n / smooth, u = t * t, w = u * t; line.push([0, 1].map(function (k) { return 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * w); })); }
    }
    const exact = function (x, z) {
      let best = 1e9, inside = false;
      for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
        const a = line[j], b = line[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), ox = x - a[0] - dx * t, oz = z - a[1] - dz * t, far = ox * ox + oz * oz;
        if (far < best) best = far;
        if (a[1] > z !== b[1] > z && x < dx * (z - a[1]) / dz + a[0]) inside = !inside;
      }
      return (inside ? 1 : -1) * Math.sqrt(best);
    };
    const xs = line.map(function (p) { return p[0]; }), zs = line.map(function (p) { return p[1]; }), cell = 0.25, x0 = Math.min.apply(null, xs) - 4, z0 = Math.min.apply(null, zs) - 4, cols = Math.ceil((Math.max.apply(null, xs) + 4 - x0) / cell) + 1, rows = Math.ceil((Math.max.apply(null, zs) + 4 - z0) / cell) + 1, net = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) net[r * cols + c] = exact(x0 + c * cell, z0 + r * cell);
    const edge = function (x, z) {
      const fx = Math.max(0, Math.min(cols - 1.001, (x - x0) / cell)), fz = Math.max(0, Math.min(rows - 1.001, (z - z0) / cell)), c = Math.floor(fx), r = Math.floor(fz), a = fx - c, b = fz - r, at = r * cols + c;
      return (net[at] * (1 - a) + net[at + 1] * a) * (1 - b) + (net[at + cols] * (1 - a) + net[at + cols + 1] * a) * b;
    };
    edge.line = line; return edge;
  };

  /** How far a place is from the nearest thing that stands firm in a world: the round wall of the room (radius) or its outline (edge: P3.outline), what is
      round (rounds: x, z, r) and what is square (boxes: P3.box). Below zero: the place is inside it. */
  P3.gap = function (world, x, z) {
    let gap = world.radius - Math.hypot(x, z);
    if (world.edge) { const far = world.edge(x, z); if (far < gap) gap = far; }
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
    const open = new Uint8Array(size), room = new Float32Array(size), dust = new Float32Array(size), slime = new Float32Array(size), heaped = new Uint8Array(size), slimy = new Uint8Array(size), tall = [], pooled = new Uint8Array(size), deep = [];      // tall: the squares where dust is heaped, deep: where slime is; only they can slide or creep
    let gooed = 0;                                                // on how many squares slime lies: with none, its layer is not drawn at all
    let cost = 0;                                                 // what the last take cost the brushes
    const floor = { cols: cols, rows: rows, cell: o.cell, open: open, room: room, dust: dust, slime: slime, sum: 0, squares: 0, most: most, thick: thick, crest: crest, took: [0, 0], texture: null, beat: { value: 0 }, time: { value: 0 } };
    const wet = { at: [], when: [], from: 0 };                    // the squares that were cleaned a moment ago, oldest first: a polished floor shows a sheen there (P3.polish)
    const layers = [dust, slime].map(function (grid, kind) {
      const bytes = new Uint8Array(size * 4), texture = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
      texture.magFilter = texture.minFilter = THREE.LinearFilter;
      const material = new THREE.MeshStandardMaterial(Object.assign({ alphaMap: texture, transparent: true, depthWrite: !kind, polygonOffset: true, polygonOffsetFactor: -2 - kind * 2 },
        kind ? (thick > 1 ? { displacementMap: texture, displacementScale: pool, bumpMap: texture, bumpScale: pool * 4 } : {}) : { displacementMap: texture, displacementScale: crest, bumpMap: texture, bumpScale: crest * (o.bump || 1) }, o.looks[kind]));      // dust stands up from the floor as high as it lies, and its slopes catch the light (bump: how much more than they really would)
      // Where a layer ends it ends: a clear line, not a haze, and a thin film still shows. The squares of the count must not be seen in
      // that line: it is looked up softly between them and then crumbles, as the edge of something loose does. Dust is dull, with darker
      // and lighter drifts and a few grains that flash when the light catches them; slime is wet and moves a little by itself.
      const edge = kind ? [0.10, 0.42] : [0.10, 0.50], span = "vec2( " + o.width.toFixed(2) + ", " + o.depth.toFixed(2) + " )";
      material.onBeforeCompile = function (shader) {
        shader.uniforms.floorTime = floor.time; shader.uniforms.unrest = { value: P3.unrest(THREE) };
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
          uniform float floorTime; uniform sampler2D unrest;
          float crumb(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float drift(vec2 p) { return texture2D(unrest, p / 32.0).r; }`)
        .replace("#include <map_fragment>", `#ifdef USE_ALPHAMAP
          { vec2 wide1 = 1.6 / vec2(textureSize(alphaMap, 0));      // where nothing lies, nothing is worked out: a clean floor costs nothing
            if (texture2D(alphaMap, vAlphaMapUv).g + texture2D(alphaMap, vAlphaMapUv + wide1).g + texture2D(alphaMap, vAlphaMapUv - wide1).g + texture2D(alphaMap, vAlphaMapUv + vec2(wide1.x, -wide1.y)).g + texture2D(alphaMap, vAlphaMapUv + vec2(-wide1.x, wide1.y)).g < 0.02) discard; }
          #endif
          #include <map_fragment>`)
        .replace("#include <alphamap_fragment>", `#ifdef USE_ALPHAMAP
          vec2 onFloor = vAlphaMapUv * ${span}, dot1 = 0.95 / vec2(textureSize(alphaMap, 0));
          float cover = texture2D(alphaMap, vAlphaMapUv).g * 0.28
            + 0.18 * (texture2D(alphaMap, vAlphaMapUv + dot1).g + texture2D(alphaMap, vAlphaMapUv - dot1).g + texture2D(alphaMap, vAlphaMapUv + vec2(dot1.x, -dot1.y)).g + texture2D(alphaMap, vAlphaMapUv + vec2(-dot1.x, dot1.y)).g);
          float loose = cover * (1.0 - cover) * 4.0;
          cover += loose * ${kind ? "0.10 * (drift(onFloor * 5.0) - 0.5)" : "(0.34 * (drift(onFloor * 7.0) - 0.5) + 0.30 * (drift(onFloor * 23.0) - 0.5))"};
          diffuseColor.a *= smoothstep(${edge[0].toFixed(3)}, ${edge[1].toFixed(3)}, cover);
          ${kind ? "" : "diffuseColor.rgb *= 0.80 + 0.34 * drift(onFloor * 0.55) * (0.6 + 0.4 * drift(onFloor * 2.3)) + 0.10 * drift(onFloor * 11.0) - 0.12 * loose;"}
        #endif`)
        .replace("#include <emissivemap_fragment>", kind ? `#include <emissivemap_fragment>
          vec2 goo = vAlphaMapUv * ${span};
          normal = normalize(normal + 0.42 * vec3(drift(goo * 2.6 + floorTime * 0.35) - 0.5, drift(goo * 2.6 + 9.0 - floorTime * 0.28) - 0.5, 0.0));
          totalEmissiveRadiance *= 0.6 + 0.9 * drift(goo * 1.7 - floorTime * 0.2);` : `#include <emissivemap_fragment>
          vec2 fleck = vAlphaMapUv * ${span} * 26.0, inFleck = fract(fleck) - 0.5; float seed = crumb(floor(fleck));
          float catches = pow(max(0.0, sin(seed * 61.0 + dot(normalize(vViewPosition), vec3(19.0, 13.0, 23.0)) + floorTime * 0.5)), 40.0);
          totalEmissiveRadiance += vec3(0.95, 0.9, 1.0) * step(0.965, seed) * catches * smoothstep(0.42, 0.05, length(inFleck)) * 1.6;`);
      };
      material.customProgramCacheKey = function () { return "p3-floor-" + kind + span; };
      const mesh = new THREE.Mesh(kind && thick <= 1 ? new THREE.PlaneGeometry(o.width, o.depth) : new THREE.PlaneGeometry(o.width, o.depth, Math.ceil(cols / (kind ? 4 : 2)), Math.ceil(rows / (kind ? 4 : 2))), material);      // what stands up needs corners to stand up on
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
    floor.texture = layers[0].texture;                            // red: how high dust lies, green: how much it hides, blue: when it was cleaned
    for (let index = 0; index < size; index++) layers[0].bytes[index * 4 + 2] = 255;
    /** Tells the floor what time it is, in seconds: once a frame. */
    floor.tick = function (seconds) {
      floor.time.value = seconds % 1000;
      floor.beat.value = Math.floor(seconds * 16) % 255;
      let gone = false;
      while (wet.from < wet.at.length && seconds - wet.when[wet.from] > 5) {      // dry again
        const at = wet.at[wet.from] * 4 + 2;
        if (layers[0].bytes[at] === Math.floor(wet.when[wet.from] * 16) % 255) { layers[0].bytes[at] = 255; gone = true; }
        wet.from += 1;
      }
      if (wet.from > 20000) { wet.at.splice(0, wet.from); wet.when.splice(0, wet.from); wet.from = 0; }
      if (gone) layers[0].dirty = true;
      floor.clock = seconds;
    };
    floor.clock = 0;
    const column = function (x) { return Math.floor((x + o.width / 2) / o.cell); }, row = function (z) { return Math.floor((o.depth / 2 - z) / o.cell); };
    floor.x = function (index) { return (index % cols + 0.5) * o.cell - o.width / 2; };
    floor.z = function (index) { return o.depth / 2 - (Math.floor(index / cols) + 0.5) * o.cell; };
    function show(index) {                                        // how a square looks follows from what lies on it: red is how high the dust lies, green how much of the floor it hides
      layers[0].bytes[index * 4] = Math.round(Math.min(1, (relief[0] * Math.min(1, dust[index]) + relief[1] * Math.max(0, dust[index] - 1)) / crest) * 255);
      if (dust[index] > 1.02 && !heaped[index]) { heaped[index] = 1; tall.push(index); }
      const goo = slime[index] > 0.002 ? 1 : 0;
      if (goo !== slimy[index]) { slimy[index] = goo; gooed += goo ? 1 : -1; }
      layers[0].bytes[index * 4 + 1] = Math.round(Math.min(1, dust[index] / 0.85) * 240); layers[1].bytes[index * 4 + 1] = Math.round(Math.min(1, slime[index] / 0.6) * 235);
      layers[1].bytes[index * 4] = Math.round(Math.min(1, (0.012 * Math.min(1, slime[index]) + 0.014 * Math.max(0, slime[index] - 1)) / pool) * 255);
      if (slime[index] > 1.02 && !pooled[index]) { pooled[index] = 1; deep.push(index); }
      layers[0].dirty = layers[1].dirty = true;
      if (floor.fresh) floor.fresh.push(index);
    }
    floor.show = show;                                            // for whoever moves the dust about by itself (HOME.grain): afterwards every square it touched has to be shown; floor.fresh: a list, if somebody wants to know which squares have changed
    /** Send what changed to the graphics card; once a frame. */
    floor.flush = function () { layers[1].mesh.visible = gooed > 0; layers.forEach(function (layer) { if (layer.dirty) { layer.texture.needsUpdate = true; layer.dirty = false; } }); };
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
      wet.at.length = wet.when.length = wet.from = 0;
      for (let index = 0; index < size; index++) {
        dust[index] = open[index] ? Math.max(0, Math.min(1, level(floor.x(index), floor.z(index)))) * room[index] : 0;
        slime[index] = 0;
        layers[0].bytes[index * 4 + 2] = 255;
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
      if (dust[index] + slime[index] < 0.12 && layers[0].bytes[index * 4 + 2] !== floor.beat.value) { layers[0].bytes[index * 4 + 2] = floor.beat.value; wet.at.push(index); wet.when.push(floor.clock); }
      show(index);
      return fromSlime + fromDust;
    }
    /** Brushes that pass over a place: they remove no more than `budget` squares' worth, shared between the dirty squares
        in reach. Afterwards floor.took says how much of it was dust and how much slime. */
    floor.clean = function (x, z, radius, budget) {
      const found = [], weights = [], stays = [];
      let weight = 0, removed = 0, spent = 0;
      floor.took[0] = floor.took[1] = 0;
      around(x, z, radius, function (index, far) { const left = floor.stays ? floor.stays(index, far * radius, radius) : 0; if (dust[index] + slime[index] > left + 0.001) { found.push(index); weights.push(1 - 0.75 * far * far); stays.push(left); } });      // they press hardest in the middle of their reach; floor.stays: how much they leave at its rim
      for (let round = 0; round < 3 && budget - spent > 0.01; round++) {      // what one square does not need goes to the others: brushes that could take more do
        const left = budget - spent;
        weight = 0;
        for (let i = 0; i < found.length; i++) if (dust[found[i]] + slime[found[i]] > stays[i] + 0.0005) weight += weights[i];
        if (!weight) break;
        for (let i = 0; i < found.length; i++) if (dust[found[i]] + slime[found[i]] > stays[i] + 0.0005) { removed += take(found[i], Math.min(left * weights[i] / weight, stays[i] ? (dust[found[i]] - stays[i]) + slime[found[i]] * sticky : 9)); spent += cost; }
      }
      if (floor.film && budget > 0) around(x, z, radius * floor.film.reach, function (index) { if (dust[index] > 0 && dust[index] < floor.film.below && !slime[index]) removed += take(index, 9); });      // a last thin film round the brushes flies in by itself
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
    /** On which side of something that drives along heading there is more to clean, right before it: -1 only on the left, 1 only on the right, 0 the same on both. */
    floor.uneven = function (x, z, heading, radius) {
      const s = Math.sin(heading), c = Math.cos(heading), lies = [-1, 1].map(function (side) { let sum = 0; [0.35, 0.75].forEach(function (wide) { [0.55, 0.95].forEach(function (far) { sum += Math.min(1, floor.at(x + (s * far - c * side * wide) * radius, z + (c * far + s * side * wide) * radius)); }); }); return sum; }), all = lies[0] + lies[1];
      return all < 0.15 ? 0 : (lies[1] - lies[0]) / all;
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

  /** Drives by itself, the way somebody mows a lawn: it looks at the lanes it could take from here (straight on, or in a bow to
      either side and then straight on), sees what lies on each and what stands in its way, and takes the best. A lane that runs
      close beside one that is clean already counts for more, so no thin strips are left behind. Where hardly anything lies
      around it, it goes to the nearest place that is still dirty (nav). o: shape, width, depth, speed and turn of the rider,
      brush { z, r } for where its brushes are and how far they reach. step() returns { steer, throttle }. */
  P3.Auto = function (floor, world, nav, o) {
    const cell = 0.25, cols = Math.ceil(o.width / cell), rows = Math.ceil(o.depth / cell), gaps = new Float32Array(cols * rows), seen = new Int32Array(cols * rows), random = o.random || Math.random;
    for (let index = 0; index < gaps.length; index++) gaps[index] = P3.gap(world, (index % cols + 0.5) * cell - o.width / 2, o.depth / 2 - (Math.floor(index / cols) + 0.5) * cell);
    const place = function (x, z) { const c = Math.floor((x + o.width / 2) / cell), r = Math.floor((o.depth / 2 - z) / cell); return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c; };
    const lies = function (x, z) { return Math.min(1.6, floor.at(x, z)); };
    const LANES = [[0, 0]];                                       // how hard it steers, and for how long, before it goes straight on
    [0.18, 0.4, 0.7, 1].forEach(function (hard) { [0.45, 0.95, 1.7].forEach(function (long) { LANES.push([hard, long], [-hard, long]); }); });
    const BEAT = 0.16, BEATS = 17, across = [-0.96, -0.48, 0, 0.48, 0.96].map(function (part) { return part * (o.brush.r - 0.14); }), beside = o.brush.r + 0.3;
    let stamp = 0, next = 0, chosen = null, held = 0, path = null, repath = 0, reverse = 0, spin = 1, tries = 0, tried = 0, was = { x: 0, z: 0, at: 0 };      // tries: how often it got stuck lately; was: where it was when it last got anywhere
    const skip = new Map();
    function worth(rider, lane) {
      const pace = Math.max(1.7, Math.min(o.speed, Math.abs(rider.speed))), rate = o.turn * Math.min(1, pace / (o.speed * 0.3));
      let x = rider.x, z = rider.z, heading = rider.heading, sum = 0;
      stamp += 1;
      for (let beat = 0; beat < BEATS; beat++) {
        if (beat * BEAT < lane[1]) heading -= lane[0] * rate * BEAT;
        const sin = Math.sin(heading), cos = Math.cos(heading);
        x += sin * pace * BEAT; z += cos * pace * BEAT;
        for (let k = 0; k < o.shape.length; k++) {
          const part = o.shape[k], at = place(x + part.x * cos + part.z * sin, z + part.z * cos - part.x * sin);
          if (at < 0 || gaps[at] < part.r - 0.02) return beat < 3 ? -9 + beat : sum - (BEATS - beat) * 0.22;      // something stands there: this lane ends
        }
        const bx = x + sin * o.brush.z, bz = z + cos * o.brush.z, less = Math.pow(0.95, beat);
        let here = 0;
        for (let k = 0; k < across.length; k++) {
          const px = bx + cos * across[k], pz = bz - sin * across[k], at = place(px, pz);
          if (at < 0 || seen[at] === stamp) continue;
          seen[at] = stamp;
          here += lies(px, pz);
        }
        sum += here * less;
        if (here > 1.2) { const left = lies(bx - cos * beside, bz + sin * beside) < 0.12, right = lies(bx + cos * beside, bz - sin * beside) < 0.12; if (left || right) sum += (left && right ? 1.9 : 1.1) * less; }
      }
      return sum;
    }
    return {
      step: function (now, dt, rider) {
        if (now < reverse) { was.at = now; return { steer: spin, throttle: -0.7 }; }
        if (now >= next) {
          next = now + 130;
          let best = null, most = chosen ? 1.6 : 4;               // once on its lanes it stays with them a little longer
          LANES.forEach(function (lane) { const sum = worth(rider, lane) - 0.5 * Math.abs(lane[0]) - 0.9 * Math.abs(lane[0] - held); if (sum > most) { most = sum; best = lane; } });
          chosen = best;
        }
        if (Math.hypot(rider.x - was.x, rider.z - was.z) > 0.35) was = { x: rider.x, z: rider.z, at: now };      // by where it is, not by its speed: what presses against a wall thinks it is driving
        const stuck = now - was.at > 1200 && now - was.at < 60000;      // longer ago than that: it was not in charge
        if (now - tried > 9000) tries = 0;
        if (stuck) {                                              // it cannot get there: that place has to wait, and the pod backs out with its nose turning to where it wants to go. The more often it happens, the further back
          const goal = path && path.length ? path[path.length - 1] : null, to = goal ? Math.atan2(path[0].x - rider.x, path[0].z - rider.z) - rider.heading : 0;
          if (goal) { const index = nav.index(goal.x, goal.z), times = skip.has(index) ? skip.get(index).times + 1 : 1; skip.set(index, { until: now + 10000 * times, times: times }); }      // longer every time
          spin = goal && tries < 2 ? (Math.sin(to) < 0 ? -1 : 1) : random() < 0.5 ? -1 : 1;
          reverse = now + 700 + random() * 500 + Math.min(3, tries) * 500; tries += 1; tried = now; chosen = null; path = null; next = 0;
          return { steer: spin, throttle: -0.7 };
        }
        if (chosen) { path = null; held += (chosen[0] - held) * Math.min(1, dt * 9); return { steer: held, throttle: 1 }; }
        if (!path || !path.length || now >= repath) {
          nav.survey();
          skip.forEach(function (one, index) { if (now < one.until) nav.worth[index] = 0; });
          path = nav.path(rider.x, rider.z, [14, 4, 1, 0.2]); repath = now + 1200;      // first where much lies, the crumbs last
        }
        while (path && path.length > 1 && Math.hypot(path[0].x - rider.x, path[0].z - rider.z) < 1.1) path.shift();
        if (!path || !path.length) { held = 0; was.at = now; return { steer: 0, throttle: 0 }; }      // nothing to do: it waits, which is not the same as being stuck
        const aim = path[0], turn = Math.atan2(aim.x - rider.x, aim.z - rider.z) - rider.heading, off = Math.atan2(Math.sin(turn), Math.cos(turn));
        held = Math.max(-1, Math.min(1, -off * 2.4));
        return { steer: held, throttle: Math.abs(off) > 1.0 ? 0.3 : 1 };
      },
    };
  };
  /** Drives by itself in straight lanes, side by side, as a robot does in a room and a careful gardener on a lawn: one lane there, the
      next one back, around what stands in the way, then along the two edges where the lanes end, then (round: true) close round
      everything that stands there and along every wall, wherever something is left, as a robot does with its side brush, and last straight to every spot that is left over, the nearest first (only what it cannot get at that way is P3.Auto's work). For a rider that turns on the spot (pivot). The same options as P3.Auto, and
      along ("x" or "z": which way the lanes run; without it, the long way of the room), room (how much space it keeps beside it).
      step() returns { steer, throttle }, and lanes.what says what it is doing: "lane", "way" (to the next lane) "spot" "round" or "rest". */
  P3.Lanes = function (floor, world, nav, o) {
    const rest = P3.Auto(floor, world, nav, o), along = o.along || (o.width >= o.depth ? "x" : "z"), wide = o.brush.r * 2 * 0.9, body = Math.max.apply(null, o.shape.map(function (part) { return Math.hypot(part.x, part.z) + part.r; })), room = body + (o.room === undefined ? 0.06 : o.room), STEP = 0.25, all = [];
    const free = function (x, z) { return Math.abs(x) <= o.width / 2 && Math.abs(z) <= o.depth / 2 && P3.gap(world, x, z) >= room; };
    /** The parts of a line across the room on which it can drive. */
    const cut = function (dir, at, row) {
      const long = (dir === "x" ? o.width : o.depth) / 2, list = [];
      let from = null;
      for (let s = -long; s <= long + STEP; s += STEP) {
        const ok = s <= long && (dir === "x" ? free(s, at) : free(at, s));
        if (ok && from === null) from = s;
        if (!ok && from !== null) { if (s - STEP - from >= 0.5) list.push({ dir: dir, at: at, row: row, a: from, b: s - STEP, done: false, tries: 0 }); from = null; }
      }
      return list;
    };
    const spread = function (dir) {                               // from the first place where it can drive to the last, evenly
      const half = (dir === "x" ? o.depth : o.width) / 2, long = (dir === "x" ? o.width : o.depth) / 2;
      let low = null, high = null;
      for (let t = -half; t <= half; t += 0.1) { let any = false; for (let s = -long; s <= long && !any; s += 0.5) any = dir === "x" ? free(s, t) : free(t, s); if (any) { if (low === null) low = t; high = t; } }
      return low === null ? [] : [low, high];
    };
    const ends = spread(along), count = ends.length ? Math.max(1, Math.ceil((ends[1] - ends[0]) / wide)) : 0, rows = [];
    for (let row = 0; row <= count && ends.length; row++) { rows.push(cut(along, ends[0] + (ends[1] - ends[0]) * row / count, row)); rows[row].forEach(function (lane) { all.push(lane); }); }
    const other = along === "x" ? "z" : "x", edges = spread(other), rims = [];
    edges.forEach(function (at) { cut(other, at, -9).forEach(function (lane) { lane.rim = true; rims.push(lane); }); });
    const point = function (lane, s) { return lane.dir === "x" ? { x: s, z: lane.at } : { x: lane.at, z: s }; };
    /** How much of a lane is still to be cleaned, 0 to 1. */
    const left = function (lane) {
      let sum = 0, many = 0;
      for (let s = lane.a; s <= lane.b; s += 0.5) for (let k = -1; k <= 1; k++) { const p = point(lane, s), w = k * o.brush.r * 0.6; if (lane.dir === "x") p.z += w; else p.x += w; many += 1; sum += Math.min(1, floor.at(p.x, p.z)); }
      return many ? sum / many : 0;
    };
    const lanes = { what: "way", all: all, rims: rims }, round_ = []; let turns = 0, heaped = 1e9, runs = [];
    /** The lines close round everything that stands there: where the robot just fits by. Each is a list of points, a step apart. */
    function around() {
      const nx = Math.ceil(o.width / STEP) + 1, nz = Math.ceil(o.depth / STEP) + 1, v = new Float32Array(nx * nz), X = function (i) { return -o.width / 2 + i * STEP; }, Z = function (j) { return -o.depth / 2 + j * STEP; }, links = new Map();
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = i && j && i < nx - 1 && j < nz - 1 ? Math.max(-1, Math.min(1, P3.gap(world, X(i), Z(j)) - room - 0.02)) : -0.02;
      const cross = function (i, j, down) { const a = v[j * nx + i], b = v[(down ? j + 1 : j) * nx + (down ? i : i + 1)], t = a / (a - b); return { key: (j * nx + i) * 2 + (down ? 1 : 0), x: X(i) + (down ? 0 : t * STEP), z: Z(j) + (down ? t * STEP : 0) }; };
      const tie = function (p, q) { [[p, q], [q, p]].forEach(function (e) { if (!links.has(e[0].key)) links.set(e[0].key, { p: e[0], to: [] }); links.get(e[0].key).to.push(e[1].key); }); };
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = v[j * nx + i] > 0, b = v[j * nx + i + 1] > 0, c = v[(j + 1) * nx + i + 1] > 0, d = v[(j + 1) * nx + i] > 0, on = [];
        if (a !== b) on.push(cross(i, j, false)); if (b !== c) on.push(cross(i + 1, j, true)); if (c !== d) on.push(cross(i, j + 1, false)); if (d !== a) on.push(cross(i, j, true));
        for (let n = 0; n + 1 < on.length; n += 2) tie(on[n], on[n + 1]);
      }
      const walk = function (key) { const line = []; let at = key; while (at !== undefined && links.has(at)) { const one = links.get(at); links.delete(at); line.push(one.p); at = one.to.find(function (k) { return links.has(k); }); } return line; };
      Array.from(links.keys()).forEach(function (key) { if (!links.has(key)) return; const line = walk(key); if (line.length > 5) round_.push(line); });
    }
    /** The parts of those lines beside which something still lies. */
    function dirty() {
      if (!round_.length) around();
      const list = [], R = o.brush.r * 0.72;
      round_.forEach(function (line) {
        let from = -1, seen = 0, sum = 0;
        for (let n = 0; n <= line.length + 12; n++) {
          let much = 0; if (n < line.length) { const p = line[n], q = line[Math.min(line.length - 1, n + 1)], w = line[Math.max(0, n - 1)], l = Math.hypot(q.x - w.x, q.z - w.z) || 1, ax = (q.z - w.z) / l, az = -(q.x - w.x) / l; for (let k = -1; k <= 1; k++) much = Math.max(much, floor.at(p.x + ax * R * k, p.z + az * R * k)); }
          if (much > 0.08) { if (from < 0) { from = n; sum = 0; } seen = n; sum += Math.min(1, much) * STEP; } else if (from >= 0 && (n - seen > 12 || n >= line.length)) { if (sum > 0.6) list.push({ points: line.slice(Math.max(0, from - 1), seen + 2), much: sum, done: false }); from = -1; }
        }
      });
      return list;
    }
    let now_ = null, way = null, last = { x: 0, z: 0, at: 0 }, back = 0, side = 1, idle = 0;
    function route(rider, to) {                                   // the way to a place: straight there if nothing stands between, otherwise around it
      const far = Math.hypot(to.x - rider.x, to.z - rider.z);
      let clear = true;
      for (let s = 0.3; s < far && clear; s += 0.3) clear = P3.gap(world, rider.x + (to.x - rider.x) * s / far, rider.z + (to.z - rider.z) * s / far) >= body - 0.02;
      if (clear) return [to];
      nav.worth.fill(0); nav.worth[nav.index(to.x, to.z)] = 1;
      const path = nav.path(rider.x, rider.z, [0.5]);
      if (!path) return null;
      path.pop(); path.push(to);
      return path;
    }
    function choose(rider) {
      let best = null, least = 1e9;
      const look = function (list) {
        list.forEach(function (lane) {
          if (lane.done) return;
          const much = left(lane);
          if (much < 0.06 || lane.tries > 2) { lane.done = true; return; }
          const beside = lane.rim ? 0 : [-1, 1].filter(function (n) { return (rows[lane.row + n] || []).some(function (next) { return !next.done && next.a < lane.b && next.b > lane.a; }); }).length;
          [[lane.a, 1], [lane.b, -1]].forEach(function (end) {
            const p = point(lane, end[0]), cost = Math.hypot(p.x - rider.x, p.z - rider.z) + (beside > 1 ? 9 : 0) - 3 * much + 4 * lane.tries;      // a lane in the middle of tall grass comes later: it begins at an edge and works its way across
            if (cost < least) { least = cost; best = { lane: lane, way: end[1], from: p }; }
          });
        });
      };
      look(all); if (!best) look(rims);
      if (best || !o.round) return best;
      if (floor.sum > heaped * 1.1 + 40) turns = 0;                 // somebody has made new dirt meanwhile
      heaped = Math.min(heaped, floor.sum);
      for (;;) {
        runs.forEach(function (run) { if (run.done) return; [[0, 1], [run.points.length - 1, -1]].forEach(function (end) { const p = run.points[end[0]], cost = (Math.hypot(p.x - rider.x, p.z - rider.z) + 2 + 0.5 * run.points.length * STEP) / (run.much + 0.3);      // the most of it for the least of its way
          if (cost < least) { least = cost; best = { run: run, way: end[1], from: p, next: end[0] }; } }); });
        if (best || turns > 1) break;
        turns += 1; runs = dirty();
      }
      if (!best) heaped = floor.sum;
      return best;
    }
    // What is left over: the nearest square with dirt, and there the middle of what lies in it
    const skip = new Map(); let spot = null, idle_ = 0;
    function crumbs(x, z) {
      let sum = 0, sx = 0, sz = 0;
      const c0 = Math.floor(x + o.width / 2), r0 = Math.floor(o.depth / 2 - z);
      for (let px = c0 - o.width / 2 + floor.cell / 2; px < c0 + 1 - o.width / 2; px += floor.cell) for (let pz = o.depth / 2 - r0 - floor.cell / 2; pz > o.depth / 2 - r0 - 1; pz -= floor.cell) { const much = floor.at(px, pz); sum += much; sx += px * much; sz += pz * much; }
      return sum > 0 ? { x: sx / sum, z: sz / sum, much: sum } : { x: x, z: z, much: 0 };
    }
    function pick(now, dt, rider) {
      if (spot && spot.path.length === 1) { const lies = crumbs(spot.x, spot.z); if (lies.much < 0.004) spot = null; else { spot.path[0] = lies; if (lies.much < (spot.least || 1e9) * 0.97) { spot.least = lies.much; spot.near = now; spot.wait = 0; } else if (Math.abs(aim(rider, lies.x, lies.z)) < 0.6) spot.wait = (spot.wait || 0) + dt; if (now - spot.near > 1700 || spot.wait > 0.5) {      // it faces it and gets no more of it: it lies too deep in a corner
           const times = (skip.get(spot.index) || { times: 0 }).times + 1; skip.set(spot.index, { until: now + 12000 * times, times: times }); spot = null; back = now + 350; return { steer: 0, throttle: -0.7 }; } } }
      if (!spot) {
        nav.survey(); skip.forEach(function (one, index) { if (now < one.until) nav.worth[index] = 0; });
        const path = nav.path(rider.x, rider.z, [2.5, 0.3, 0.004], [0, 14, 44]);      // crumbs beside its way are taken along: nobody likes to come back for them
        if (!path) { lanes.what = "rest"; return rest.step(now, dt, rider); }
        const goal = path[path.length - 1]; spot = { path: path, x: goal.x, z: goal.z, index: nav.index(goal.x, goal.z), near: now };
      }
      lanes.what = "spot";
      while (spot.path.length > 1 && Math.hypot(spot.path[0].x - rider.x, spot.path[0].z - rider.z) < 0.6) spot.path.shift();
      if (spot.path.length > 1) spot.near = now;
      if (now - idle_ > 700 || Math.hypot(rider.x - last.x, rider.z - last.z) > 0.3 || spot.path.length < 2) last = { x: rider.x, z: rider.z, at: now };
      idle_ = now;
      if (now - last.at > 2600) { const times = (skip.get(spot.index) || { times: 0 }).times + 1; skip.set(spot.index, { until: now + 12000 * times, times: times }); spot = null; back = now + 600; side = -side; last.at = now; return { steer: side * 0.6, throttle: -0.7 }; }      // something stands in the way that cannot be pushed: back, and first somewhere else
      const p = spot.path[0];
      return go(aim(rider, p.x, p.z), spot.path.length > 1 ? 1 : 0.55);
    }
    const aim = function (rider, x, z) { const turn = Math.atan2(x - rider.x, z - rider.z) - rider.heading; return Math.atan2(Math.sin(turn), Math.cos(turn)); };
    const go = function (off, throttle) { return { steer: Math.max(-1, Math.min(1, -off * 3.2)), throttle: Math.abs(off) > 0.9 ? 0 : throttle * Math.max(0.25, Math.cos(off)) }; };      // first turn, then drive
    lanes.step = function (now, dt, rider) {
      if (now < back) { last.at = now; return { steer: side * 0.6, throttle: -0.7 }; }
      if (now - idle > 700) { now_ = way = null; last.at = now; }  // somebody else was driving: it looks around anew
      idle = now;
      if (!now_) {
        now_ = choose(rider); way = null;
        if (!now_) return pick(now, dt, rider);
        way = route(rider, now_.from); if (now_.run) now_.run.done = true; else now_.lane.tries += 1;
        if (!way) { if (now_.lane) now_.lane.done = true; now_ = null; return { steer: 0, throttle: 0 }; }
      }
      if (Math.hypot(rider.x - last.x, rider.z - last.z) > 0.3) last = { x: rider.x, z: rider.z, at: now };
      if (now - last.at > 2600) { back = now + 600; side = -side; last.at = now; now_ = null; return { steer: side * 0.6, throttle: -0.7 }; }      // something holds it: back, and another lane
      const lane = now_.lane;
      if (way) {
        lanes.what = "way";
        while (way.length > 1 && Math.hypot(way[0].x - rider.x, way[0].z - rider.z) < 0.7) way.shift();
        const p = way[0], far = Math.hypot(p.x - rider.x, p.z - rider.z);
        if (way.length > 1 || far > 0.22) return go(aim(rider, p.x, p.z), way.length > 1 ? 1 : Math.min(1, 0.3 + far * 0.5));
        way = null;
      }
      if (now_.run) {
        lanes.what = "round"; const line = now_.run.points; while (now_.next >= 0 && now_.next < line.length && Math.hypot(line[now_.next].x - rider.x, line[now_.next].z - rider.z) < 0.62) now_.next += now_.way;
        const p = line[now_.next]; if (!p) { now_ = null; return { steer: 0, throttle: 0.3 }; } return go(aim(rider, p.x, p.z), 1);
      }
      lanes.what = "lane";
      const s = lane.dir === "x" ? rider.x : rider.z, end = now_.way > 0 ? lane.b : lane.a, to = (end - s) * now_.way;
      if (to < 0.12) { lane.done = left(lane) < 0.12; now_ = null; return { steer: 0, throttle: 0.2 }; }
      const p = point(lane, s + now_.way * 1.7);
      return go(aim(rider, p.x, p.z), Math.min(1, 0.35 + to * 0.45));
    };
    return lanes;
  };
  /** Something that drives: a pod, a robot. heading 0 looks along +z; steering to the right turns towards -x.
      options: speed (metres a second at full throttle), turn (radians a second), grip, pivot (true: it has a wheel on either side
      and turns on the spot, as a robot does; otherwise it only turns as it drives), and its shape seen from above:
      a few circles (x to its left, z ahead, r) that together cover it, so that its
      nose and its corners bump into things and not only its middle. Without a shape it is one circle (radius).
      The world it drives in: radius (a round wall), rounds and boxes (what stands firm, see P3.gap), and soft (loose
      things: x, z, r, how fast each moves (vx, vz) and its share of a blow, its weight against the rider's).
      What it touches off its middle turns it, as a real thing is turned; against a wall it comes to a halt and does not shake. */
  P3.Rider = function (o) {
    const shape = o.shape || [{ x: 0, z: 0, r: o.radius }];
    const rider = { x: 0, z: 0, heading: 0, speed: 0, vx: 0, vz: 0, radius: o.radius, shape: shape, boost: 1, grip: o.grip || 7, bumped: 0, jolt: 0, touching: 0, held: 0, ticks: 0, blow: null, along: null };
    // blow: the hardest it has run into something since somebody last looked (and set it to null): { hard: 0 to 1, nx, nz: which way it was pushed, what: the round or the box, null for a wall, soft: it gives way }.
    // along: what it touches right now ({ what, nx, nz: which way it pushes }), or null
    const struck = function (hard, nx, nz, what, soft) { if (hard > 0.03 && (!rider.blow || hard > rider.blow.hard)) rider.blow = { hard: hard, nx: nx, nz: nz, what: what, soft: soft }; };
    rider.step = function (dt, throttle, steer, world) {
      const top = o.speed * rider.boost, wanted = throttle >= 0 ? throttle * top : throttle * top * 0.5;
      rider.speed += (wanted - rider.speed) * Math.min(1, dt * (throttle ? 2.6 : 1.8));
      let bite = Math.max(-1, Math.min(1, rider.speed / (o.speed * 0.3)));      // it turns as it drives; but where it is held fast, in front and behind, it can turn on the spot, or it would never get out of a niche
      if (throttle && rider.held > 0.99 && Math.abs(bite) < 0.4) bite = throttle > 0 ? 0.4 : -0.4;
      if (o.pivot) bite = 1;
      rider.heading -= steer * o.turn * dt * bite;
      const hold = Math.min(1, dt * rider.grip);
      rider.vx += (Math.sin(rider.heading) * rider.speed - rider.vx) * hold;
      rider.vz += (Math.cos(rider.heading) * rider.speed - rider.vz) * hold;
      rider.x += rider.vx * dt; rider.z += rider.vz * dt;
      let hit = false, blocked = 0, sin = 0, cos = 1, ox = 0, oz = 0;
      rider.touching = rider.held = 0; rider.along = null;
      const push = function (nx, nz, deep, share, what) {               // out of what one of its circles ran into, and no further into it
        rider.x += nx * deep * share; rider.z += nz * deep * share;
        const into = rider.vx * nx + rider.vz * nz, lever = nx * oz - nz * ox, against = Math.max(0, -(sin * nx + cos * nz) * (rider.speed < 0 ? -1 : 1));      // against: 1 if it drives straight at it, 0 if it only brushes past
        let turned = lever * deep * share * 0.45;                 // what it touches off its middle turns it
        if (into < 0) {
          rider.vx -= into * nx * 1.3 * share; rider.vz -= into * nz * 1.3 * share;      // it bounces off softly
          rider.jolt = Math.max(rider.jolt, Math.min(1, -into * share / 4)); if (share > 0.9) struck(Math.min(1, -into / 4), nx, nz, what || null, false);
          turned -= lever * into * share * dt * 1.5;              // the harder it strikes, the more: at a flat angle it is turned to run along a wall
          if (share > 0.9 && into < -1.2) { hit = true; blocked = Math.max(blocked, against); }
        }
        rider.speed *= 1 - against * against * share * Math.min(1, dt * 7);      // what stands in its way takes its speed; what it slides along takes little
        rider.heading += Math.max(-0.06, Math.min(0.06, turned));
        rider.touching = Math.max(rider.touching, share); rider.held = Math.max(rider.held, share); if (share > 0.9) rider.along = { what: what || null, nx: nx, nz: nz };
      };
      const soft = world.soft || [];
      rider.ticks += 1;
      const shove = function (thing, nx, nz, deep) {              // a loose thing. The physics push it away; the rider feels its weight as a blow that takes some of
        if (thing.stamp !== rider.ticks) {                        // its speed. Only one that is jammed (the rider gets deeper and deeper into it, frame after frame, and it
          const approach = -(rider.vx * nx + rider.vz * nz), away = -((thing.vx || 0) * nx + (thing.vz || 0) * nz), closing = away - approach, fresh = thing.stamp !== rider.ticks - 1;      // cannot move off) becomes as solid as a wall.
          if (fresh) thing.pressed = 0;
          else if (approach > 0.25) thing.pressed = deep > 0.07 && away < approach * 0.4 ? (thing.pressed || 0) + 1 : Math.max(0, (thing.pressed || 0) - 1);
          thing.stamp = rider.ticks; thing.nx = nx; thing.nz = nz;      // who moves it can see that it was touched, and from where
          thing.stuck = Math.min(1, Math.max(0, (thing.pressed || 0) / 3));
          const weight = Math.min(1, thing.share + thing.stuck);
          if (closing < 0 && (fresh || thing.stuck)) {            // the blow comes once; pushing something along costs no more than its rubbing on the floor
            rider.vx -= closing * nx * weight * (1 + 0.3 * thing.stuck); rider.vz -= closing * nz * weight * (1 + 0.3 * thing.stuck);
            rider.speed *= 1 - Math.max(0, -(sin * nx + cos * nz) * (rider.speed < 0 ? -1 : 1)) * weight * Math.min(1, -closing / Math.max(0.5, Math.abs(rider.speed)));
            rider.jolt = Math.max(rider.jolt, Math.min(1, -closing * (0.04 + weight) / 4)); if (fresh) struck(Math.min(1, -closing * (0.25 + 0.75 * weight) / 4), nx, nz, thing, true);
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
        for (let i = 0; i < soft.length; i++) {                   // the loose things first: what is squeezed between it and a wall may not press it into the wall
          const thing = soft[i], dx = rider.x + ox - thing.x, dz = rider.z + oz - thing.z, gap = Math.hypot(dx, dz) || 0.001, deep = thing.r + part.r - gap;
          if (deep > 0) shove(thing, dx / gap, dz / gap, deep);
        }
        const far = Math.hypot(rider.x + ox, rider.z + oz), out = far + part.r - world.radius;      // the round wall of the room
        if (out > 0 && far > 0) push(-(rider.x + ox) / far, -(rider.z + oz) / far, out, 1);
        if (world.edge) {                                         // a wall of any shape
          const px = rider.x + ox, pz = rider.z + oz, near = world.edge(px, pz);
          if (near < part.r) { const h = 0.2, gx = world.edge(px + h, pz) - world.edge(px - h, pz), gz = world.edge(px, pz + h) - world.edge(px, pz - h), long = Math.hypot(gx, gz) || 1; push(gx / long, gz / long, part.r - near, 1); }
        }
        for (let i = 0; i < world.rounds.length; i++) {
          const thing = world.rounds[i], dx = rider.x + ox - thing.x, dz = rider.z + oz - thing.z, gap = Math.hypot(dx, dz) || 0.001, deep = thing.r + part.r - gap;
          if (deep > 0) push(dx / gap, dz / gap, deep, 1, thing);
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
          push(nx * box.cos + nz * box.sin, nz * box.cos - nx * box.sin, deep, 1, box);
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

  /** The way around the furniture. The room is cut into squares of half a metre, and it is known how much room the rider has in each.
      The dirt is counted in squares of a metre (nav.worth, by survey()). path(x, z, [much, less, …]) finds the nearest place from which
      the rider reaches a square with much dirt, or if there is none, one with less, and so on, and the points to drive through to get there;
      the last one is the dirt itself. A tight place is only taken where there is no other way, so there is always one out of a niche. */
  P3.Nav = function (floor, world, clearance, width, depth) {
    const cols = Math.ceil(width), rows = Math.ceil(depth), size = cols * rows, worth = new Float32Array(size), per = Math.round(1 / floor.cell);
    const nav = { cols: cols, rows: rows, worth: worth };
    const cx = function (index) { return index % cols + 0.5 - width / 2; }, cz = function (index) { return depth / 2 - (Math.floor(index / cols) + 0.5); };
    nav.x = cx; nav.z = cz;
    nav.index = function (x, z) { return Math.max(0, Math.min(rows - 1, Math.floor(depth / 2 - z))) * cols + Math.max(0, Math.min(cols - 1, Math.floor(x + width / 2))); };
    const wide = cols * 2, high = rows * 2, many = wide * high, price = new Float32Array(many), cost = new Float32Array(many), from = new Int32Array(many), NEAR = 1.6;      // NEAR: from how far its brushes still reach the middle of a square
    const fx = function (node) { return (node % wide + 0.5) / 2 - width / 2; }, fz = function (node) { return depth / 2 - (Math.floor(node / wide) + 0.5) / 2; };
    for (let node = 0; node < many; node++) { const room = P3.gap(world, fx(node), fz(node)); price[node] = room >= clearance ? 1 : room >= clearance - 0.25 ? 2 : room > 0.4 ? 30 : 0; }      // what it costs to go through here; 0: something stands there
    /** How much dirt lies in every square; looked at a few times a second. */
    nav.survey = function () {
      worth.fill(0);
      for (let r = 0; r < floor.rows; r++) for (let c = 0; c < floor.cols; c++) {
        const dirt = floor.dust[r * floor.cols + c] + floor.slime[r * floor.cols + c];
        if (dirt > 0) worth[Math.min(rows - 1, Math.floor(r / per)) * cols + Math.min(cols - 1, Math.floor(c / per))] += dirt;
      }
    };
    nav.path = function (x, z, leasts, detours) {                // detours: how much farther than to a crumb it may be to much dirt (4 for every unit): then the whole list is weighed at once
      const start = Math.max(0, Math.min(high - 1, Math.floor((depth / 2 - z) * 2))) * wide + Math.max(0, Math.min(wide - 1, Math.floor((x + width / 2) * 2))), waves = [[start]];
      cost.fill(1e9); cost[start] = 0; from[start] = start;
      for (let far = 0; far < waves.length; far++) for (let head = 0; waves[far] && head < waves[far].length; head++) {      // the nearest squares first, wave by wave; a step straight on counts two, across a corner three
        const here = waves[far][head], c = here % wide, r = Math.floor(here / wide);
        if (cost[here] !== far) continue;                         // a shorter way to it was found meanwhile
        for (let k = 0; k < 8; k++) {
          const dc = [1, -1, 0, 0, 1, 1, -1, -1][k], dr = [0, 0, 1, -1, 1, -1, 1, -1][k], nc = c + dc, nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= wide || nr >= high) continue;
          const next = nr * wide + nc, long = far + price[next] * (k > 3 ? 3 : 2);
          if (!price[next] || long >= cost[next]) continue;
          if (k > 3 && (!price[r * wide + nc] || !price[nr * wide + c])) continue;      // not across the corner of something
          cost[next] = long; from[next] = here;
          (waves[long] = waves[long] || []).push(next);
        }
      }
      const last = leasts.length - 1;
      for (let n = detours ? last : 0; n <= last; n++) {
        let goal = -1, stand = -1, least = 1e9;
        for (let index = 0; index < size; index++) {
          if (worth[index] < leasts[n]) continue;
          let more = 0; if (detours) { let k = 0; while (worth[index] < leasts[k]) k++; more = detours[k]; }
          const c = (index % cols) * 2, r = Math.floor(index / cols) * 2;
          for (let dr = -3; dr <= 4; dr++) for (let dc = -3; dc <= 4; dc++) {      // from where can it be reached, and which of these places is the nearest?
            if (c + dc < 0 || r + dr < 0 || c + dc >= wide || r + dr >= high) continue;
            const node = (r + dr) * wide + c + dc, off = Math.hypot(dc - 0.5, dr - 0.5) / 2;
            if (off < NEAR && cost[node] + off + more < least) { least = cost[node] + off + more; goal = index; stand = node; }
          }
        }
        if (goal < 0) continue;
        const way = [{ x: cx(goal), z: cz(goal) }];
        for (let step = stand; step !== start; step = from[step]) way.push({ x: fx(step), z: fz(step) });
        return way.reverse();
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
