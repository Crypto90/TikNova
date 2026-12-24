/* The sound of the house robot's places: what runs on (motor, brush, fire, birds, rain) and what happens once (an apple, a cup, a
   kernel of popcorn). All of it is recorded (scripts/game_sounds.py) and is played by static/js/sfx.js. Quiet by default: one
   should be able to fall asleep to it.

   const sound = HOME.sound(feel);              feel: what a controller makes of the same sounds (HOME.feel), whether they are switched on or not
   sound.ear(camera);                           once a frame: from where one listens
   sound.run("home-mow", 0.6, 1.1);             a running sound: how loud (0: silent), how fast; call it as often as you like
   sound.run("home-fire", 0.5, 1, { x, z });    the same, from a place: quieter the farther away it is
   sound.hit("home-apple", { x, z, force, felt }); once (felt: the controller knows of it already); of several takes ("home-apple-1", "-2" …) it never plays the same one twice in a row
   sound.liquid(dt, { took, speed, x, z });     once a frame where something was spilled: how much of it the robot drinks right now (0 to 1) and how fast
                                                it drives. A soft splash as it drives in, a low slurp while it drinks, wheels that stick and come loose
                                                until they have run dry, and a last sip when the puddle is empty
   sound.stop();                                everything falls silent (another place, the end)
   HOME.TAKES, HOME.LAPS, HOME.APART            by a sound's name: how many takes there are of it, after how many seconds it repeats, how long it waits
                                                until it is heard again (milliseconds). A level with sounds of its own adds them there */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};
  const TAKES = HOME.TAKES = { "home-gull": 2, "home-frog": 2, "home-splat": 3, "home-apple": 2, "home-brick": 3, "home-can": 2, "home-corn": 5, "home-crumb": 4, "home-crunch": 3, "home-splash": 3, "home-peel": 4, "home-noodle": 3, "home-bead": 4, "home-pearl": 3, "home-balls": 3, "home-ivory": 4, "home-pot": 4, "home-net": 3, "home-channel": 4, "home-coin": 3, "home-paper": 4, "home-leaf": 3, "home-tock": 3, "home-box": 2, "home-glass": 3, "home-creak": 2, "home-thunder": 2, "home-cat": 2, "home-cheer": 2 };      // how many recordings there are of one thing
  const LAPS = HOME.LAPS = { "home-birds": 24, "home-night": 24, "home-fire": 20, "home-rain": 20, "home-crowd": 20 };       // after how many seconds a running sound repeats, where it is not six
  const APART = HOME.APART = { "home-corn": 45, "home-splat": 90, "home-bead": 40, "home-pearl": 60, "home-balls": 55, "home-ivory": 45, "home-pot": 90, "home-net": 90, "home-channel": 500, "home-paper": 70, "home-leaf": 60, "home-tock": 45, "home-glass": 60, "home-lump": 110, "home-coin": 50, "home-chime": 20, "home-crumb": 38, "home-crunch": 90, "home-petal": 110, "home-seeds": 260, "home-ball": 120, "home-apple": 70, "home-brick": 50, "home-cup": 160, "home-can": 120, "home-splash": 700, "home-peel": 110, "home-sip": 1600, "home-cheer": 2600, "home-noodle": 80 };      // milliseconds between two of a kind: a handful, not a wall of sound

  HOME.sound = function (feel) {
    const SFX = window.SFX, running = {}, before = {}, take = {}, ear = { x: 0, z: 0, rx: 1, rz: 0 }, pool = { flow: 0, tyres: 0, drunk: 0, away: 9, roll: 0, next: 0.5 };
    /** How a sound from a place is heard: how loud (1: close by) and from which side (-1 to 1). */
    const heard = function (at) {
      if (!at) return { loud: 1, pan: 0 };
      const dx = at.x - ear.x, dz = at.z - ear.z, far = Math.hypot(dx, dz) || 1;
      return { loud: 1 / (1 + Math.max(0, far - 5) * 0.11), pan: Math.max(-0.7, Math.min(0.7, (dx * ear.rx + dz * ear.rz) / far * Math.min(1, far / 6) * 0.7)) };
    };
    const run = function (name, level, rate, at) {
      if (feel) { if (at) feel.near(name, level, at); else feel.run(name, level); }      // what runs on at a place of its own is not under the wheels
      if (!SFX || (!running[name] && level < 0.004)) return;       // it is fetched when it is first heard
      if (!running[name]) running[name] = SFX.voice(name, LAPS[name] || 6);
      running[name].set(level * heard(at).loud, rate || 1);
    };
    const hit = function (name, options) {
      const o = options || {}, now = performance.now(), force = o.force === undefined ? 1 : Math.min(1, o.force);
      if (!SFX || force < 0.04 || now - (before[name] || -1e9) < (APART[name] || 60)) return;
      before[name] = now; if (feel && !o.felt) feel.hit(name, o, force);
      let which = name;
      if (TAKES[name]) { let n = 1 + Math.floor(Math.random() * TAKES[name]); if (n === take[name]) n = n % TAKES[name] + 1; take[name] = n; which = name + "-" + n; }
      const h = heard(o.x === undefined ? null : o);
      SFX.sample(which, { gain: (o.gain === undefined ? 0.6 : o.gain) * (0.25 + 0.75 * force) * h.loud, rate: (o.rate || 1) * (o.tuned ? 1 : 0.94 + Math.random() * 0.12), pan: h.pan, wet: o.wet });
    };
    return {
      ear: function (camera) { const e = camera.matrixWorld.elements; ear.x = e[12]; ear.z = e[14]; ear.rx = e[0]; ear.rz = e[2]; },
      run: run, hit: hit,
      liquid: function (dt, o) {
        const took = Math.min(1, o.took), fast = Math.abs(o.speed), at = { x: o.x, z: o.z };
        if (took > 0.03 && pool.away > 0.6) hit("home-splash", { x: o.x, z: o.z, gain: 0.55, force: 0.3 + fast / 6 });       // it was dry until now
        pool.away = took > 0.03 ? 0 : pool.away + dt;
        pool.flow += (took - pool.flow) * (1 - Math.exp(-dt * (took > pool.flow ? 9 : 4)));
        pool.drunk = pool.away > 2 ? 0 : pool.drunk + took * dt;
        if (took > 0.03) pool.tyres = Math.min(1, pool.tyres + dt * 2.4); else pool.tyres *= Math.exp(-fast * dt / 3.2);       // wheels run dry over a few turns, not while they stand
        run("home-slurp", 0.46 * Math.pow(pool.flow, 0.6), 0.88 + 0.16 * pool.flow, at);
        run("home-wade", 0.20 * Math.min(1, pool.flow * 1.6) * Math.min(1, fast / 3), 0.85 + 0.05 * fast, at);
        pool.roll += fast * dt;
        if (pool.roll > pool.next && pool.tyres > 0.07) { pool.roll = 0; pool.next = 0.42 + Math.random() * 0.4; hit("home-peel", { x: o.x, z: o.z, gain: 0.30 * (1 - 0.6 * pool.flow), force: pool.tyres, rate: 0.9 + 0.12 * Math.random() }); }
        if (pool.away > 0.25 && pool.drunk > 0.5) { hit("home-sip", { x: o.x, z: o.z, gain: 0.42, force: 0.35 + pool.drunk * 0.4 }); pool.drunk = 0; }
      },
      stop: function () { Object.keys(running).forEach(function (name) { running[name].stop(); delete running[name]; }); Object.assign(pool, { flow: 0, tyres: 0, drunk: 0, away: 9 }); },
    };
  };
})();
