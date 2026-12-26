/* TikNova effects: one particle canvas and a few animation helpers shared
   by every overlay. Everything that flies is drawn by us: the pictures come
   from art.js (named drawings) or from a picture link (gifts, avatars). Nothing here knows about TikTok; overlays decide when to
   celebrate. Kept light enough for OBS's browser source (hard cap on particles). */
(function () {
  "use strict";
  const MAX = 1400;
  const TAU = Math.PI * 2;
  const PALETTES = {
    party: ["#22d3ee", "#a78bfa", "#f472b6", "#facc15", "#34d399", "#fb923c"],
    gold: ["#fde68a", "#fbbf24", "#f59e0b", "#fff7d6", "#d97706"],
    love: ["#fb7185", "#f43f5e", "#fda4af", "#f472b6", "#fecdd3"],
    ice: ["#e0f2fe", "#7dd3fc", "#38bdf8", "#ffffff", "#a5b4fc"],
  };
  let canvas = null, ctx = null, particles = [], running = false, last = 0;

  function ensure() {
    if (canvas) return;
    canvas = document.createElement("canvas");
    canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999";
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
    const resize = function () { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
    window.addEventListener("resize", resize);
    resize();
  }
  // Nothing is drawn while the page is hidden (its scene is not shown), so nothing new is started either: it would all wait
  // and break loose at once when the scene comes back.
  window.TN.onSight(function (away) {
    if (!away || !canvas) return;
    particles = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  });
  function add(p) {
    if (window.TN.hidden()) return;
    ensure();
    if (particles.length >= MAX) particles.shift();
    particles.push(p);
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); }
  }
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const alive = [];
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.delay > 0) { p.delay -= dt; alive.push(p); continue; }
      p.life += dt;
      if (p.life >= p.max) { if (p.onEnd) p.onEnd(p); continue; }
      p.vy += p.g * dt;
      p.vx *= 1 - p.drag * dt; p.vy *= 1 - p.drag * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.turn !== undefined) p.rot = Math.atan2(p.vy, p.vx) - p.turn;         // pointing where it goes
      else if (p.rock) p.rot = p.tilt + Math.sin(p.life * 3.2 + p.seed) * p.rock;  // upright, and rocking a little
      if (p.sway) p.x += Math.sin(p.life * p.sway + p.seed) * 40 * dt;
      const t = p.life / p.max;
      const alpha = p.fadeIn && t < p.fadeIn ? t / p.fadeIn : t > p.fade ? Math.max(0, 1 - (t - p.fade) / (1 - p.fade)) : 1;
      const size = p.size * (p.grow ? 1 + p.grow * t : 1);
      ctx.globalAlpha = alpha * (p.alpha === undefined ? 1 : p.alpha);
      if (p.shape === "spark") {
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = p.color; ctx.lineWidth = size; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); ctx.stroke();
        ctx.globalCompositeOperation = "source-over";
      } else {
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        if (p.shape === "rect") { ctx.fillStyle = p.color; ctx.scale(1, Math.cos(p.life * p.flip + p.seed)); ctx.fillRect(-size / 2, -size / 4, size, size / 2); }
        else if (p.shape === "circle") { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, TAU); ctx.fill(); }
        else if (p.shape === "img" && p.img && p.img.complete && p.img.naturalWidth) {
          if (p.mirror) ctx.scale(-1, 1);
          if (p.round) { ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, TAU); ctx.clip(); }
          ctx.drawImage(p.img, -size / 2, -size / 2, size, size);
        }
        ctx.restore();
      }
      alive.push(p);
    }
    ctx.globalAlpha = 1;
    particles = alive;
    if (particles.length) requestAnimationFrame(loop); else running = false;
  }
  function base(o) {
    return Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 900, drag: 0.6, rot: 0, vr: 0, life: 0, max: 2, size: 10, color: "#fff",
      shape: "rect", fade: 0.7, flip: 8, seed: Math.random() * TAU, delay: 0 }, o);
  }
  const rand = function (a, b) { return a + Math.random() * (b - a); };
  const pick = function (list) { return list[Math.floor(Math.random() * list.length)]; };
  const colors = function (c) { return Array.isArray(c) ? c : PALETTES[c] || PALETTES.party; };
  /** One of our own drawings as an Image. ``names`` is a name or a list to pick from. */
  function art(names) { return window.ART.image(Array.isArray(names) ? pick(names) : names); }
  /** How a drawing holds itself while it travels, starting with (vx, vy). A pointed one (rocket, comet) turns to
      where it goes, all along its path; a side view (car, whale) looks that way; a few may tumble, with ``spin``; all
      others stay upright and rock a little (``rock``, in radians). Without this a car drove backwards, a rocket rose
      lying on its side and a ghost flew past upside down. */
  function pose(name, vx, spin, rock) {
    const heading = window.ART.heading(name), left = vx < 0;
    if (heading !== null) return { mirror: left, turn: (left ? 180 - heading : heading) * Math.PI / 180, vr: 0 };
    if (window.ART.sideways(name)) return { mirror: left, rot: 0, vr: 0, tilt: 0, rock: 0.05 };
    if (window.ART.tumbles(name)) return { mirror: false, rot: rand(-0.3, 0.3), vr: spin };
    return { mirror: false, rot: 0, vr: 0, tilt: rand(-0.1, 0.1), rock: rock || 0.13 };
  }
  const images = new Map();
  /** A picture from a link as an Image. One that does not load is drawn as ``spare``, one of our own drawings; without it nothing is drawn. */
  function image(url, spare) {
    if (!url) return null;
    if (!images.has(url)) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      if (spare) img.onerror = function () { img.onerror = null; img.src = window.ART.image(spare).src; };
      img.src = url;
      images.set(url, img);
    }
    return images.get(url);
  }

  const FX = {
    palettes: PALETTES,
    image: image,
    rand: rand,
    /** A burst of paper confetti. x/y are in pixels (default: centre). */
    confetti(o) {
      const opts = Object.assign({ x: window.innerWidth / 2, y: window.innerHeight / 2, count: 90, power: 900, spread: TAU, angle: -Math.PI / 2, colors: "party" }, o);
      const list = colors(opts.colors);
      for (let i = 0; i < opts.count; i++) {
        const angle = opts.angle + rand(-opts.spread / 2, opts.spread / 2), speed = rand(0.25, 1) * opts.power;
        add(base({ x: opts.x, y: opts.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, g: 1100, drag: 1.4,
          vr: rand(-8, 8), size: rand(8, 16), color: pick(list), max: rand(1.6, 3), shape: Math.random() < 0.8 ? "rect" : "circle" }));
      }
    },
    /** Confetti shot inwards from both bottom corners. */
    cannons(o) {
      const opts = Object.assign({ count: 70, colors: "party" }, o);
      FX.confetti({ x: 0, y: window.innerHeight, angle: -Math.PI / 3, spread: 0.9, power: 1500, count: opts.count, colors: opts.colors });
      FX.confetti({ x: window.innerWidth, y: window.innerHeight, angle: -Math.PI * 2 / 3, spread: 0.9, power: 1500, count: opts.count, colors: opts.colors });
    },
    /** Glowing sparks flying out of a point. */
    sparks(o) {
      const opts = Object.assign({ x: window.innerWidth / 2, y: window.innerHeight / 2, count: 40, power: 520, colors: "gold", size: 3 }, o);
      const list = colors(opts.colors);
      for (let i = 0; i < opts.count; i++) {
        const angle = rand(0, TAU), speed = rand(0.3, 1) * opts.power;
        add(base({ shape: "spark", x: opts.x, y: opts.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, g: 260, drag: 1.8,
          size: rand(1.5, opts.size), color: pick(list), max: rand(0.5, 1.2), fade: 0.3 }));
      }
    },
    /** One firework: a rocket that climbs and bursts. */
    firework(o) {
      const opts = Object.assign({ x: rand(0.15, 0.85) * window.innerWidth, y: rand(0.15, 0.45) * window.innerHeight, colors: pick(Object.keys(PALETTES)), size: 1 }, o);
      const list = colors(opts.colors);
      const climb = rand(0.7, 1.0), startY = window.innerHeight + 10;
      add(base({ shape: "spark", x: opts.x, y: startY, vx: 0, vy: (opts.y - startY) / climb, g: 0, drag: 0, size: 3, color: "#fff7d6", max: climb, fade: 0.95,
        onEnd(rocket) {
          const count = Math.round(70 * opts.size);
          for (let i = 0; i < count; i++) {
            const angle = (i / count) * TAU + rand(-0.05, 0.05), speed = rand(0.55, 1) * 430 * opts.size;
            add(base({ shape: "spark", x: rocket.x, y: rocket.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, g: 150, drag: 1.5,
              size: rand(2, 3.6), color: pick(list), max: rand(0.9, 1.7), fade: 0.4 }));
          }
          for (let i = 0; i < 14; i++) add(base({ shape: "circle", x: rocket.x, y: rocket.y, vx: rand(-60, 60), vy: rand(-60, 60), g: 60, drag: 1, size: rand(2, 5), color: "#ffffff", max: rand(0.3, 0.7), fade: 0.2 }));
        } }));
    },
    /** A drawing floating upwards, e.g. hearts for likes. */
    rise(names, o) {
      const opts = Object.assign({ x: rand(0.1, 0.9) * window.innerWidth, y: window.innerHeight + 30, size: rand(28, 54), speed: rand(180, 340), delay: 0 }, o);
      const name = Array.isArray(names) ? pick(names) : names, vx = rand(-30, 30), vy = -opts.speed;
      add(base(Object.assign({ shape: "img", img: art(name), x: opts.x, y: opts.y, vx: vx, vy: vy, g: -30, drag: 0.15,
        size: opts.size, max: rand(2.6, 4.2), fade: 0.6, fadeIn: 0.08, sway: rand(1.5, 3), delay: opts.delay }, pose(name, vx, rand(-0.6, 0.6)))));
    },
    /** A drawing flying across the screen from one side to the other. It looks where it goes (see pose). */
    fly(names, o) {
      const fromLeft = o && o.fromLeft !== undefined ? o.fromLeft : Math.random() < 0.5;
      const opts = Object.assign({ y: rand(0.1, 0.9) * window.innerHeight, size: rand(34, 72), speed: rand(260, 520) }, o);
      const name = Array.isArray(names) ? pick(names) : names, vx = (fromLeft ? 1 : -1) * opts.speed, vy = rand(-30, 30);
      add(base(Object.assign({ shape: "img", img: art(name), x: fromLeft ? -60 : window.innerWidth + 60, y: opts.y, vx: vx, vy: vy,
        g: 0, drag: 0, size: opts.size, max: (window.innerWidth + 160) / opts.speed, fade: 0.9, fadeIn: 0.05, sway: rand(1, 2.5) }, pose(name, vx, rand(-1.5, 1.5)))));
    },
    /** A picture thrown across the screen in an arc (avatar, gift). */
    toss(url, o) {
      const fromLeft = o && o.fromLeft !== undefined ? o.fromLeft : Math.random() < 0.5;
      const opts = Object.assign({ size: 90, round: false, power: rand(0.85, 1.15), delay: 0 }, o);
      const w = window.innerWidth, h = window.innerHeight;
      add(base({ shape: "img", img: image(url, opts.round ? "" : "giftbox"), round: opts.round, x: fromLeft ? -opts.size : w + opts.size, y: h * rand(0.55, 0.85),
        vx: (fromLeft ? 1 : -1) * w * 0.62 * opts.power, vy: -h * rand(0.85, 1.1) * opts.power, g: h * 1.5, drag: 0, vr: (fromLeft ? 1 : -1) * rand(2, 5),
        size: opts.size, max: 2.4, fade: 0.9, delay: opts.delay }));
    },
    /** Drawings thrown outwards from a point, like a small explosion. */
    pop(names, o) {
      const opts = Object.assign({ x: window.innerWidth / 2, y: window.innerHeight / 2, count: 18, power: 760, size: 44, gravity: 900 }, o);
      for (let i = 0; i < opts.count; i++) {
        const angle = rand(0, TAU), speed = rand(0.35, 1) * opts.power, name = Array.isArray(names) ? pick(names) : names, vx = Math.cos(angle) * speed;
        add(base(Object.assign({ shape: "img", img: art(name), x: opts.x, y: opts.y, vx: vx, vy: Math.sin(angle) * speed - opts.power * 0.25,
          g: opts.gravity, drag: 1.1, size: rand(0.6, 1.2) * opts.size, max: rand(1.4, 2.4), fade: 0.7 }, pose(name, vx, rand(-5, 5), 0.3))));
      }
    },
    /** Copies of a picture bursting out of a point (e.g. the gift's own picture). */
    burstImage(url, o) {
      const opts = Object.assign({ x: window.innerWidth / 2, y: window.innerHeight / 2, count: 12, power: 820, size: 64 }, o);
      const img = image(url, "giftbox");
      if (!img) return;
      for (let i = 0; i < opts.count; i++) {
        const angle = rand(0, TAU), speed = rand(0.4, 1) * opts.power;
        add(base({ shape: "img", img: img, x: opts.x, y: opts.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - opts.power * 0.3,
          g: 1000, drag: 0.9, vr: rand(-6, 6), size: rand(0.55, 1.15) * opts.size, max: rand(1.6, 2.6), fade: 0.75 }));
      }
    },
    /** Drawings falling from the top across the whole width. */
    rain(names, o) {
      const opts = Object.assign({ count: 30, size: 40, seconds: 3.5 }, o);
      for (let i = 0; i < opts.count; i++) {
        const name = Array.isArray(names) ? pick(names) : names, vx = rand(-40, 40);
        add(base(Object.assign({ shape: "img", img: art(name), x: rand(0, window.innerWidth), y: -50, vx: vx, vy: rand(220, 520), g: 260, drag: 0,
          size: rand(0.6, 1.25) * opts.size, max: rand(opts.seconds * 0.7, opts.seconds), fade: 0.85,
          delay: rand(0, opts.seconds * 0.45), sway: rand(0.8, 2.2) }, pose(name, vx, rand(-3, 3), 0.22))));
      }
    },
    /** Gentle snow (dots) or drawings (``art``: petals, feathers …) drifting down for a while. */
    drift(o) {
      const opts = Object.assign({ count: 60, art: "", colors: "ice", seconds: 8 }, o);
      const list = colors(opts.colors);
      for (let i = 0; i < opts.count; i++) {
        const name = Array.isArray(opts.art) ? pick(opts.art) : opts.art, vx = rand(-20, 20);
        add(base(Object.assign({ shape: name ? "img" : "circle", img: name ? art(name) : null, x: rand(0, window.innerWidth), y: -20, vx: vx, vy: rand(60, 150), g: 0, drag: 0,
          size: name ? rand(18, 34) : rand(3, 8), color: pick(list), max: rand(opts.seconds * 0.7, opts.seconds * 1.2), fade: 0.85, sway: rand(0.8, 2),
          delay: rand(0, opts.seconds * 0.6), alpha: rand(0.5, 1) }, name ? pose(name, vx, rand(-1, 1), 0.2) : { vr: rand(-1, 1) })));
      }
    },
    /** Animate a number in an element from its current value to ``to``. */
    countTo(element, to, ms, format) {
      const from = Number(element.dataset.fxValue || 0), start = performance.now(), duration = ms || 700;
      const show = format || function (v) { return Math.round(v).toLocaleString(window.TN_LANG || "en-US"); };
      element.dataset.fxValue = to;
      cancelAnimationFrame(element._fxFrame || 0);
      const step = function (now) {
        const t = Math.min(1, (now - start) / duration), eased = 1 - Math.pow(1 - t, 3);
        element.textContent = show(from + (to - from) * eased);
        if (t < 1) element._fxFrame = requestAnimationFrame(step);
      };
      element._fxFrame = requestAnimationFrame(step);
    },
    /** Re-render a list and let rows glide to their new places (FLIP).
        Children must carry a stable data-key. */
    reorder(container, render, scale) {
      const before = new Map();
      Array.from(container.children).forEach(function (node) { before.set(node.dataset.key, node.getBoundingClientRect()); });
      render();
      Array.from(container.children).forEach(function (node) {
        const old = before.get(node.dataset.key), now = node.getBoundingClientRect();
        if (!old) { node.animate([{ opacity: 0, transform: "translateX(-24px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(.2,.9,.3,1.2)" }); return; }
        const dx = (old.left - now.left) / (scale || 1), dy = (old.top - now.top) / (scale || 1);
        if (dx || dy) node.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" });
      });
    },
    /** Restart a CSS animation class on an element. */
    replay(element, className) { element.classList.remove(className); void element.offsetWidth; element.classList.add(className); },
    /** Centre point of an element, for aiming effects at it. */
    centre(element) { const r = element.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; },
  };
  window.FX = FX;
})();
