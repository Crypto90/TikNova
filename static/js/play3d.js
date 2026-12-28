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
   P3.view(canvas, pad)           the camera is the streamer's: dragging turns it, the wheel or two fingers go nearer and further; the right stick does both, too; view.home(dt): softly back behind what drives
   P3.label(THREE, text, colour)  a name that floats in the scene and always faces the camera
   P3.tag(THREE, who, colour)     a viewer in the scene: the profile picture in a ring, and the name under it
   P3.names                       all names that float in the scene, and names.apart(true): every picture hangs them up itself
   P3.names.climb(…)              the name of a viewer who taps goes up over what the streamer drives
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
   P3.air(THREE, root, o)         how much room there is at every spot of a finished place, for a camera that must not fly through anything (a generator)
   P3.Guard(THREE, camera, air)   keeps the camera out of walls, things and trees, softly, whoever moves it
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
      // dull: hardly anything can be seen in the floor right now, so every second picture is enough. beat: a game that counts its pictures has the floor mirror in the even ones. The shadows are drawn with the picture itself, never with the mirror, for which the dirt is hidden; only the very first mirror needs them, because there are none yet
      if (kit.mirror && (kit.beat === undefined ? !kit.dull || ++turns % 2 : kit.beat % 2 === 0)) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); if (kit.reflecting) kit.reflecting(true); const due = renderer.shadowMap.needsUpdate; if (kit.beat) renderer.shadowMap.needsUpdate = false; kit.mirror.render(renderer, scene, camera); renderer.shadowMap.needsUpdate = due; if (kit.reflecting) kit.reflecting(false); }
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
    let pinch = 0, stick = -1e9, pace = 0;
    view.free = function () { return performance.now() - stick < 100 || Array.from(held.values()).some(function (one) { return one[2]; }); };
    view.home = function (dt) {                                   // back behind what drives, once a picture: softly, and never as fast as a hand turns it. dt 0: it stays where the hand has put it
      if (!dt) { pace = 0; return; } pace += (Math.max(-1.5, Math.min(1.5, -view.yaw * 2.2)) - pace) * (1 - Math.exp(-dt * 6)); view.yaw += pace * dt; view.pitch -= Math.max(-0.7, Math.min(0.7, view.pitch * 1.2)) * dt;
    };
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
  /** No name is drawn larger than this, however close to the camera it is: [broad, high] in dots of a stream of 1080 x 1920 or 1920 x 1080. → how much smaller it has to be */
  P3.names.least = function (sprite, wide, high) { const most = sprite.userData.most; return Math.min(1, most[0] / wide, most[1] / high); };
  /** A name goes up in the picture, over what the streamer drives (at: x, z and, where it is lifted, y), and not towards the camera, which may look down from above. slot: 0 to 4, so that the names of
      five viewers who tap at once stand over each other, a line apart, however far away the camera is. age: 0 to 1 */
  P3.names.climb = function (sprite, slot, age, at, camera) {
    const low = (at.y || 0) + 0.5, c = camera.matrixWorld.elements, far = Math.max(0.5, c[8] * (c[12] - at.x) + c[9] * (c[13] - low) + c[10] * (c[14] - at.z)), dot = far * Math.tan(camera.fov * Math.PI / 360) / (camera.aspect < 1 ? 960 : 540), high = Math.min(sprite.scale.y, sprite.userData.most[1] * dot);
    const x = [-0.2, -1, 0.4, -0.7, 0.1][slot], y = 0.7 + (slot + 0.5 + age * 1.3) * high * 1.12;
    sprite.position.set(at.x + c[0] * x + c[4] * y, low + c[1] * x + c[5] * y, at.z + c[2] * x + c[6] * y); sprite.material.opacity = Math.min(1, (1 - age) * 2.2);
  };
  /** Makes a name that is too large for this camera smaller, and moves it in from the side: there a tall picture is cut off on large phones. */
  P3.names.fit = function (sprite, camera) {
    const m = sprite.matrixWorld.elements, v = camera.matrixWorldInverse.elements, c = camera.matrixWorld.elements, tall = camera.aspect < 1, high = tall ? 960 : 540, edge = high * camera.aspect;
    const far = -(v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14]), dots = camera.projectionMatrix.elements[5] * high / Math.max(0.1, far), wide = Math.hypot(m[0], m[1], m[2]) * dots, less = P3.names.least(sprite, wide, Math.hypot(m[4], m[5], m[6]) * dots);
    for (let n = 0; n < 8; n++) m[n] *= less;
    const x = (v[0] * m[12] + v[4] * m[13] + v[8] * m[14] + v[12]) * dots, room = Math.max(0, edge * (tall ? 0.72 : 1) - wide * less / 2); if (Math.abs(x) > edge) return;
    const by = (Math.max(-room, Math.min(room, x)) - x) / dots; for (let n = 0; n < 3; n++) m[12 + n] += c[n] * by;
  };
  const hang = function (sprite, canvas, most) {
    const look = sprite.material; sprite.userData.canvas = canvas; sprite.userData.most = most; const kept = new Float32Array(16);
    sprite.onBeforeRender = function (renderer, scene, camera) { kept.set(sprite.matrixWorld.elements); P3.names.fit(sprite, camera); };      // for this one picture, then it is as it was
    sprite.onAfterRender = function () { sprite.matrixWorld.fromArray(kept); }; sprite.layers.mask = apart ? 0 : 1; hung.add(sprite);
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
    return hang(sprite, canvas, [520, 46]);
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
    return hang(sprite, canvas, [255, 170]);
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
    let now_ = null, way = null, last = { x: 0, z: 0, h: 0, at: 0 }, back = 0, side = 1, idle = 0;
    // What it cannot push away (a jar with a wall behind it) it remembers for a while, or it would come back to it again and again: for a viewer it then does nothing but push for ten seconds.
    const HELD = 1000, held = []; let news = 0, clock = 0;        // news: goes up whenever such a place comes or goes. clock: the time it has driven, which on a slow computer is less than what the clock on the wall says
    const blocked = function (x, z) { return held.some(function (one) { return Math.hypot(x - one.x, z - one.z) < one.r; }); };
    const moves = function (rider) { if (Math.hypot(rider.x - last.x, rider.z - last.z) > 0.3 || Math.abs(rider.heading - last.h) > 0.6) last = { x: rider.x, z: rider.z, h: rider.heading, at: clock }; };
    /** The way from here, not through what it remembers. A level may hand on a map of its own, or put one before this one, that knows nothing of that: then it only does not head for such a place. */
    const ways = function (rider, leasts, detours) { if (held.length && nav.mind) nav.mind(held); try { return nav.path(rider.x, rider.z, leasts, detours); } finally { if (nav.mind) nav.mind(null); } };
    const forget = function (now, rider) { const many = held.length; for (let n = many - 1; n >= 0; n--) if (now > held[n].until || Math.hypot(rider.x - held[n].x, rider.z - held[n].z) < body) held.splice(n, 1);      // where it stands itself nothing else can stand
      if (held.length !== many) news += 1; };
    const retreat = function (now, rider) {
      held.push({ x: rider.x + Math.sin(rider.heading) * (body + 0.7), z: rider.z + Math.cos(rider.heading) * (body + 0.7), r: body + 0.6, until: now + 60000 }); if (held.length > 10) held.shift(); news += 1;
      back = now + 600; side = -side; last.at = clock; return { steer: side * 0.6, throttle: -0.7 };
    };
    /** It was held in the middle of a lane: that lane ends here, and goes on behind it. */
    const part = function (lane, s, way_) { const on = s + way_ * (2 * body + 1.2), far = way_ > 0 ? lane.b : lane.a; if ((far - on) * way_ > 0.5) { const more = { dir: lane.dir, at: lane.at, row: lane.row, a: way_ > 0 ? on : lane.a, b: way_ > 0 ? lane.b : on, done: false, tries: 0 }; if (lane.rim) { more.rim = true; rims.push(more); } else { all.push(more); rows[lane.row].push(more); } } if (way_ > 0) lane.b = Math.max(lane.a, s); else lane.a = Math.min(lane.b, s); };
    /** No way led to one of them: the same look around says which others cannot be reached either. One in every picture would have it stand there for seconds. */
    const behind = function () {
      if (!nav.near) return;
      all.concat(rims).forEach(function (lane) { if (!lane.done && lane.shut !== news && ![lane.a, lane.b].some(function (s) { const p = point(lane, s); return !blocked(p.x, p.z) && nav.near(p.x, p.z); })) lane.shut = news; });
    };
    function route(rider, to) {                                   // the way to a place: straight there if nothing stands between, otherwise around it
      const far = Math.hypot(to.x - rider.x, to.z - rider.z);
      let clear = !blocked(to.x, to.z);
      if (!clear) return null;
      for (let s = 0.3; s < far && clear; s += 0.3) { const x = rider.x + (to.x - rider.x) * s / far, z = rider.z + (to.z - rider.z) * s / far; clear = P3.gap(world, x, z) >= body - 0.02 && !(held.length && blocked(x, z)); }
      if (clear) return [to];
      nav.worth.fill(0); nav.worth[nav.index(to.x, to.z)] = 1;
      const path = ways(rider, [0.5]);
      if (!path) return null;
      path.pop(); path.push(to);
      return path;
    }
    function choose(rider) {
      let best = null, least = 1e9;
      const look = function (list) {
        list.forEach(function (lane) {
          if (lane.done || held.length && lane.shut === news) return;
          const much = left(lane);
          if (much < 0.06 || lane.tries > 2) { lane.done = true; return; }
          const beside = lane.rim ? 0 : [-1, 1].filter(function (n) { return (rows[lane.row + n] || []).some(function (next) { return !next.done && next.a < lane.b && next.b > lane.a; }); }).length;
          [[lane.a, 1], [lane.b, -1]].forEach(function (end) {
            const p = point(lane, end[0]); if (held.length && blocked(p.x, p.z)) return; const cost = Math.hypot(p.x - rider.x, p.z - rider.z) + (beside > 1 ? 9 : 0) - 3 * much + 4 * lane.tries;      // a lane in the middle of tall grass comes later: it begins at an edge and works its way across
            if (cost < least) { least = cost; best = { lane: lane, way: end[1], from: p }; }
          });
        });
      };
      look(all); if (!best) look(rims);
      if (best || !o.round) return best;
      if (floor.sum > heaped * 1.1 + 40) { turns = 0; heaped = floor.sum; }      // somebody has made new dirt meanwhile. This counts once: else it would look for the same lines again and again, and stand there when none of them can be reached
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
      if (spot && spot.path.length === 1) { const lies = crumbs(spot.x, spot.z); if (lies.much < 0.004) spot = null; else { spot.path[0] = lies; if (lies.much < (spot.least || 1e9) * 0.97) { spot.least = lies.much; spot.near = clock; spot.wait = 0; } else if (Math.abs(aim(rider, lies.x, lies.z)) < 0.6) spot.wait = (spot.wait || 0) + dt; if (clock - spot.near > 1700 || spot.wait > 0.5) {      // it faces it and gets no more of it: it lies too deep in a corner
           const times = (skip.get(spot.index) || { times: 0 }).times + 1; skip.set(spot.index, { until: now + 12000 * times, times: times }); spot = null; back = now + 350; return { steer: 0, throttle: -0.7 }; } } }
      if (!spot) {
        nav.survey(); skip.forEach(function (one, index) { if (now < one.until) nav.worth[index] = 0; });
        const path = ways(rider, [2.5, 0.3, 0.004], [0, 14, 44]);      // crumbs beside its way are taken along: nobody likes to come back for them
        if (!path && held.length) { held.shift(); news += 1; return { steer: 0, throttle: 0 }; }      // only behind such places something is left: once more, the oldest first
        if (!path) { lanes.what = "rest"; return rest.step(now, dt, rider); }
        const goal = path[path.length - 1]; spot = { path: path, x: goal.x, z: goal.z, index: nav.index(goal.x, goal.z), near: clock };
      }
      lanes.what = "spot";
      while (spot.path.length > 1 && Math.hypot(spot.path[0].x - rider.x, spot.path[0].z - rider.z) < 0.6) spot.path.shift();
      if (spot.path.length > 1) spot.near = clock;
      moves(rider); if (now - idle_ > 700 || spot.path.length < 2) last.at = clock;
      idle_ = now;
      if (clock - last.at > HELD) { const times = (skip.get(spot.index) || { times: 0 }).times + 1; skip.set(spot.index, { until: now + 12000 * times, times: times }); spot = null; return retreat(now, rider); }      // something stands in the way that cannot be pushed: back, and first somewhere else
      const p = spot.path[0];
      return go(aim(rider, p.x, p.z), spot.path.length > 1 ? 1 : 0.55);
    }
    const aim = function (rider, x, z) { const turn = Math.atan2(x - rider.x, z - rider.z) - rider.heading; return Math.atan2(Math.sin(turn), Math.cos(turn)); };
    const go = function (off, throttle) { return { steer: Math.max(-1, Math.min(1, -off * 3.2)), throttle: Math.abs(off) > 0.9 ? 0 : throttle * Math.max(0.25, Math.cos(off)) }; };      // first turn, then drive
    /** The place has it for a moment (it kneels, it has fallen into a pocket, it is carried): call this instead of step. Afterwards it goes on, or looks around anew if it is somewhere else. */
    const here = { x: 0, z: 0 }; let lifted = false;
    lanes.lifted = function () { lifted = true; };
    lanes.step = function (now, dt, rider) {
      clock += dt * 1000;
      if (now < back) { last.at = clock; return { steer: side * 0.6, throttle: -0.7 }; }
      if (lifted ? Math.hypot(rider.x - here.x, rider.z - here.z) > 1 : now - idle > 700) now_ = way = spot = null;      // somebody else was driving: it looks around anew
      if (lifted || now - idle > 700) last.at = clock;
      lifted = false; here.x = rider.x; here.z = rider.z;
      idle = now; if (held.length) forget(now, rider);
      if (!now_) {
        now_ = choose(rider); way = null;
        if (!now_) return pick(now, dt, rider);
        way = route(rider, now_.from); if (now_.run) now_.run.done = true; else now_.lane.tries += 1;
        if (!way) { if (now_.lane && held.length) { now_.lane.tries -= 1; now_.lane.shut = news; behind(); } else if (now_.lane) now_.lane.done = true; now_ = null; return { steer: 0, throttle: 0 }; }
      }
      moves(rider);
      if (clock - last.at > HELD) { if (now_.lane && !way) part(now_.lane, now_.lane.dir === "x" ? rider.x : rider.z, now_.way); now_ = null; return retreat(now, rider); }      // something holds it: back, and another lane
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
  /** How a camera comes round behind what it follows, so that nobody gets seasick (the owner, 26 Dec 2026). A stream is watched on a phone in the
      hand by people who do not steer: what turns stomachs is the whole picture swinging fast, starting with a jerk, and wobbling with every small
      correction. So it starts and stops softly, never turns faster than `most`, and hardly answers to a wiggle of a few degrees. When the game
      drives by itself (calm) it takes its time; with somebody's hands on it, it has to show in time what comes: there it may turn as fast as what
      it follows once it has fallen far behind, or whoever drives in circles would have it fall back half a turn and swing round the other way.
      step(dt, goal, calm) returns the new angle; set(angle) puts it there at once. */
  P3.Swing = function (o) {
    const hands = Object.assign({ gain: 2.6, most: 1.9, soft: 9 }, o && o.hands), calm = Object.assign({ gain: 0.95, most: 0.7, soft: 2.6 }, o && o.calm), wrap = function (a) { return Math.atan2(Math.sin(a), Math.cos(a)); };
    let was = null, turns = 0;                                    // where the goal was, and how fast it turns
    const it = { angle: 0, pace: 0, set: function (angle) { it.angle = wrap(angle); it.pace = turns = 0; was = null; return it.angle; },
      step: function (dt, goal, easy) {
        const how = easy ? calm : hands, by = was === null || !dt ? 0 : Math.max(-4, Math.min(4, wrap(goal - was) / dt)); was = goal; turns += (by - turns) * (1 - Math.exp(-dt * 3));
        let off = wrap(goal - it.angle); if (Math.abs(off) > 2 && off * it.pace < 0 && Math.abs(it.pace) > 0.3) off -= Math.sign(off) * 2 * Math.PI;      // it goes on the way round it is going
        const most = easy ? how.most : how.most + Math.max(0, Math.abs(turns) - how.most) * Math.max(0, Math.min(1, (Math.abs(off) - 1.2) / 0.6)), far = off * Math.abs(off) / (Math.abs(off) + 0.09), wish = Math.max(-most, Math.min(most, far * how.gain));
        it.pace += (wish - it.pace) * (1 - Math.exp(-dt * how.soft)); return it.angle = wrap(it.angle + it.pace * dt);
      } };
    return it;
  };
  /** Goes from where it is to `goal` with a soft start and a soft stop, without running past it: at[key] is the value, at[key + "_"] its speed. */
  P3.settle = function (at, key, goal, rate, dt) {
    const w = rate * 1.75, fade = Math.exp(-w * dt), off = at[key] - goal, speed = at[key + "_"] || 0, push = (speed + w * off) * dt;
    at[key] = goal + (off + push) * fade; at[key + "_"] = (speed - w * push) * fade;
  };
  /** Where there is room for a camera (the owner, 26 Dec 2026: it flew through walls and trees). Once, when a place is ready, everything one sees there is put into a grid that knows
      for every spot how far the nearest surface is; after that a look into the grid is all it takes, however many triangles the place has. What counts: every closed, solid piece of
      at least 0.3, and leaves, petals and sheets where they hang so densely that they are one body (the crown of a tree). What does not: glass, water, light, crumbs, what `skip` names.
      A generator (yield* P3.air(…)), it stops for breath. o: { x: [from, to], y: [from, to], z: [from, to], skip: [things that do not count], loose: [{ item, body }] (what is pushed about; the list itself, so that it knows what is thrown in later and what is taken away again),
      free: [[x, y, z], …] (spots that are in the open: what cannot be reached from there is the inside of something), lid(x, z): how far a camera is from the edge of where it may be, roof(x, z): how high it may be there,
      more(x, y, z): how far what counts besides is, now; nudge(): lets half a second go by there, so that it shows what moves by itself }
        at(x, y, z)                  how much room there is, up to 1.6
        reach(ax, ay, az, bx, by, bz, r)      how much of the way from a to b (0 to 1) is open for something as big as r; near a it may be narrower
        look(x, z, at)               once a picture: what has moved, and is near there, or near the spot `at`
        way(a, b, most)              a way from a to b round everything: [[x, y, z], …], or null; most: how many spots it may look at for that */
  P3.air = function* (THREE, root, o) {
    const S = 0.3, L = 0.5, FAR = 1.6, LEAST = 0.28, SHEET = 1.15, DENSE = 0.34, GAP = 0.19, sizes = [o.x, o.y, o.z].map(function (r) { return Math.max(2, Math.ceil((r[1] - r[0]) / S) + 1); }), nx = sizes[0], ny = sizes[1], nz = sizes[2], x0 = o.x[0], y0 = o.y[0], z0 = o.z[0], all = nx * ny * nz, row = ny, slab = ny * nx;
    const skip = new Set(o.skip || []), list = o.loose || [], loose = new Set(list.map(function (one) { return one.item; })), m4 = new THREE.Matrix4(), own = new THREE.Matrix4(), movers = [];
    const NOTHING = 0, FIRM = 1, LEAVES = 2, looks = new Map();
    const kind = function (m) {
      if (!m || m.visible === false || m.colorWrite === false || m.blending !== THREE.NormalBlending && m.blending !== THREE.NoBlending || m.wireframe || m.transmission > 0.2 || m.side === THREE.BackSide || m.isShadowMaterial) return NOTHING;
      if (m.alphaTest > 0 || m.alphaHash || m.alphaMap) return LEAVES; if (m.transparent) return m.isShaderMaterial || m.opacity < 0.75 || m.map ? NOTHING : FIRM; return FIRM;
    };
    /** Does the graphics card put its corners somewhere else than the shape says? Then nobody here knows where it is. */
    const elsewhere = function (m) {
      if (looks.has(m)) return looks.get(m); let gone = false; const lib = Object.prototype.hasOwnProperty.call(m, "onBeforeCompile") && THREE.ShaderLib[{ MeshBasicMaterial: "basic", MeshLambertMaterial: "lambert", MeshPhongMaterial: "phong", MeshToonMaterial: "toon", MeshStandardMaterial: "physical", MeshPhysicalMaterial: "physical" }[m.type]];
      if (lib) try { const kept = m.userData.shader, shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} }; m.onBeforeCompile(shader, {}); if (kept !== undefined) m.userData.shader = kept; const text = shader.vertexShader, from = /vec3 transformed\s*=\s*([^;]*);/.exec(text); gone = !text.includes("#include <begin_vertex>") && (!from || !/\bposition\b(?!\s*\.)/.test(from[1]) || /transformed\.(y|xyz)\s*=[^=]/.test(text)); } catch (error) { gone = false; }
      looks.set(m, gone); return gone;
    };
    /** A shape as plain numbers: its corners, its triangles, how large it is. */
    const shapes = new Map(), shape = function (g) {
      if (shapes.has(g)) return shapes.get(g); const p = g.attributes.position, n = p.count, ix = g.index, faces = Math.floor((ix ? ix.count : n) / 3), low = [0, 0, 0], high = [0, 0, 0];
      let at = p.array; if (!(at instanceof Float32Array) || p.itemSize !== 3 || p.isInterleavedBufferAttribute) { at = new Float32Array(n * 3); for (let i = 0; i < n; i++) { at[i * 3] = p.getX(i); at[i * 3 + 1] = p.getY(i); at[i * 3 + 2] = p.getZ(i); } }
      let index = ix && !ix.isInterleavedBufferAttribute ? ix.array : null; if (!index) { index = new Uint32Array(faces * 3); for (let i = 0; i < index.length; i++) index[i] = ix ? ix.getX(i) : i; }
      for (let k = 0; k < 3; k++) { let a = Infinity, b = -Infinity; for (let i = k; i < n * 3; i += 3) { const v = at[i]; if (v < a) a = v; if (v > b) b = v; } low[k] = a; high[k] = b; }
      const made = { at: at, index: index, faces: faces, low: low, high: high, whole: Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2]), shared: !!ix, long: null, need: 0 }; shapes.set(g, made); return made;
    };
    /** A long loop in short pieces: what is called often is made fast at once, one long call is not. */
    const sliced = function (count, run) { for (let c = 0; c < count; c += 4096) run(c, Math.min(count, c + 4096)); };
    const top = function (up, i) { let u = up[i]; while (u !== i) { const v = up[u]; up[i] = v; i = v; u = up[i]; } return i; }, join = function (up, a, b) { a = top(up, a); b = top(up, b); if (a < b) up[b] = a; else up[a] = b; };
    /** For every triangle of a shape how long the piece is that it belongs to: what hangs together at its corners is one piece, also where two corners only lie on each other. need: from this length on
        nobody asks how much longer it is; a triangle as long as that by itself is a piece of its own, unless it is part of a sheet. → s.long */
    const pieces = function (s, need, sheet) {
      if (s.need >= need) return s; s.need = need; const long = s.long = new Float32Array(s.faces), at = s.at, index = s.index, n = at.length / 3; if (s.whole < (sheet ? need * 0.19 : need) && need < Infinity) { long.fill(s.whole); return s; }
      const all_ = sheet || need === Infinity; let short = all_ ? s.faces : 0; if (!all_) sliced(s.faces, function (from, to) {
        for (let f = from; f < to; f++) { const a = index[f * 3] * 3, b = index[f * 3 + 1] * 3, c = index[f * 3 + 2] * 3, x = at[a], y = at[a + 1], z = at[a + 2], u = at[b], v = at[b + 1], w = at[b + 2], p = at[c], q = at[c + 1], r = at[c + 2]; if ((long[f] = Math.max(Math.max(x, u, p) - Math.min(x, u, p), Math.max(y, v, q) - Math.min(y, v, q), Math.max(z, w, r) - Math.min(z, w, r))) < need) short++; }
      }); if (!short) return s;
      const list = new Uint32Array(short), up = new Int32Array(n).fill(-1), box = new Float32Array(n * 6), size = function (t) { return Math.max(box[t + 3] - box[t], box[t + 4] - box[t + 1], box[t + 5] - box[t + 2]); }; let end = 0;
      sliced(s.faces, function (from, to) { for (let f = from; f < to; f++) if (all_ || long[f] < need) { list[end++] = f; for (let q = f * 3; q < f * 3 + 3; q++) { const i = index[q]; if (up[i] >= 0) continue; up[i] = i; const a = i * 3, b = i * 6; box[b] = box[b + 3] = at[a]; box[b + 1] = box[b + 4] = at[a + 1]; box[b + 2] = box[b + 5] = at[a + 2]; } join(up, index[f * 3], index[f * 3 + 1]); join(up, index[f * 3], index[f * 3 + 2]); } });
      const fold = function (from, to) { for (let i = from; i < to; i++) { if (up[i] < 0) continue; const t = top(up, i) * 6, b = i * 6; if (t === b) continue; for (let k = 0; k < 3; k++) { if (box[b + k] < box[t + k]) box[t + k] = box[b + k]; if (box[b + k + 3] > box[t + k + 3]) box[t + k + 3] = box[b + k + 3]; } } };
      const measure = function (from, to) { for (let k = from; k < to; k++) { const f = list[k], much = long[f] = size(top(up, index[f * 3]) * 6); if (much < need) short++; } };
      if (s.shared) { short = 0; sliced(n, fold); sliced(end, measure); if (!short) return s; }
      const fine = 1 / (Math.max(s.whole, 1e-3) * 2e-5), room = 1 << Math.ceil(Math.log2(Math.min(n, end * 3) * 2 + 2)), slots = new Int32Array(room).fill(-1), keys = new Float64Array(n), x0 = s.low[0], y0 = s.low[1], z0 = s.low[2];
      sliced(n, function (from, to) {
        for (let i = from, q = from * 3; i < to; i++, q += 3) {
          if (up[i] < 0 || size(top(up, i) * 6) >= need) continue; const a = Math.round((at[q] - x0) * fine), b = Math.round((at[q + 1] - y0) * fine), c = Math.round((at[q + 2] - z0) * fine), key = (a * 65536 + b) * 65536 + c; let h = Math.imul(a, -1640531535) ^ Math.imul(b, -2048144789) ^ Math.imul(c, -1028477379); h = (h ^ h >>> 15) & room - 1; keys[i] = key;
          for (;;) { const j = slots[h]; if (j < 0) { slots[h] = i; break; } if (keys[j] === key) { join(up, i, j); break; } h = h + 1 & room - 1; }
        }
      });
      sliced(n, fold); sliced(end, measure); return s;
    };
    /** What moves, as boxes in its own measure that lie close about it, so that one can look through a wheel or a ring: [middle x, y, z, half x, y, z, …], the first one is about all of it. */
    const fit = function (m) {
      const s = pieces(shape(m.part.geometry), (m.runs.some(function (run) { return run[2].side === THREE.DoubleSide; }) ? SHEET : LEAST) / m.scale, true), A = s.at, index = s.index, list = [], most = m.part.isInstancedMesh ? 9 : 48; m.runs.forEach(function (run) { if (run[3] === LEAVES) return; const least = (run[2].side === THREE.DoubleSide ? SHEET : LEAST) / m.scale; for (let f = run[0]; f < run[1]; f++) if (s.long[f] >= least) list.push(f); }); if (!list.length) return null;
      const about = function (faces) { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let n = 0; n < faces.length; n++) for (let q = 0; q < 3; q++) { const i = index[faces[n] * 3 + q] * 3; for (let k = 0; k < 3; k++) { const v = A[i + k]; if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; } } return { faces: faces, b: b, long: Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) }; };
      const whole = about(list), all_ = [whole]; for (; all_.length < most;) {
        let n = -1; all_.forEach(function (one, i) { if (one.faces.length > 2 && one.long * m.scale > 1 && (n < 0 || one.long > all_[n].long)) n = i; }); if (n < 0) break; const one = all_[n], b = one.b, k = b[3] - b[0] >= one.long ? 0 : b[4] - b[1] >= one.long ? 1 : 2, half = (b[k] + b[k + 3]) * 1.5, left = [], right = [];
        for (let i = 0; i < one.faces.length; i++) { const f = one.faces[i] * 3; (A[index[f] * 3 + k] + A[index[f + 1] * 3 + k] + A[index[f + 2] * 3 + k] < half ? left : right).push(one.faces[i]); } if (!left.length || !right.length) { one.long = 0; continue; } all_.splice(n, 1, about(left), about(right));
      }
      const out = []; [whole].concat(all_.length > 1 ? all_ : []).forEach(function (one) { const b = one.b; out.push((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2); }); return new Float32Array(out);
    };
    /** Everything with a skin below a part, into `into`: [mesh, is it pushed about (the loose thing it belongs to), is it hidden for now: it may be shown later]. */
    const gather = function (part, pushed, asleep, into) {
      if (skip.has(part)) return into; if (loose.has(part)) pushed = part; asleep = asleep || part.visible === false; if (part.isMesh && part.geometry.attributes.position && !part.geometry.isInstancedBufferGeometry && part.geometry.attributes.position.count > 2 && part.layers.mask) into.push([part, pushed, asleep]);
      part.children.forEach(function (child) { gather(child, pushed, asleep, into); }); return into;
    };
    /** What of a mesh counts: [[first triangle, last triangle, its material, its kind], …] */
    const runsOf = function (part) {
      const g = part.geometry, looks_ = Array.isArray(part.material) ? part.material : null, faces = Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3), first = Math.floor(g.drawRange.start / 3), last = Math.min(faces, first + (g.drawRange.count === Infinity ? faces : Math.floor(g.drawRange.count / 3)));
      return (looks_ ? g.groups.map(function (r) { return [Math.max(first, r.start / 3), Math.min(last, (r.start + r.count) / 3), looks_[r.materialIndex]]; }) : [[first, last, part.material]]).map(function (r) { return r.concat(kind(r[2])); }).filter(function (r) { return r[1] > r[0] && r[3] !== NOTHING && !elsewhere(r[2]); });
    };
    /** What moves, may move, or is not there yet: boxes are laid about it as soon as they are needed. pushed: it belongs to no place of its own; asleep: nobody sees it yet; flies: the loose thing, as long as it is in the air */
    const mover = function (part, runs, scale, pushed, asleep, flies) { const many_ = part.isInstancedMesh, m = { part: part, faces: runs[runs.length - 1][1], last: Float64Array.from(part.matrixWorld.elements), version: many_ ? part.instanceMatrix.version : 0, runs: runs, scale: scale, fit: null, boxes: null, pushed: pushed, asleep: asleep, flies: flies }; movers.push(m); return m; };
    /** Is it still part of the place, and does anybody see it? */
    const shows = function (part) { for (let p = part; p; p = p.parent) { if (!p.visible) return false; if (p === root || !root.isObject3D && root.children.includes(p)) return true; } return false; }, there_ = function (part) { while (part && part !== root) part = part.parent; return !!part; };
    let counted = list.length, latest = list[counted - 1];
    /** What was thrown in since, and what was taken away again. A thing that is still falling is let by until it has lain down once: to dodge it would be a jerk. */
    const sort = function () {
      if (list.length === counted && list[counted - 1] === latest) return; counted = list.length; latest = list[counted - 1]; for (let n = movers.length - 1; n >= 0; n--) if (movers[n].pushed && movers[n].pushed !== true && !there_(movers[n].part)) { loose.delete(movers[n].pushed); movers.splice(n, 1); }
      list.forEach(function (one) { if (loose.has(one.item) || !there_(one.item)) return; loose.add(one.item); gather(one.item, one.item, false, []).forEach(function (got) { const runs = runsOf(got[0]); if (runs.length) mover(got[0], runs, Math.max(1, got[0].matrixWorld.getMaxScaleOnAxis()), one.item, false, one.body ? one : null); }); });
    };
    const build = function* () {
      let P = new Float32Array(300000), many = 0, into = null, world = new Float32Array(0), green = null, tick = performance.now(); const near = new Int32Array(all).fill(-1), far = new Float32Array(all).fill(1e9), REACH = (FAR + 0.5) * (FAR + 0.5);      // for every cell: which spot of P is the nearest one, and how far it is, squared
      const lx = Math.ceil((o.x[1] - x0) / L) + 1, ly = Math.ceil((o.y[1] - y0) / L) + 1, lz = Math.ceil((o.z[1] - z0) / L) + 1, rest = function* (share) { if (performance.now() - tick < 40) return; yield [share, "light"]; tick = performance.now(); };      // for breath. The wait itself does not count: in a window that is covered it takes a tenth of a second each time
      const keep = function (c, d, x, y, z) { if (d >= far[c]) return; let p = near[c]; if (p < 0) { if (many + 3 > P.length) { const more = new Float32Array(P.length * 2); more.set(P); P = more; } p = near[c] = many; many += 3; } P[p] = x; P[p + 1] = y; P[p + 2] = z; far[c] = d; };
      /** One spot of a surface: the cell it lies in keeps the one nearest to its middle, and so do the three next to that on the side where the spot lies: of two sheets that lie closer together than
          the cells (a door of paper, a board) each is known on its own side. */
      const spot = function (x, y, z) {
        if (into) { into(x, y, z, 0); return; } const i = Math.floor((x - x0) / S + 0.5), j = Math.floor((y - y0) / S + 0.5), k = Math.floor((z - z0) / S + 0.5); if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return;
        const c = k * slab + i * row + j, dx = x - x0 - i * S, dy = y - y0 - j * S, dz = z - z0 - k * S, d = dx * dx + dy * dy + dz * dz, D = d + S * S; keep(c, d, x, y, z);
        if (dx > 0 ? i < nx - 1 : i) keep(dx > 0 ? c + row : c - row, D - 2 * S * Math.abs(dx), x, y, z); if (dy > 0 ? j < ny - 1 : j) keep(dy > 0 ? c + 1 : c - 1, D - 2 * S * Math.abs(dy), x, y, z); if (dz > 0 ? k < nz - 1 : k) keep(dz > 0 ? c + slab : c - slab, D - 2 * S * Math.abs(dz), x, y, z);
      };
      const leaf = function (x, y, z, much) { if (into) { into(x, y, z, much); return; } const i = Math.floor((x - x0) / L), j = Math.floor((y - y0) / L), k = Math.floor((z - z0) / L); if (i < 0 || j < 0 || k < 0 || i >= lx || j >= ly || k >= lz) return; if (!green) green = new Float32Array(lx * ly * lz); green[(k * lx + i) * ly + j] += much; };
      /** A triangle (a corner and the two sides from there) as spots that lie closer together than the cells; what is large is cut in four first, and what lies outside is left out. much: leaves, how much of a square metre; 0: firm. */
      const lay = function (ax, ay, az, ux, uy, uz, vx, vy, vz, much) {
        const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, wide = Math.max(uu, vv, (ux - vx) * (ux - vx) + (uy - vy) * (uy - vy) + (uz - vz) * (uz - vz)), gap = much ? L * 0.4 : GAP;
        if (wide < gap * gap) { const x = ax + (ux + vx) / 3, y = ay + (uy + vy) / 3, z = az + (uz + vz) / 3; if (much) leaf(x, y, z, much); else spot(x, y, z); return; }
        if (Math.max(ax, ax + ux, ax + vx) < o.x[0] || Math.min(ax, ax + ux, ax + vx) > o.x[1] || Math.max(ay, ay + uy, ay + vy) < o.y[0] || Math.min(ay, ay + uy, ay + vy) > o.y[1] || Math.max(az, az + uz, az + vz) < o.z[0] || Math.min(az, az + uz, az + vz) > o.z[1]) return;
        if (wide > 36) { const a = ux / 2, b = uy / 2, c = uz / 2, d = vx / 2, e = vy / 2, f = vz / 2, m = much / 4; lay(ax, ay, az, a, b, c, d, e, f, m); lay(ax + a, ay + b, az + c, a, b, c, d, e, f, m); lay(ax + d, ay + e, az + f, a, b, c, d, e, f, m); lay(ax + a + d, ay + b + e, az + c + f, -a, -b, -c, -d, -e, -f, m); return; }
        if (uu < wide) { if (vv === wide) lay(ax, ay, az, vx, vy, vz, ux, uy, uz, much); else lay(ax + ux, ay + uy, az + uz, vx - ux, vy - uy, vz - uz, -ux, -uy, -uz, much); return; }      // its longest side first: row by row beside that, so that a long thin one takes few
        const long = Math.sqrt(uu), px = uy * vz - uz * vy, py = uz * vx - ux * vz, pz = ux * vy - uy * vx, flat = Math.sqrt(px * px + py * py + pz * pz) / long, rows = Math.max(1, Math.ceil(flat / gap));
        if (much) { let sum = 0; for (let j = 0; j < rows; j++) sum += Math.ceil(long * (1 - (j + 0.5) / rows) / gap); for (let j = 0; j < rows; j++) { const r = (j + 0.5) / rows, n = Math.max(1, Math.ceil(long * (1 - r) / gap)); for (let i = 0; i < n; i++) { const q = (i + 0.5) / n * (1 - r); leaf(ax + ux * q + vx * r, ay + uy * q + vy * r, az + uz * q + vz * r, much / sum); } } return; }
        for (let j = 0, last = flat < gap / 2 ? 0 : rows; j <= last; j++) { const r = j / rows, n = Math.max(1, Math.ceil(long * (1 - r) / gap)); for (let i = 0; i <= n; i++) { const q = i / n * (1 - r); spot(ax + ux * q + vx * r, ay + uy * q + vy * r, az + uz * q + vz * r); } }
      };
      /** Every triangle of a mesh, laid where the matrix e puts it. */
      const each = function (s, runs, e, scale) {
        const A = s.at, ix = s.index, long = s.long; if (world.length < A.length) world = new Float32Array(A.length * 2); const w = world;
        sliced(A.length / 3, function (from, to) { for (let i = from * 3; i < to * 3; i += 3) { const x = A[i], y = A[i + 1], z = A[i + 2]; w[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; w[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; w[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; } });
        for (let r = 0; r < runs.length; r++) {
          const cut = runs[r][3] === LEAVES, sheet = runs[r][2].side === THREE.DoubleSide, least = (sheet ? SHEET : LEAST) / scale, half = sheet && !cut ? 0.5 : 0.25, first = runs[r][0]; sliced(runs[r][1] - first, function (from, to) { for (let f = from + first, last = to + first; f < last; f++) {
            const a = ix[f * 3] * 3, b = ix[f * 3 + 1] * 3, c = ix[f * 3 + 2] * 3, x = w[a], y = w[a + 1], z = w[a + 2], ux = w[b] - x, uy = w[b + 1] - y, uz = w[b + 2] - z, vx = w[c] - x, vy = w[c + 1] - y, vz = w[c + 2] - z, lost = cut || long[f] < least;
            if (lost || sheet && long[f] < least * 1.25) { const px = uy * vz - uz * vy, py = uz * vx - ux * vz, pz = ux * vy - uy * vx, much = Math.sqrt(px * px + py * py + pz * pz) * half; if (much > 1e-9) lay(x, y, z, ux, uy, uz, vx, vy, vz, much); }      // a large leaf is both
            if (!lost) lay(x, y, z, ux, uy, uz, vx, vy, vz, 0);
          } });
        }
      };
      /** Many of the same thing need few spots each: → { firm: [x, y, z, …], leaves: [x, y, z, how much, …] }, as it is made, for things about `scale` large */
      const few = function (s, runs, scale) {
        const firm = [], leaves = [], seen = new Map(), by = GAP * 0.9, wide = L * 0.7, e = own.makeScale(scale, scale, scale).elements.slice();
        into = function (x, y, z, much) { const d = much ? wide : by, key = (Math.round(x / d) * 4194304 + Math.round(y / d) * 2048 + Math.round(z / d)) * 2 + (much ? 1 : 0), had = seen.get(key); if (had === undefined) { seen.set(key, leaves.length); if (much) leaves.push(x / scale, y / scale, z / scale, much); else firm.push(x / scale, y / scale, z / scale); } else if (much) leaves[had + 3] += much; };
        each(s, runs, e, scale); into = null; return { firm: firm, leaves: leaves };
      };
      const lie = function (part, s, runs, need, sheet) {
        const count = part.isInstancedMesh ? part.count : 1, sets = new Map(), cx = (s.low[0] + s.high[0]) / 2, cy = (s.low[1] + s.high[1]) / 2, cz = (s.low[2] + s.high[2]) / 2, half = s.whole * 0.87; for (let i = 0; i < count; i++) {
          m4.copy(part.matrixWorld); if (part.isInstancedMesh) { part.getMatrixAt(i, own); m4.multiply(own); } const e = m4.elements, scale = m4.getMaxScaleOnAxis(); if (!(scale > 1e-4) || !Number.isFinite(e[12] + e[13] + e[14])) continue;
          const x = e[0] * cx + e[4] * cy + e[8] * cz + e[12], y = e[1] * cx + e[5] * cy + e[9] * cz + e[13], z = e[2] * cx + e[6] * cy + e[10] * cz + e[14], far_ = half * scale; if (x + far_ < o.x[0] || x - far_ > o.x[1] || y + far_ < o.y[0] || y - far_ > o.y[1] || z + far_ < o.z[0] || z - far_ > o.z[1]) continue;
          pieces(s, need, sheet); if (count < 4) { each(s, runs, e, scale); continue; }
          const step = Math.round(Math.log2(scale) * 2); let set = sets.get(step); if (!set) { sets.set(step, set = few(s, runs, Math.pow(2, step / 2 + 0.25))); }
          const F = set.firm, G = set.leaves; for (let q = 0; q < F.length; q += 3) spot(e[0] * F[q] + e[4] * F[q + 1] + e[8] * F[q + 2] + e[12], e[1] * F[q] + e[5] * F[q + 1] + e[9] * F[q + 2] + e[13], e[2] * F[q] + e[6] * F[q + 1] + e[10] * F[q + 2] + e[14]);
          for (let q = 0; q < G.length; q += 4) leaf(e[0] * G[q] + e[4] * G[q + 1] + e[8] * G[q + 2] + e[12], e[1] * G[q] + e[5] * G[q + 1] + e[9] * G[q + 2] + e[13], e[2] * G[q] + e[6] * G[q + 1] + e[10] * G[q + 2] + e[14], G[q + 3]);
        }
      };
      root.updateMatrixWorld(true); const parts = gather(root, false, false, []);
      if (o.nudge) {                                              // what goes round or to and fro by itself is no part of the place: its first spot must not stay in the way for good
        const before = parts.map(function (one) { const part = one[0]; return [Float64Array.from(part.matrixWorld.elements), part.isInstancedMesh ? part.instanceMatrix.array.slice(0, 6400) : null]; }), ball = new THREE.Vector3();
        const far = function (a, b, r, i) { let most = 0, t = 0; for (let k = 0; k < 9; k += 4) most = Math.max(most, Math.hypot(a[i + k] - b[i + k], a[i + k + 1] - b[i + k + 1], a[i + k + 2] - b[i + k + 2])); for (let k = 12; k < 15; k++) { const d = a[i + k] - b[i + k] + (a[i + k - 12] - b[i + k - 12]) * ball.x + (a[i + k - 8] - b[i + k - 8]) * ball.y + (a[i + k - 4] - b[i + k - 4]) * ball.z; t += d * d; } return Math.sqrt(t) + most * r; };
        o.nudge(); root.updateMatrixWorld(true); parts.forEach(function (one, n) {
          const part = one[0], g = part.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); ball.copy(g.boundingSphere.center); const r = g.boundingSphere.radius; let most = far(part.matrixWorld.elements, before[n][0], r, 0);
          if (before[n][1]) { const a = part.instanceMatrix.array, b = before[n][1], scale = part.matrixWorld.getMaxScaleOnAxis(); ball.copy(g.boundingSphere.center); for (let i = 0; i < b.length && i / 16 < part.count; i += 16) most = Math.max(most, far(a, b, r, i) * scale); } if (most > 0.15) one[1] = true;
        });
      }
      const fits = new Map(); for (let n = 0; n < parts.length; n++) {
        const part = parts[n][0], g = part.geometry, runs = runsOf(part); if (!runs.length) continue;
        const many_ = part.isInstancedMesh, scale = part.matrixWorld.getMaxScaleOnAxis(), pushed = parts[n][1]; if (parts[n][2] || scale < 0.05) { const m = mover(part, runs, Math.max(1, scale), pushed || true, true, null); if (!(m.fit = fit(m))) movers.pop(); yield* rest(0.88); continue; }      // it is hidden, or as good as nothing: it stands nowhere yet
        const s = shape(g); if (s.whole * scale >= LEAST || many_) { const m = mover(part, runs, scale, pushed, false, null); if (pushed) { const had = fits.get(g); if (had && Math.abs(had.scale - scale) < 1e-3 * scale && had.look === part.material) m.fit = had.fit; else { m.fit = fit(m); fits.set(g, { scale: scale, look: part.material, fit: m.fit }); } } }
        if (!pushed && !(many_ && part.instanceMatrix.usage === THREE.DynamicDrawUsage)) { const sheet = runs.some(function (r) { return r[2].side === THREE.DoubleSide; }); lie(part, s, runs, many_ ? Infinity : (sheet ? SHEET * 1.25 : LEAST) / Math.max(scale, 1e-6), sheet); }      // what is loose is asked where it is
        yield* rest(0.88);
      }
      shapes.clear();
      /** From cell to cell through a grid, wherever it is free, from where `begin` says: seen becomes 1. The outermost cells count as seen from the start (2), so nobody ever leaves the grid. todo: room for as many numbers as there are cells */
      const flood = function (seen, todo, a, b, c, free, begin) {
        for (let k = 0; k < c; k++) for (let i = 0; i < a; i++) { const at = (k * a + i) * b; if (!i || !k || i === a - 1 || k === c - 1) seen.fill(2, at, at + b); else seen[at + b - 1] = 2; }
        const wide = a * b, sides = [b, -b, wide, -wide]; let end = 0; const go = function (at) { if (!seen[at] && free(at)) { seen[at] = 1; todo[end++] = at; } };
        const some = function () { for (let n = 0; end && n < 512; n++) {      // a whole column at a time, and beside it only where another one begins
          let low = todo[--end], high = low; while (!seen[low - 1] && free(low - 1)) seen[--low] = 1; while (!seen[high + 1] && free(high + 1)) seen[++high] = 1;
          for (let q = 0; q < 4; q++) for (let at = low + sides[q], last = high + sides[q], on = false; at <= last; at++) { const is = !seen[at] && free(at); if (is && !on) { seen[at] = 1; todo[end++] = at; } on = is; }
        } }; begin(go); while (end) some();
      };
      // Leaves that hang densely are a body: there is something of them in the cell itself or on two sides of it, and enough round about.
      const crowns = function () {
        const mine = green, up = ly * lx, most = mine.length, sum = function (list, by) { const next = new Float32Array(most); sliced(most - by * 2, function (from, to) { for (let c = from + by; c < to + by; c++) next[c] = list[c - by] + list[c] + list[c + by]; }); return next; }, sums = sum(sum(sum(mine, 1), ly), up), body = new Uint8Array(most), open = new Uint8Array(most), todo = new Int32Array(most), sides = [1, -1, ly, -ly, up, -up];
        sliced(most - up * 2, function (from, to) { for (let c = from + up; c < to + up; c++) if (sums[c] >= DENSE) { let by = mine[c] > 0.012 ? 2 : 0; for (let q = 0; by < 2 && q < 6; q++) if (mine[c + sides[q]] > 0.012) by++; if (by > 1) body[c] = 1; } });
        const alone = function (c) { let n = 0, end = 1; todo[0] = c; open[c] = 1; while (n < end) { const at = todo[n++]; for (let q = 0; q < 6; q++) { const d = at + sides[q]; if (body[d] && !open[d]) { open[d] = 1; todo[end++] = d; } } } if (end < 4) while (end) body[todo[--end]] = 0; }; sliced(most, function (from, to) { for (let c = from; c < to; c++) if (body[c] && !open[c]) alone(c); });      // a single pot of flowers is none
        open.fill(0); flood(open, todo, lx, ly, lz, function (c) { return !body[c]; }, function (go) { for (let k = 1; k < lz - 1; k++) for (let i = 1; i < lx - 1; i++) { const c = (k * lx + i) * ly; go(c + ly - 2); if (i === 1 || k === 1 || i === lx - 2 || k === lz - 2) for (let j = 0; j < ly - 1; j++) go(c + j); } });
        sliced(most, function (from, to) { for (let c = from; c < to; c++) if (!open[c]) body[c] = 1; });      // what they enclose belongs to them
        const skin = function (k) { for (let i = 0, c = k * up; i < lx; i++) for (let j = 0; j < ly; j++, c++) if (body[c] && !(body[c + 1] && body[c - 1] && body[c + ly] && body[c - ly] && body[c + up] && body[c - up])) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let d = 0; d < 3; d++) spot(x0 + (i + a / 2) * L, y0 + (j + b / 2) * L, z0 + (k + d / 2) * L); }; for (let k = 0; k < lz; k++) skin(k);
      };
      if (green) { crowns(); yield* rest(0.88); }
      /** From cell to cell the nearest spot is passed on: once through one slice of the grid, i and j from one end to the other. */
      const pass = function (k, back, di, dj) {
        const p = P, z = z0 + k * S; for (let i = di > 0 ? 0 : nx - 1; i >= 0 && i < nx; i += di) {
          const x = x0 + i * S, side = i - di >= 0 && i - di < nx ? -di * row : 0; let before = -1; for (let n = 0, j = dj > 0 ? 0 : ny - 1, c = k * slab + i * row + j; n < ny; n++, j += dj, c += dj) {
            const mine = near[c]; let had = far[c]; if (had < 0.03) { before = mine; continue; } let best = mine; const a = back ? near[c + back] : -1, b = side ? near[c + side] : -1; if (a < 0 && b < 0 && before < 0) { before = mine; continue; } const y = y0 + j * S;
            if (a >= 0 && a !== best) { const dx = p[a] - x, dy = p[a + 1] - y, dz = p[a + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < had) { had = d; best = a; } }
            if (b >= 0 && b !== best && b !== a) { const dx = p[b] - x, dy = p[b + 1] - y, dz = p[b + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < had) { had = d; best = b; } }
            if (before >= 0 && before !== best && before !== a && before !== b) { const dx = p[before] - x, dy = p[before + 1] - y, dz = p[before + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < had) { had = d; best = before; } }
            if (best !== mine) { if (had < REACH) { near[c] = best; far[c] = had; before = best; } else before = mine; } else before = mine;
          }
        }
      };
      for (let round = 0; round < 2; round++) for (let n = 0; n < nz; n++) { const k = round ? nz - 1 - n : n, back = n ? round ? slab : -slab : 0, dj = round ? -1 : 1; pass(k, back, 1, dj); pass(k, 0, -1, -dj); yield* rest(0.89); }
      const room = new Uint8Array(all), slice = function (k) { for (let i = 0, c = k * slab; i < nx; i++) { const x = x0 + i * S, z = z0 + k * S, most = Math.min(FAR, o.lid ? o.lid(x, z) : FAR), top_ = o.roof ? o.roof(x, z) : 1e9; for (let j = 0; j < ny; j++, c++) { const d = far[c], much = Math.min(d < 9 ? Math.sqrt(d) : FAR, most, top_ - y0 - j * S); room[c] = much > 0 ? much * 100 : 0; } } };
      for (let k = 0; k < nz; k++) slice(k); yield* rest(0.89);
      // What cannot be reached from the open is the inside of something.
      if (o.free) {
        const open = new Uint8Array(all); flood(open, near, nx, ny, nz, function (c) { return room[c] >= 24; }, function (go) { o.free.forEach(function (p) { const i = Math.round((p[0] - x0) / S), j = Math.round((p[1] - y0) / S), k = Math.round((p[2] - z0) / S); for (let a = -1; a < 2; a++) for (let b = -1; b < 4; b++) for (let d = -1; d < 2; d++) if (i + a >= 0 && i + a < nx && j + b >= 0 && j + b < ny && k + d >= 0 && k + d < nz) go((k + d) * slab + (i + a) * row + j + b); }); });
        const shut = function (k) { for (let i = 0, c = k * slab; i < nx; i++) { const in_ = (k ? k < nz - 1 ? 0 : -slab : slab) + (i ? i < nx - 1 ? 0 : -row : row); for (let j = 0; j < ny; j++, c++) if (room[c] >= 24 && open[c + in_ - (j === ny - 1 ? 1 : 0)] !== 1) room[c] = 0; } }; for (let k = 0; k < nz; k++) shut(k);
      }
      return room;
    };
    const room = yield* build();
    let shut = false; const close = [], air = { top: o.y[1],
      still: function (x, y, z) {                                 // between the middles of eight cells; outside of the grid it counts as at its edge, less how far outside
        let u = (x - x0) / S, v = (y - y0) / S, w = (z - z0) / S, out = 0; if (u < 0) { out -= u; u = 0; } else if (u > nx - 1.001) { out += u - nx + 1.001; u = nx - 1.001; } if (w < 0) { out -= w; w = 0; } else if (w > nz - 1.001) { out += w - nz + 1.001; w = nz - 1.001; } if (v < 0) { out -= v; v = 0; } else if (v > ny - 1.001) v = ny - 1.001;
        const i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), a = u - i, b = v - j, d = w - k, c = k * slab + i * row + j, near_ = (room[c] * (1 - b) + room[c + 1] * b) * (1 - a) + (room[c + row] * (1 - b) + room[c + row + 1] * b) * a, far_ = (room[c + slab] * (1 - b) + room[c + slab + 1] * b) * (1 - a) + (room[c + slab + row] * (1 - b) + room[c + slab + row + 1] * b) * a;
        return Math.max(0, (near_ * (1 - d) + far_ * d) / 100 - out * S);
      },
      at: function (x, y, z) {
        let far = air.still(x, y, z); if (o.more) far = Math.min(far, o.more(x, y, z)); for (let n = 0; n < close.length; n++) {
          const b = close[n], e = b.back, q = b.fit, X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
          for (let k = 0; k < q.length; k += 6) { const u = Math.max(0, Math.abs(X - q[k]) - q[k + 3]) * b.sx, v = Math.max(0, Math.abs(Y - q[k + 1]) - q[k + 4]) * b.sy, w = Math.max(0, Math.abs(Z - q[k + 2]) - q[k + 5]) * b.sz, d = Math.max(0, Math.sqrt(u * u + v * v + w * w) - 0.12); if (d >= far) { if (!k) break; } else if (k || q.length === 6) far = d; }
        } return far;                                             // a little less than there is beside what moves: it comes nearer by itself
      },
      reach: function (ax, ay, az, bx, by, bz, r) {
        const dx = bx - ax, dy = by - ay, dz = bz - az, long = Math.sqrt(dx * dx + dy * dy + dz * dz); if (!(long > 1e-6)) return 1;      // also if somebody asks with a number that is none: the loop below would never end
        for (let s = 0; ;) { const t = s / long, need = Math.min(r, 0.16 + s * 0.28), room_ = air.at(ax + dx * t, ay + dy * t, az + dz * t) - need; if (!(room_ >= 0)) return t; if (s >= long) return 1; s = Math.min(long, s + Math.max(0.12, room_ * 0.9)); }
      },
      look: function (x, z, at) {
        let busy = false; close.length = 0; sort(); for (let n = 0; n < movers.length; n++) {
          const m = movers[n], part = m.part, e = part.matrixWorld.elements, version = part.isInstancedMesh ? part.instanceMatrix.version : 0, many_ = part.isInstancedMesh && part.instanceMatrix.usage === THREE.DynamicDrawUsage;
          if (m.asleep) { if (busy || !shows(part)) continue; m.asleep = false; } if (m.flies) { const v = m.flies.body.velocity; if (v.x * v.x + v.y * v.y + v.z * v.z > 6) continue; m.flies = null; }
          if (!m.boxes) { let same = !m.pushed && !many_ && version === m.version; for (let k = 0; same && k < 16; k++) if (Math.abs(e[k] - m.last[k]) > 1e-4) same = false; if (same || busy) continue; busy = m.faces > 500; if (!m.fit) { m.fit = fit(m); shapes.clear(); } m.runs = null; if (!m.fit) { movers.splice(n--, 1); continue; } m.boxes = []; m.stale = true; }      // it stood still until now; one a picture, so that nobody notices
          for (let k = 0; !m.stale && k < 16; k++) if (Math.abs(e[k] - m.last[k]) > 1e-4) m.stale = true; if (version !== m.version) m.stale = true;
          if (m.stale) { m.stale = false; m.version = version; m.last.set(e); const q = m.fit, count = part.isInstancedMesh ? Math.min(400, part.count) : 1; for (let i = 0; i < count; i++) {
            m4.copy(part.matrixWorld); if (part.isInstancedMesh) { part.getMatrixAt(i, own); m4.multiply(own); } const a = m4.elements, b = m.boxes[i] || (m.boxes[i] = { back: new Float64Array(16), fit: q, sx: 0, sy: 0, sz: 0, x: 0, y: 0, z: 0, r: 0 });
            b.sx = Math.hypot(a[0], a[1], a[2]); b.sy = Math.hypot(a[4], a[5], a[6]); b.sz = Math.hypot(a[8], a[9], a[10]); b.r = Math.hypot(q[3] * b.sx, q[4] * b.sy, q[5] * b.sz); if (Math.max(q[3] * b.sx, q[4] * b.sy, q[5] * b.sz) * 2 < LEAST || !Number.isFinite(a[12]) || !(b.sx * b.sy * b.sz > 1e-12)) { b.r = 0; continue; }
            b.x = a[0] * q[0] + a[4] * q[1] + a[8] * q[2] + a[12]; b.y = a[1] * q[0] + a[5] * q[1] + a[9] * q[2] + a[13]; b.z = a[2] * q[0] + a[6] * q[1] + a[10] * q[2] + a[14]; own.copy(m4).invert(); b.back.set(own.elements);
          } m.boxes.length = count; }
          if (!shows(part)) continue;
          for (let i = 0; i < m.boxes.length; i++) { const b = m.boxes[i]; if (b.r && (Math.hypot(b.x - x, b.z - z) < b.r + 11 || at && Math.hypot(b.x - at[0], b.z - at[2]) < b.r + 4)) close.push(b); }
        }
      },
      way: function (a, b, most, inside) {
        if (air.reach(a[0], a[1], a[2], b[0], b[1], b[2], 0.4) === 1) return [a, b]; const tight = function (back, r) { const line = [a]; for (let n = 0; n < back.length - 1;) { let m = back.length - 1; while (m > n + 1 && air.reach(back[n][0], back[n][1], back[n][2], back[m][0], back[m][1], back[m][2], r) < 1) m--; line.push(back[m]); n = m; } return line; };
        const N = 3, mx = Math.floor((nx - 1) / N) + 1, my = Math.floor((ny - 1) / N) + 1, mz = Math.floor((nz - 1) / N) + 1, cost = new Float32Array(mx * my * mz).fill(1e9), from = new Int32Array(cost.length).fill(-1), done = new Uint8Array(cost.length), heap = [], spot_ = function (n) { const j = n % my, i = (n - j) / my % mx; return [x0 + i * N * S, y0 + j * N * S, z0 + Math.floor(n / my / mx) * N * S]; };
        const push = function (n, w) { let c = heap.length; heap.push([w, n]); while (c) { const up = c - 1 >> 1; if (heap[up][0] <= heap[c][0]) break; const t = heap[up]; heap[up] = heap[c]; heap[c] = t; c = up; } }, pop = function () { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { let d = c * 2 + 1; if (d >= heap.length) break; if (d + 1 < heap.length && heap[d + 1][0] < heap[d][0]) d++; if (heap[c][0] <= heap[d][0]) break; const t = heap[d]; heap[d] = heap[c]; heap[c] = t; c = d; } } return top; };
        const about = function (p, tell) { const i = Math.round((p[0] - x0) / S / N), j = Math.round((p[1] - y0) / S / N), k = Math.round((p[2] - z0) / S / N); for (let d = -1; d < 2; d++) for (let e = -1; e < 2; e++) for (let f = -1; f < 2; f++) { const u = i + d, v = j + e, w = k + f; if (u >= 0 && v >= 0 && w >= 0 && u < mx && v < my && w < mz) tell((w * mx + u) * my + v); } }, goal = new Set();
        about(b, function (n) { const p = spot_(n); if (air.reach(b[0], b[1], b[2], p[0], p[1], p[2], 0.35) === 1) goal.add(n); }); about(a, function (n) { const p = spot_(n); if (air.reach(a[0], a[1], a[2], p[0], p[1], p[2], 0.35) === 1) { cost[n] = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]); push(n, cost[n] + Math.hypot(p[0] - b[0], p[1] - b[1], p[2] - b[2])); } }); let end = -1, many = goal.size ? 0 : Infinity;
        while (heap.length && many < (most || 1e9)) { const n = pop()[1]; if (done[n]) continue; done[n] = 1; if (goal.has(n)) { end = n; break; } many++; const p = spot_(n); about(p, function (q) { if (done[q]) return; const t = spot_(q), room_ = air.still(t[0], t[1], t[2]); if (room_ < 0.35) return; const w = cost[n] + Math.hypot(t[0] - p[0], t[1] - p[1], t[2] - p[2]) * (1 + 0.8 * Math.max(0, 1 - room_)); if (w >= cost[q] || air.reach(p[0], p[1], p[2], t[0], t[1], t[2], 0.3) < 1) return; cost[q] = w; from[q] = n; push(q, w + Math.hypot(t[0] - b[0], t[1] - b[1], t[2] - b[2])); }); }
        if (end >= 0) { const back = [b]; for (let n = end; n >= 0; n = from[n]) back.push(spot_(n)); back.push(a); return tight(back.reverse(), 0.4); } shut = many > 300; if (inside || shut) return null;      // it is in the open, and the other end is not
        // It is in a nook so narrow that the wide steps above find no way out: from cell to cell, to where they do.
        const came = new Map(), todo = [], step = function (c, d) { if (room[d] >= 31 && !came.has(d)) { came.set(d, c); todo.push(d); } }, i = Math.round((a[0] - x0) / S), j = Math.round((a[1] - y0) / S), k = Math.round((a[2] - z0) / S); let last = null;
        for (let d = -1; d < 2; d++) for (let e = -1; e < 2; e++) for (let f = -1; f < 2; f++) step(-1, (k + f) * slab + (i + d) * row + j + e);
        for (let n = 0, tries = 0; n < todo.length && n < 9000 && tries < 6; n++) {
          const c = todo[n], put = function (c) { const h = c % ny; return [x0 + (c - h) / ny % nx * S, y0 + h * S, z0 + Math.floor(c / slab) * S]; }, p = put(c); if (room[c] >= 50 && (!last || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 0.8)) { tries++; last = p; const rest = air.way(p, b, most, true); if (rest) { const back = []; for (let q = c; q >= 0; q = came.get(q)) back.push(put(q)); back.push(a); return tight(back.reverse(), 0.31).concat(rest.slice(1)); } if (shut) return null; }
          step(c, c + 1); step(c, c - 1); step(c, c + row); step(c, c - row); step(c, c + slab); step(c, c - slab);
        } return null;
      } };
    return air;
  };
  /** The last word on where a camera is: it goes where it is wished to be, but never through anything. Something in its way holds it, it glides along its side, and once the way is free it
      finds back softly. If a wall has come between it and what it follows, it comes round the end of the wall on the way that was driven there; and if it would lose sight of it at the wished place
      at once again, it does not go back and forth: it stays nearer, beside or above it, until that place has been good for a second.
      step(dt, hub, aim)  after the camera was put where it is wished to be: hub: [x, y, z] of what it follows, a little above it (or null: it follows nothing); aim: 0 to 1, how much it may
                          turn to that when it is held aside; rather: [x, y, z], where it is wished to be, if that is not where it was put to look the right way
      begin()             the next picture is a new one, not the next step of a way; clear(x, y, z): is the way from where the camera is to there free?
      lane(from, to, hub) the camera comes from far away: its way there round everything; along(lane, to, share, at): where on it, to: where it ends by now */
  P3.Guard = function (THREE, camera, air) {
    const HARD = 0.31, SOFT = 0.5, BODY = 1.25, TURN = 1.1, FAST = 6.5, c = [0, 0, 0], off = [0, 0, 0], lag = [0, 0, 0], pace = [0, 0, 0], g = [0, 0, 0], p = [0, 0, 0], to = [0, 0, 0], was = [0, 0, 0], hub_ = [0, 0, 0], seen = [0, 0, 0], spare = [0, 0, 0], goal = [0, 0, 0], before = [0, 0, 0], still = [0, 0, 0];
    const see = new THREE.Vector3(), from_ = new THREE.Vector3(), turn = { by: 0, pace: 0 }, tip = { by: 0, pace: 0 };
    let there = false, trail = [], route = null, lost = 0, pull = 0, stuck = 0, wait = 0, astray = 0, held_ = 0, buried = 0, good = 0, saved = false, aside = null, rise_ = null, down_ = 0, facing = null, wide = 0, thick = BODY;
    const near = function (x, y, z) { return Math.hypot(x - hub_[0], y - hub_[1] + 0.4, z - hub_[2]) - thick; };      // how far it is from what drives there
    /** How much room there is for it: what it follows counts like a wall. */
    const room = function (x, y, z) { return Math.min(air.at(x, y, z), Math.max(0, near(x, y, z) + HARD)); };
    /** Where it leads away from what is near, into g; → how sure that is (0 to 1). */
    const slope = function (x, y, z) { const h = 0.12; g[0] = room(x + h, y, z) - room(x - h, y, z); g[1] = room(x, y + h, z) - room(x, y - h, z); g[2] = room(x, y, z + h) - room(x, y, z - h); if (near(x, y, z) < 0.3) g[1] += 0.1; const long = Math.hypot(g[0], g[1], g[2]); if (long > 1e-5) { g[0] /= long; g[1] /= long; g[2] /= long; } return Math.min(1, long / 0.24); };
    const push = function (by) { p[0] += g[0] * by; p[1] += g[1] * by; p[2] += g[2] * by; return room(p[0], p[1], p[2]); };
    const swerve = function (s, goal, most, dt) { const k = 9, wish = Math.max(-most, Math.min(most, (goal - s.by) * 4.5)); s.pace += (wish - s.pace) * (1 - Math.exp(-k * dt)); s.by += s.pace * dt; };
    /** From where it is towards a spot, in small steps, never nearer to anything than HARD (and where something moves over it, or what it follows, it does not give way through a wall or the floor), on a way that was looked for (tight) a little nearer; and never so far round a corner that the straight line from picture to picture leads through it. */
    const travel = function (x, y, z, dt, tight) {
      const steps = Math.max(1, Math.min(60, Math.ceil(Math.hypot(x - c[0], y - c[1], z - c[2]) / 0.12))), soft = 1 - Math.exp(-dt * 9 / steps), a = c[0], b = c[1], d = c[2], hard = tight || HARD;
      for (let n = 0; n < steps; n++) {
        const left = 1 / (steps - n), here = room(c[0], c[1], c[2]), firm = air.still(c[0], c[1], c[2]); p[0] = c[0] + (x - c[0]) * left; p[1] = c[1] + (y - c[1]) * left; p[2] = c[2] + (z - c[2]) * left;
        let free = room(p[0], p[1], p[2]); if (free < SOFT) { const steep = slope(p[0], p[1], p[2]); free = push((SOFT - free) * soft * steep); }
        for (let k = 0; k < 4 && free < hard; k++) { slope(p[0], p[1], p[2]); free = push(Math.min(here < hard ? 0.03 : 0.3, hard - free + 0.012)); }
        const now = free < hard ? air.still(p[0], p[1], p[2]) : hard; if (now < hard && now < firm - 0.001 || free < hard && free <= here || Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 0.3 || n > 1 && air.reach(a, b, d, p[0], p[1], p[2], 0.22) < 1) break; c[0] = p[0]; c[1] = p[1]; c[2] = p[2];
      }
    };
    const sees = function (x, y, z) { return air.reach(hub_[0], hub_[1], hub_[2], x, y, z, 0.2) === 1; };
    /** The spot seen from what it follows in a direction (turned from the wished one, and how steeply up), as far as it is open there, into goal; → how far that is. dt: it is there already: it comes nearer or goes further softly, and goes round no faster than a hand turns the view (the wished place may lie right above). */
    const spot = function (one, w, dt) { const wx = w.x - hub_[0], wz = w.z - hub_[2], way = Math.atan2(wx, wz), most = 2.5 * dt * Math.min(1, Math.hypot(wx, wz)); if (dt) one.way += Math.max(-most, Math.min(most, Math.atan2(Math.sin(way - one.way), Math.cos(way - one.way)))); else one.way = way; const a = one.way + one.turn, up = Math.sin(one.up), flat = Math.cos(one.up), x = Math.sin(a) * flat, z = Math.cos(a) * flat, far = air.reach(hub_[0], hub_[1], hub_[2], hub_[0] + x * one.far, hub_[1] + up * one.far, hub_[2] + z * one.far, 0.42) * one.far; if (dt) P3.settle(one, "now", far, 2.4, dt); else { one.now = far; one.now_ = 0; } goal[0] = hub_[0] + x * one.now; goal[1] = hub_[1] + up * one.now; goal[2] = hub_[2] + z * one.now; return far; };
    /** Another place than the wished one, from where one sees what it follows; as near to the wished one, and to where the camera is, as there is one. → { turn, up, far } or null */
    const other = function (w, now) {
      const long = Math.hypot(w.x - hub_[0], w.y - hub_[1], w.z - hub_[2]), up = Math.asin(Math.max(-1, Math.min(1, (w.y - hub_[1]) / Math.max(long, 1e-6)))), far = Math.max(2.6, Math.min(6, long)); let best = null, least = 9;
      [up, 0.05, 0.3, 0.6, 0.95, 1.3].forEach(function (steep) { [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.2, -2.2, 3.1].forEach(function (by) {
        const one = { turn: by, up: Math.max(0.05, steep), far: far }, much = spot(one, w); if (much < 1.7) return; const cost = 0.5 * Math.max(0, Math.min(4.2, far) - much) + 0.8 * Math.abs(by) + 0.5 * Math.abs(steep - up) + (now ? 0.12 * Math.hypot(goal[0] - c[0], goal[1] - c[1], goal[2] - c[2]) : 0); if (cost < least) { least = cost; best = one; }
      }); }); return best;
    };
    /** The next picture is a new one: as near to the wished place as one can see what it follows. */
    const land = function (w) {
      const h = hub_, long = Math.hypot(w.x - h[0], w.y - h[1], w.z - h[2]); let t = air.reach(h[0], h[1], h[2], w.x, w.y, w.z, SOFT); aside = null; if (t * long < 1.7 && long > 1.7 && (aside = other(w, false))) { spot(aside, w); c[0] = goal[0]; c[1] = goal[1]; c[2] = goal[2]; return; }
      if (air.at(h[0], h[1], h[2]) < 0.2) for (t = 0.2; t < 1 && air.at(h[0] + (w.x - h[0]) * t, h[1] + (w.y - h[1]) * t, h[2] + (w.z - h[2]) * t) < HARD;) t += 0.05; t = Math.max(0.05, t); c[0] = h[0] + (w.x - h[0]) * t; c[1] = h[1] + (w.y - h[1]) * t; c[2] = h[2] + (w.z - h[2]) * t;      // what it follows is under something: as near as there is room again, or else above it
      if (air.at(c[0], c[1], c[2]) < 0.2) for (let rise = 0; rise < 12; rise += 0.2) if (air.at(h[0], h[1] + rise, h[2]) > SOFT) { c[0] = h[0]; c[1] = h[1] + rise; c[2] = h[2]; break; }
    };
    /** A spot of the way that was driven, as high above it as there is room, up to the height the camera would like: nobody is pulled along over the floor. */
    const above = function (at, high) { const most = Math.max(0, Math.min(3.5, high - at[1])), up = most ? Math.max(0, air.reach(at[0], at[1], at[2], at[0], at[1] + most, at[2], 0.42) * most) : 0; return [at[0], at[1] + up, at[2]]; };
    const guard = { air: air, off: off,
      begin: function () { there = false; trail = []; }, clear: function (x, y, z) { const w = camera.position; return air.reach(w.x, w.y, w.z, x, y, z, SOFT) === 1; },
      lane: function (from, end, hub) {
        const a = [from[0], from[1], from[2]], b = [end.x, end.y, end.z], line = air.way(a, b) || [a, b]; for (let k = 0; k < 3; k++) { c[k] = before[k] = still[k] = a[k]; was[k] = seen[k] = hub[k]; off[k] = lag[k] = pace[k] = 0; } trail = line.slice(1).concat([hub.slice()]); saved = false; lost = pull = stuck = wait = astray = good = turn.by = turn.pace = tip.by = tip.pace = 0; route = aside = facing = rise_ = null; there = true;
        for (let round = 0; round < 3; round++) for (let n = line.length - 2; n > 0; n--) { const p = line[n], q = line[n - 1], r = line[n + 1], u = [0, 1, 2].map(function (k) { return p[k] + (q[k] - p[k]) * 0.28; }), v = [0, 1, 2].map(function (k) { return p[k] + (r[k] - p[k]) * 0.28; }); line.splice(n, 1, u, v); }      // corners are rounded
        return line;
      },
      along: function (line, end, share, at) {
        let long = 0; const n = line.length, far = []; for (let i = 1; i < n; i++) { const q = i === n - 1 ? [end.x, end.y, end.z] : line[i], p = line[i - 1]; far.push(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])); long += far[i - 1]; }
        let s = share * long, i = 0; while (i < n - 2 && s > far[i]) s -= far[i++]; const p = line[i], q = i === n - 2 ? [end.x, end.y, end.z] : line[i + 1], t = far[i] ? Math.min(1, s / far[i]) : 1; at.set(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t);
      },
      step: function (dt, hub, aim, rather) {
        const w = camera.position; from_.copy(w); if (rather) w.set(rather[0], rather[1], rather[2]); if (!hub) { spare[0] = w.x; spare[1] = -99; spare[2] = w.z; hub = spare; } const alone = hub === spare; hub_[0] = hub[0]; hub_[1] = hub[1]; hub_[2] = hub[2]; air.look(hub[0], hub[2], c); const hop = there === false || !alone && (Math.hypot(hub[0] - was[0], hub[2] - was[2]) > 1.5 || wide > 0.2 && air.at(c[0], c[1], c[2]) < 0.02);      // the last: something large that was pushed falls on it in this very picture
        goal[0] = w.x; goal[1] = w.y; goal[2] = w.z; const rise = w.y - hub[1], leap = hop || alone || rise_ === null || Math.abs(rise - rise_) < 0.25 ? 0 : rise - rise_; rise_ = alone ? null : rise;
        if (hop && alone) { let rise = 0; while (Math.abs(rise) < 12 && (w.y + rise < 1.5 && rise < 0 || air.at(w.x, w.y + rise, w.z) < HARD)) rise = rise < 0 ? -rise : -rise - 0.2; if (Math.abs(rise) >= 12) return; c[0] = w.x; c[1] = w.y + rise; c[2] = w.z; pace[0] = pace[1] = pace[2] = 0; there = true; travel(c[0], c[1], c[2], dt); }      // it begins in something: just below or above that
        else if (hop) { land(w); if (!aside) { goal[0] = w.x; goal[1] = w.y; goal[2] = w.z; } pace[0] = pace[1] = pace[2] = 0; trail.length = 0; lost = pull = astray = good = 0; saved = false; route = null; there = true; travel(c[0], c[1], c[2], dt); }
        else {
          const under = !alone && air.at(hub_[0], hub_[1], hub_[2]) < 0.2, open = alone || under || sees(c[0], c[1], c[2]), fine = alone || under || sees(w.x, w.y, w.z), other_ = aside; if (open) { trail.length = 0; lost = 0; seen[0] = hub_[0]; seen[1] = hub_[1]; seen[2] = hub_[2]; }
          else { lost += dt; const last = trail[trail.length - 1]; if (!last) trail.push(above(seen, w.y)); else if (!sees(last[0], last[1], last[2])) trail.push(above(was, w.y)); while (trail.length > 1 && air.reach(c[0], c[1], c[2], trail[1][0], trail[1][1], trail[1][2], 0.3) === 1) trail.shift(); }
          if (fine) { good += dt; if (aside && good > 1) aside = null; } else { good = 0; if (saved && open && !aside) aside = other(w, true); } if (open) saved = false;      // it has just been fetched back, and at the wished place it would lose sight of it at once again: it does not go back and forth, it stays beside it
          if (aside && spot(aside, w, aside === other_ ? dt : 0) < 1.6) { aside = other(w, true); if (aside) spot(aside, w); } if (!aside) { goal[0] = w.x; goal[1] = w.y; goal[2] = w.z; } const fresh = aside !== other_;
          for (let k = 0; k < 3; k++) lag[k] = c[k] - (fresh ? goal[k] - (hub_[k] - was[k]) : before[k]); if (!aside && !fresh) lag[1] -= leap;      // a wished place that leaps up or down (over the edge of a hedge) is followed as softly as any other
          const held = Math.hypot(lag[0], lag[1], lag[2]); if (held < 0.8 || alone) astray = 0; else if (held > 2.5 && held > held_ - dt && air.at(goal[0], goal[1], goal[2]) > 0.4 && sees(goal[0], goal[1], goal[2])) astray += dt; held_ = held; if (!lost && !astray) { route = null; stuck = 0; } wait -= dt;
          if ((lost > 0.3 || astray > 0.5) && held > 0.6 && !trail.length && !(route && route.length)) stuck = 1;
          if ((lost > 0.3 || astray > 0.5) && held > 0.6 && (trail.length || route && route.length || wait <= 0)) {      // it does not see what it follows, or hangs far away from its place, and cannot get there: back on the way that was driven, or, if that is too narrow for it, on any other
            if (stuck > 0.2 && wait <= 0) { stuck = 0; wait = 0.5; route = air.way(c, air.at(goal[0], goal[1], goal[2]) > 0.4 ? goal.slice() : hub, 600); if (route) route.shift(); }
            saved = true; pull = Math.min(FAST, pull + dt * 14); const line = route && route.length ? route : trail.length ? trail : [c.slice()], a = line[0], far = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) || 1, by = Math.min(1, pull * dt / far), x = c[0], y = c[1], z = c[2]; if (far < 0.4 && (line === route || trail.length > 1)) line.shift();
            travel(x + (a[0] - x) * by, y + (a[1] - y) * by, z + (a[2] - z) * by, dt, line === route ? 0.22 : HARD); stuck = Math.hypot(c[0] - x, c[1] - y, c[2] - z) < 0.3 * pull * dt || far < 0.4 && line.length < 2 ? stuck + dt : Math.max(0, stuck - dt);
          } else {
            pull = Math.max(0, pull - dt * 8); const fast = FAST * Math.max(1, Math.hypot(goal[0] - hub_[0], goal[1] - hub_[1], goal[2] - hub_[2]) / 6), k_ = 5.95, fade = Math.exp(-k_ * dt); let long = 0; for (let k = 0; k < 3; k++) { const push = (pace[k] + k_ * lag[k]) * dt; to[k] = (lag[k] + push) * fade - lag[k]; pace[k] = (pace[k] - k_ * push) * fade; long += to[k] * to[k]; }
            const less = Math.min(1, fast * dt / Math.max(1e-9, Math.sqrt(long))); for (let k = 0; k < 3; k++) { to[k] = goal[k] + lag[k] + to[k] * less; pace[k] *= less; } travel(to[0], to[1], to[2], dt);
          }
        }
        for (let k = 0; k < 3; k++) { const now = c[k] - goal[k]; if (!hop && Math.abs(now - lag[k]) > 1e-6 && Math.abs(c[k] - to[k]) > 1e-4) pace[k] = Math.max(-FAST, Math.min(FAST, (now - lag[k]) / dt)); before[k] = goal[k]; off[k] = c[k] - (k ? k > 1 ? w.z : w.y : w.x); was[k] = hub_[k]; }
        const free = room(c[0], c[1], c[2]), slow = Math.hypot(c[0] - still[0], c[1] - still[1], c[2] - still[2]) < 0.2 * dt; still[0] = c[0]; still[1] = c[1]; still[2] = c[2]; wide = free; buried = free < 0.05 || free < HARD - 0.03 && slow && Math.hypot(off[0], off[1], off[2]) > 1.5 ? buried + dt : 0; if (buried > (free < 0.05 ? 0.25 : 0.8) && !alone) { buried = 0; there = false; }      // something large that moves has come over it and stays, or it is wedged in: the next picture is a new one
        const by_ = near(c[0], c[1], c[2]); if (by_ < 0.05 && slow && Math.hypot(off[0], off[1], off[2]) > 0.8) thick = Math.max(0.75, thick - dt * 1.5); else if (by_ > 0.1) thick = Math.min(BODY, thick + dt * 0.5);      // caught between a wall and what it follows: it may slip past that more closely
        // Held aside it looks at what it follows as well as it can. It does not turn or tip faster than TURN for that, or than the hand turns the view, or a little faster as what it follows is about to leave the picture; and right above it the picture does not spin round.
        const held = Math.hypot(c[0] - from_.x, c[1] - from_.y, c[2] - from_.z); w.copy(from_); camera.getWorldDirection(see); const down = Math.asin(Math.max(-1, Math.min(1, see.y))); if (hop || alone) turn.by = turn.pace = tip.by = tip.pace = 0; else if (leap) tip.by += down_ - down; down_ = down; if (alone || held < 1e-4 && Math.abs(turn.by) + Math.abs(tip.by) < 1e-4) { if (alone) w.set(c[0], c[1], c[2]); facing = null; return; }
        const dist = Math.hypot(w.x - hub[0], w.y - hub[1], w.z - hub[2]), long = Math.max(2, dist), k = Math.min(1, held / Math.max(0.6, Math.min(2, dist * 0.35))) * aim; see.set(1, 0, 0).applyQuaternion(camera.quaternion); const way = Math.atan2(see.z, -see.x); camera.getWorldDirection(see); const hand = facing === null ? 0 : Math.min(4, Math.abs(Math.atan2(Math.sin(way - facing), Math.cos(way - facing))) / Math.max(dt, 0.004)); facing = way;
        see.multiplyScalar(long).add(w); const x = see.x + (hub[0] - see.x) * k - c[0], y = see.y + (hub[1] - 0.3 - see.y) * k - c[1], z = see.z + (hub[2] - see.z) * k - c[2], flat = Math.hypot(x, z), share = Math.max(0, Math.min(1, (flat / Math.max(0.9, Math.abs(y)) - 0.15) / 0.6)) * aim;
        let by = Math.atan2(x, z) - way; by = Math.atan2(Math.sin(by), Math.cos(by)); if (Math.abs(by - turn.by) > Math.PI && Math.abs(by) > 2.3) by -= Math.PI * 2 * Math.sign(by); const s = share * share * (3 - 2 * share), gone = Math.min(1, Math.max(0, (Math.abs(by * s - turn.by) - 0.35) / 0.5)); if (hop) turn.by = by * s; else swerve(turn, by * s, TURN + hand + 1.2 * gone, dt);
        const a = way + turn.by, ahead = Math.max(0.05, (x * Math.sin(a) + z * Math.cos(a)) * (1 - s) + flat * s); if (hop) tip.by = (Math.atan2(y, ahead) - down) * aim; else swerve(tip, (Math.atan2(y, ahead) - down) * aim, TURN, dt);
        const b = Math.max(-1.55, Math.min(1.55, down + tip.by)); w.set(c[0], c[1], c[2]); camera.up.set(0, 1, 0); camera.lookAt(w.x + Math.sin(a) * Math.cos(b), w.y + Math.sin(b), w.z + Math.cos(a) * Math.cos(b));
      } };
    return guard;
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
    const closed = new Uint8Array(many); let shy = false;
    /** Places [{ x, z, r }] where something stands that is not in the plan, such as a jar that is caught between the robot and a wall: no way leads through
        them until mind(null). For one path() only: the helpers use the same map, are small and find their way past. */
    nav.mind = function (list) {
      if (shy) closed.fill(0); shy = !!list && list.length > 0;
      if (shy) list.forEach(function (one) { for (let node = 0; node < many; node++) if (Math.hypot(fx(node) - one.x, fz(node) - one.z) < one.r) closed[node] = 1; });
    };
    /** How much dirt lies in every square; looked at a few times a second. */
    nav.survey = function () {
      worth.fill(0);
      for (let r = 0; r < floor.rows; r++) for (let c = 0; c < floor.cols; c++) {
        const dirt = floor.dust[r * floor.cols + c] + floor.slime[r * floor.cols + c];
        if (dirt > 0) worth[Math.min(rows - 1, Math.floor(r / per)) * cols + Math.min(cols - 1, Math.floor(c / per))] += dirt;
      }
    };
    /** Whether the last path() came by close enough to clean this place: then there is a way to it from where that one began. */
    nav.near = function (x, z) {
      const index = nav.index(x, z), c = index % cols * 2, r = Math.floor(index / cols) * 2;
      for (let dr = -3; dr <= 4; dr++) for (let dc = -3; dc <= 4; dc++) if (c + dc >= 0 && r + dr >= 0 && c + dc < wide && r + dr < high && Math.hypot(dc - 0.5, dr - 0.5) / 2 < NEAR && cost[(r + dr) * wide + c + dc] < 1e9) return true;
      return false;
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
          if (!price[next] || long >= cost[next] || shy && closed[next]) continue;
          if (k > 3 && (!price[r * wide + nc] || !price[nr * wide + c] || shy && (closed[r * wide + nc] || closed[nr * wide + c]))) continue;      // not across the corner of something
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
    const places = new Float32Array(most * 3), colours = new Float32Array(most * 4), sizes = new Float32Array(most).fill(1), live = [], geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(places, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 4)); geometry.setAttribute("big", new THREE.BufferAttribute(sizes, 1));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size: size || 0.17, map: P3.speck(THREE), vertexColors: true, transparent: true, depthWrite: false }));
    points.material.onBeforeCompile = function (shader) { shader.vertexShader = shader.vertexShader.replace("uniform float size;", "uniform float size; attribute float big;").replace("gl_PointSize = size;", "gl_PointSize = size * big;"); };
    points.material.customProgramCacheKey = function () { return "grains"; };
    points.frustumCulled = false;
    points.renderOrder = 9;
    if (scene) scene.add(points);
    for (let i = 0; i < most; i++) { places[i * 3 + 1] = -99; live.push(null); }
    let next = 0;
    const grains = { points: points, load: 0, count: 0, wind: { x: 0, z: 0 }, light: 1 };
    const gone = function (i) { live[i] = null; places[i * 3 + 1] = -99; colours[i * 4 + 3] = 0; grains.count -= 1; };
    /** One grain: x, y, z, vx, vy, vz, colour [r, g, b], and what it may have: life (seconds, 4), fall (1 = as a stone falls),
        drag (how much the air slows it), bounces, load, kind, who, pull, big (1: as large as the others), near (how close to
        the place that pulls it is gone: with it, it does not fade on the way). False if there is no room for one more. */
    grains.one = function (spec) {
      for (let tries = 0; tries < most; tries++) {
        const i = next;
        next = (next + 1) % most;
        if (live[i]) continue;
        live[i] = Object.assign({ life: 4, fall: 1, drag: 0.6, bounces: 1, load: 0, kind: 0, who: null, pull: null, age: 0 }, spec);
        if (sizes[i] !== (spec.big || 1)) { sizes[i] = spec.big || 1; geometry.attributes.big.needsUpdate = true; }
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
          if (far < (grain.near || 0.2) || grain.age > grain.life) { grains.load -= grain.load; gone(i); continue; }
          const pace = Math.min(far, (2.5 + grain.age * 26) * dt);
          grain.x += dx / far * pace + grain.vx * dt; grain.y += dy / far * pace + grain.vy * dt; grain.z += dz / far * pace + grain.vz * dt;
          const calm = Math.exp(-dt * 7);
          grain.vx *= calm; grain.vy *= calm; grain.vz *= calm;
          fade = grain.near ? Math.min(1, grain.age / 0.06, (grain.life - grain.age) / 0.12) : Math.min(1, far / 0.5);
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
