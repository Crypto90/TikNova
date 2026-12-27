/* The music of the 3D games. It is played live by a small band from single recorded notes (static/sounds/play/band-*.mp3, made by scripts/game_sounds.py), so every place has a
   tune, instruments, a key and a pace of its own, and nobody hears the same loop twice. It stays quiet and warm under the sounds of the cleaning, which are what one listens to.
   It grows with the work: a few plucked notes at first, then a bass, the tune, a second voice; gifts bring in the drums and push the pace, and it calms down again. The short
   signals (a part is clean, a helper comes, the round is won) are played by the same band in the same key.

   const music = MUSIC(theme);
   music.step({ share, power, muffled });      once a frame: how much is clean (0 to 1), how wild the gifts are (0 to 1), whether something lies over everything
   music.sting("helper");                      a signal: helper turbo crew bubbles pulse party badge found free dark tornado open; false if the music is off (then the game says it without)
   music.part(3);                              the third eighth of the place is clean
   music.won();                                the last bars: the tune comes home
   music.stop();                               it fades away
   MUSIC.bars(theme, count, how)               what is played, without a sound: [{ who, note, at, long, gain, pan }] with `at` in seconds (tests look at it)
   MUSIC.render(theme, seconds, how)           the same as a buffer

   A theme:  { key: 53, scale: "major", pace: 66, beats: 4, swing: 0, level: 1,
               chords: "0 5 3 4",              one chord a bar: the step of the scale it stands on; "3.0246" says which steps of it are heard (024 is a triad, 0246 with the seventh, 04 open)
               tune: "4:1 2:1 0:2 | -:4 | …",  the melody, bar by bar: step of the scale (7 is the octave in a scale of seven) : how many beats; "-" is a rest
               pad: ["celli", 0.4, 57],        who holds the chord, how loud, round which note (MIDI)
               pluck: ["guitar", 0.5, 45, ["0.2.3.2.", …]],   who plays it in single notes, how loud, from which note up; a figure a bar, two digits a beat: which note of the chord from below
               bass: ["bass", 0.5, "r...5..."],              r: the ground note, 8: its octave, any other sign its fifth; two signs a beat
               lead: ["flute", 0.4, 12], second: ["clarinet", 0.2, 0],      who has the tune, how loud, how many half tones above the key
               beat: [["frame", 0.4, "x...x.x.", 0.3], …] }     a drum, how loud, its figure (two signs a beat: x loud, o soft), from how much power it plays (0: always) */
(function () {
  "use strict";
  const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11], dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixo: [0, 2, 4, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], hijaz: [0, 1, 4, 5, 7, 8, 10],
    insen: [0, 1, 5, 7, 10], hirajoshi: [0, 2, 3, 7, 8], five: [0, 2, 4, 7, 9], five_minor: [0, 3, 5, 7, 10] };
  const SLOT = 0.15, AHEAD = 0.03, BEAT = 0.9;
  // What is recorded: the lowest note (MIDI), how many half tones apart, how many, how many seconds of each. The same numbers as BAND in scripts/game_sounds.py.
  const RECORDED = { guitar: [40, 5, 7, 2.6], piano: [41, 6, 7, 3.2], harp: [43, 6, 7, 2.6], kalimba: [57, 5, 5, 1.4], marimba: [45, 6, 6, 1.6], vibes: [55, 6, 5, 3.0], ukulele: [57, 5, 5, 1.8], koto: [50, 5, 7, 2.0], khim: [52, 5, 6, 2.2], banjo: [50, 5, 6, 1.4],
    cembalo: [45, 6, 6, 2.2], steel: [45, 5, 6, 2.4], pans: [57, 5, 5, 1.2], pizz: [36, 6, 6, 1.0], bass: [28, 5, 4, 2.4], celli: [36, 5, 7, 5.4], violins: [55, 6, 5, 5.4], viola: [50, 5, 6, 4.0], choir: [43, 5, 6, 3.0], organ: [41, 6, 6, 5.4], harmonium: [41, 6, 6, 5.4],
    bowed: [52, 5, 6, 5.4], clarinet: [50, 5, 6, 3.5], flute: [60, 5, 5, 3.5], panflute: [57, 5, 5, 3.0], recorder: [60, 5, 5, 3.0], accordion: [50, 5, 6, 2.0], harmonica: [57, 5, 5, 3.0], erhu: [57, 5, 5, 2.4], bassoon: [38, 5, 5, 3.0], oboe: [60, 5, 4, 3.0],
    horn: [41, 5, 6, 3.6], tuba: [33, 5, 4, 1.6], trumpet: [58, 5, 4, 1.8] };
  const DRUMS = { frame: [0, 1], shaker: [2, 3], cajon: [4, 5], bongo: [6, 7], block: [8, 9], bells: [10], tambourine: [11], brush: [12, 13], conga: [14, 15], kick: [16], stick: [17], triangle: [18], timpani: [19] };
  const HELD = "celli violins viola choir organ harmonium bowed clarinet flute panflute recorder accordion harmonica erhu bassoon oboe horn trumpet".split(" ");

  /** What the band can play of a theme: a part for an instrument or a drum that was never recorded is left out. One wrong name once silenced a whole place. */
  const known = function (theme) {
    const own = Object.assign({}, theme); ["pad", "pluck", "bass", "lead", "second"].forEach(function (part) { if (own[part] && !RECORDED[own[part][0]]) delete own[part]; });
    if (own.beat) own.beat = own.beat.filter(function (b) { return DRUMS[b[0]]; });
    return own;
  };
  /** A theme, read once: its chords, its tune, its scale. */
  function read(theme) {
    const scale = SCALES[theme.scale], many = scale.length, beats = theme.beats || 4;
    const pitch = function (step) { return theme.key + 12 * Math.floor(step / many) + scale[(step % many + many) % many]; };
    const chords = function (text) { return text.trim().split(/[\s|]+/).map(function (word) { const cut = word.split("."), root = Number(cut[0]); return { root: root, steps: (cut[1] || (many === 7 ? "024" : "023")).split("").map(function (d) { return root + Number(d); }) }; }); };
    const tune = (theme.tune || "").split("|").map(function (bar) { let at = 0; return bar.trim().split(/\s+/).filter(Boolean).map(function (word) { const cut = word.split(":"), one = { step: isFinite(cut[0]) ? Number(cut[0]) : null, at: at, long: Number(cut[1]) }; at += one.long; return one; }); });
    return { theme: theme, many: many, beats: beats, pitch: pitch, chords: chords(theme.chords), turn: chords(theme.turn || theme.chords), tune: tune };
  }
  const luck = function (seed) { let n = seed * 2654435761 % 4294967296 | 1; return function () { n = Math.imul(n ^ (n >>> 15), 2246822519); n = Math.imul(n ^ (n >>> 13), 3266489917); n ^= n >>> 16; return (n >>> 0) / 4294967296; }; };

  /** One bar: what everybody plays in it. `mind` is what the band remembers from bar to bar. how: { share, power }. The times are in beats from the start of the bar. */
  function compose(song, bar, how, mind) {
    const t = song.theme, power = how.power || 0, share = how.share === undefined ? 1 : how.share, beats = song.beats, long = Math.max(song.chords.length, song.tune.length), part = Math.floor(bar / long), n = bar % long, kind = part % 4;      // the tune, an answer to it, the tune again, a rest
    const chord = (kind === 1 ? song.turn : song.chords)[n % (kind === 1 ? song.turn : song.chords).length], random = luck(bar * 7 + (t.key || 0) * 131 + 11), out = [], calm = bar < 2, full = Math.max(share, power);
    const note = function (who, pitch, at, len, gain, pan, more) { out.push(Object.assign({ who: who, note: who === "drums" ? pitch : within(who, pitch), at: at, long: len, gain: gain, pan: pan || 0 }, more || {})); };
    const off = function (half) { return half / 2 + (half % 2 && t.swing ? t.swing : 0); };          // where the second half of a beat falls: a little late in a piece that swings
    const tones = chord.steps.map(song.pitch), classes = tones.map(function (p) { return p % 12; });
    const ladder = function (low, count) { const all = []; for (let p = low; all.length < count && p < 110; p++) if (classes.indexOf(p % 12) >= 0) all.push(p); return all; };
    if (t.pad) {                                                  // every voice goes to the nearest note of the next chord, as people sing
      const before = mind.pad || [], centre = t.pad[2];
      mind.pad = tones.map(function (p, k) { const to = before[k] === undefined ? centre + (k - (tones.length - 1) / 2) * 4 : before[k] * 0.8 + (centre + (k - (tones.length - 1) / 2) * 4) * 0.2; return p + 12 * Math.round((to - p) / 12); });
      const piece = RECORDED[t.pad[0]][3], secs = beats * 60 / t.pace, times = Math.max(1, Math.ceil(secs / (piece - 0.9)));      // what is held longer than it was recorded is bowed again
      mind.pad.filter(function (p, k, a) { return a.indexOf(p) === k; }).forEach(function (p, k) { for (let i = 0; i < times; i++) note(t.pad[0], p, i * beats / times, beats / times + 0.9 * t.pace / 60, t.pad[1] * 0.62 * (0.85 + 0.3 * power), (k - 1) * 0.28, { rise: 0.75, fall: 0.85 }); });
    }
    if (t.pluck) {
      const figures = t.pluck[3], figure = figures[calm ? 0 : Math.floor(random() * figures.length)], rungs = ladder(t.pluck[2], 9);
      for (let half = 0; half < figure.length && half < beats * 2; half++) {
        const sign = figure[half]; if (rungs[sign] === undefined || (half && !calm && random() < 0.07)) continue;
        note(t.pluck[0], rungs[Number(sign)], off(half) + (random() - 0.5) * 0.03, 9, t.pluck[1] * (half % (beats * 2) === 0 ? 1 : 0.68 + random() * 0.24), -0.22 + 0.06 * Number(sign));
        if (power > 0.55 && half % 2 === 1) note(t.pluck[0], rungs[Number(sign)] + 12, off(half) + 0.25, 9, t.pluck[1] * 0.4 * power, 0.25);
      }
    }
    if (t.bass && (full > 0.12 || t.bass[3])) {
      const low = function (p) { while (p > 28 + (t.bass[0] === "bass" ? 14 : 24)) p -= 12; while (p < 28) p += 12; return p; };
      const ground = low(tones[0]);
      t.bass[2].split("").forEach(function (sign, half) { if (half >= beats * 2 || sign === ".") return; const p = sign === "r" ? ground : sign === "8" ? ground + 12 : low(song.pitch(chord.root + (song.many === 7 ? 4 : 3))); note(t.bass[0], p, off(half) + (random() - 0.5) * 0.015, 3.2, t.bass[1] * (half ? 0.8 : 1) * (t.bass[0] === "bass" ? 0.6 : 1), 0); });
    }
    if (t.lead && !calm && kind !== 3) {
      const lift = t.lead[2], sweet = tones.length > 3 ? classes.slice(1) : classes, near = function (step) { let best = step, far = 99; for (let s = step - 2; s <= step + 2; s++) if (sweet.indexOf(song.pitch(s) % 12) >= 0 && Math.abs(s - step) < far) { far = Math.abs(s - step); best = s; } return best; };
      const line = song.tune[n % song.tune.length].map(function (one) { return Object.assign({}, one); }), middle = song.tune.reduce(function (a, b) { return a.concat(b); }, []).filter(function (o) { return o.step !== null; }).reduce(function (a, o, k, all) { return a + o.step / all.length; }, 0);
      line.forEach(function (one) {
        if (one.step === null) return;
        const strong = one.at % 2 === 0 || one.long >= 1.5;
        if (kind === 1) { const from = mind.sung === undefined ? one.step : mind.sung; one.step = Math.round(from + (random() * 5 - 2.5) + (middle - from) * 0.35); if (one.step === from && one.long < 1.5) one.step += random() < 0.5 ? 1 : -1; }      // the answer: the same beat, a line of its own
        if (strong) one.step = near(one.step);                     // on a strong beat the tune and the chord agree (over a chord with a seventh it keeps off the ground note, which would rub against it)
        mind.sung = one.step;
        const held = HELD.indexOf(t.lead[0]) >= 0;
        note(t.lead[0], song.pitch(one.step) + lift, one.at + (one.at % 1 && t.swing ? t.swing : 0) + 0.02 + random() * 0.02, held ? one.long * 0.97 : 9, t.lead[1] * (0.55 + 0.45 * Math.min(1, share * 2.2 + power)) * (strong ? 1 : 0.86), 0.14, held ? { rise: 0.07, fall: 0.16 } : null);
      });
      if (t.second && full > 0.4) line.filter(function (one) { return one.step !== null && (one.at % 2 === 0) && one.long >= 1; }).forEach(function (one) { const low = near(one.step - 2) === one.step ? near(one.step - 4) : near(one.step - 2), held = HELD.indexOf(t.second[0]) >= 0; note(t.second[0], song.pitch(low) + t.second[2], one.at + 0.03, held ? Math.max(1.4, one.long) : 9, t.second[1] * Math.min(1, (full - 0.4) * 3), -0.3, held ? { rise: 0.16, fall: 0.3 } : null); });
    }
    (t.beat || []).forEach(function (b, k) {
      const from = b[3] === undefined ? 0.25 : b[3]; if (calm || power < from) return;
      const takes = DRUMS[b[0]], much = b[1] * (from ? 0.55 + 0.6 * Math.min(1, (power - from) * 2) : 1);
      for (let half = 0; half < beats * 2; half++) { const sign = b[2][half % b[2].length]; if (sign === "x" || sign === "o") note("drums", takes[Math.floor(random() * takes.length)], off(half) + (random() - 0.5) * 0.012, 9, much * (sign === "x" ? 1 : 0.5), k % 2 ? 0.25 : -0.12); }
    });
    return out;
  }
  /** A note that lies far outside of what was recorded of an instrument is played an octave nearer: nothing is ever stretched until it sounds like a toy. */
  const within = function (who, note) { const r = RECORDED[who]; while (note > r[0] + r[1] * (r[2] - 1) + 5) note -= 12; while (note < r[0] - 5) note += 12; return note; };
  const speed = function (theme, how) { return theme.pace * (1 + 0.16 * (how.power || 0)); };
  function play(band, one, at, beat, much) {
    if (!isFinite(one.note)) return;                                // a run that climbs higher than the chord reaches: the sound card would refuse it, and everything after it would be lost
    if (one.who === "drums") { band.play("band-drums", one.note * BEAT + AHEAD, BEAT - 0.06, { at: at, gain: one.gain * much, pan: one.pan, fall: 0.2 }); return; }
    const r = RECORDED[one.who], pitch = within(one.who, one.note), k = Math.max(0, Math.min(r[2] - 1, Math.round((pitch - r[0]) / r[1])));
    band.play("band-" + one.who, k * (r[3] + SLOT) + AHEAD, r[3], { at: at, rate: Math.pow(2, (pitch - r[0] - k * r[1]) / 12), gain: one.gain * much, long: one.long * beat, rise: one.rise, fall: one.fall || 0.25, pan: one.pan, signal: one.signal });
  }
  const players = function (theme) { const all = ["pad", "pluck", "bass", "lead", "second"].map(function (part) { return theme[part] && "band-" + theme[part][0]; }).filter(Boolean); if (theme.beat) all.push("band-drums"); return all.filter(function (name, n) { return all.indexOf(name) === n; }); };

  /** The signals: which steps of the chord, one after the other; how far apart (seconds), how loud. */
  const SIGNS = { helper: [[1, 2, 3, 4], 0.10, 0.8], turbo: [[0, 1, 2, 3, 4, 5, 6], 0.06, 0.75], crew: [[2, 3, 4, 3, 4, 5], 0.09, 0.8], bubbles: [[0, 2, 3, 4, 5, 6, 7], 0.085, 0.7], pulse: [[2, 5], 0.09, 0.7], party: [[0, 2, 1, 3, 2, 4, 3, 5], 0.10, 0.9],
    badge: [[4], 0, 0.6], found: [[2, 3, 5], 0.12, 0.8], free: [[1, 3], 0.11, 0.7], tornado: [[0, 1, 2, 3, 4, 5, 6, 7, 8], 0.07, 1], open: [[0, 1, 2, 3, 4], 0.13, 0.8] };

  const MUSIC = window.MUSIC = function (theme) {
    theme = known(theme);
    const song = read(theme), band = window.SFX.band(), much = 0.62 * (theme.level || 1), mind = {}, heard = [];
    let bar = 0, next = 0, how = { share: 0, power: 0 }, ready = false, asked = false, seen = performance.now(), done = false, up = null, veil = 0, last = null;
    const tick = function () {
      if (done) return;
      const wanted = band.on() && performance.now() - seen < 4000;      // the game stands still (another window, a break): the band waits as well
      if (wanted !== up) { up = wanted; band.volume(wanted ? 1 : 0, wanted ? 0.8 : 0.35); if (!wanted) next = 0; }
      if (!wanted || !band.awake()) return;
      if (!asked) { asked = true; band.load(players(theme)).then(function () { ready = true; }); }
      if (!ready) return;
      const hz = how.muffled ? 750 : 2900 + 1100 * how.power;
      if (hz !== veil) { veil = hz; band.soft(hz, 0.6); }
      const now = band.now();
      if (!next || next < now) next = now + 0.25;
      while (next < now + 1.3) {
        const beat = 60 / speed(theme, how), at = next, n = bar; next += song.beats * beat; bar += 1;           // the clock goes on first: whatever happens in this bar, the next one comes
        const notes = compose(song, n, how, mind);
        notes.forEach(function (one) { play(band, one, at + one.at * beat, beat, much); });
        heard.push({ at: at, chord: (Math.floor(n / Math.max(song.chords.length, song.tune.length)) % 4 === 1 ? song.turn : song.chords)[n % song.chords.length] }); if (heard.length > 4) heard.shift();
      }
    };
    const clock = setInterval(tick, 160);
    const here = function () { const now = band.now(); let chord = song.chords[0]; heard.forEach(function (one) { if (one.at <= now) chord = one.chord; }); return chord; };
    const rungs = function (chord, low) { const classes = chord.steps.map(function (s) { return song.pitch(s) % 12; }), all = []; for (let p = low; all.length < 14 && p < 108; p++) if (classes.indexOf(p % 12) >= 0) all.push(p); return all; };
    const can = function () { return !done && ready && band.on() && band.awake(); };
    const voice = (theme.pluck || theme.lead || ["harp"])[0];
    return {
      theme: theme,
      step: function (now) { how = { share: now.share, power: Math.max(0, Math.min(1, now.power || 0)), muffled: now.muffled }; seen = performance.now(); },
      sting: function (name) {
        if (!can()) return false;
        const at = band.now() + 0.02;
        if (name === "dark") { const low = song.pitch(0) - 12, who = theme.pad ? theme.pad[0] : voice; [low, low + 1, low + 7].forEach(function (p, k) { play(band, { who: who, note: p, long: 3.4, gain: [0.6, 0.34, 0.3][k], pan: (k - 1) * 0.3, rise: 0.5, fall: 1.4, signal: true }, at + k * 0.25, 1, 1); }); return true; }
        const sign = SIGNS[name]; if (!sign) return false;
        const all = rungs(here(), song.pitch(0) + (song.pitch(0) > 54 ? 0 : 12));
        sign[0].forEach(function (rung, k) { play(band, { who: voice, note: all[rung], long: 9, gain: sign[2] * (0.75 + 0.25 * k / sign[0].length), pan: -0.25 + 0.5 * k / sign[0].length, signal: true }, at + k * sign[1], 1, 0.8); });
        if (theme.pad && (name === "bubbles" || name === "tornado" || name === "crew")) here().steps.forEach(function (s, k) { play(band, { who: theme.pad[0], note: song.pitch(s), long: 3, gain: 0.3, pan: (k - 1) * 0.3, rise: 0.4, fall: 1.6, signal: true }, at, 1, 0.8); });
        return true;
      },
      part: function (n) {
        if (!can()) return false;
        const all = rungs(here(), song.pitch(0) + (song.pitch(0) > 54 ? 0 : 12)), at = band.now() + 0.02, from = Math.min(5, Math.floor(n / 2));
        [from, from + 1, from + 2, from + 3].forEach(function (rung, k) { play(band, { who: voice, note: all[rung], long: 9, gain: 0.62 + 0.10 * k, pan: -0.2 + 0.13 * k, signal: true }, at + k * 0.13, 1, 0.8); });
        return true;
      },
      won: function () {
        if (!can()) return false;
        const at = Math.max(band.now() + 0.05, Math.min(next || 0, band.now() + 0.9)), beat = 60 / theme.pace * 0.9, home = song.chords[0], way = song.many === 7 ? [3, 4, 0] : [3, 2, 0];
        way.forEach(function (root, n) {
          const chord = n === 2 ? home : { root: root, steps: [root, root + 2, root + (song.many === 7 ? 4 : 3)] }, all = rungs(chord, song.pitch(0) - 1), when = at + n * 2 * beat, count = n === 2 ? 8 : 4;
          for (let k = 0; k < count; k++) play(band, { who: voice, note: all[k], long: 9, gain: 0.62, pan: -0.25 + 0.07 * k }, when + k * (n === 2 ? 0.11 : beat / 2), 1, 0.9);
          if (theme.pad) chord.steps.forEach(function (s, k) { play(band, { who: theme.pad[0], note: song.pitch(s) + (song.pitch(s) < theme.pad[2] - 6 ? 12 : 0), long: n === 2 ? 5 : 2 * beat + 0.5, gain: 0.42, pan: (k - 1) * 0.3, rise: 0.25, fall: n === 2 ? 2.6 : 0.5 }, when, 1, 0.9); });
          if (theme.bass) play(band, { who: theme.bass[0], note: (function (p) { while (p > 42) p -= 12; return p; })(song.pitch(root)), long: 3, gain: 0.6, pan: 0 }, when, 1, 0.9);
          if (theme.lead) play(band, { who: theme.lead[0], note: song.pitch([root, root + 1, song.many][n] + (n === 1 ? 1 : 0)) + theme.lead[2], long: n === 2 ? 3 : 1.8 * beat, gain: 0.5, pan: 0.1, rise: 0.08, fall: n === 2 ? 1.4 : 0.2 }, when, 1, 0.9);
        });
        next = at + 6 * beat + 4; bar = 0; last = null;            // the band rests, and begins again from the start
        return true;
      },
      stop: function () { if (done) return; done = true; clearInterval(clock); band.volume(0, 0.5); },
    };
  };
  MUSIC.bars = function (theme, count, how) {
    theme = known(theme);
    const song = read(theme), mind = {}, h = how || { share: 1, power: 0 }, beat = 60 / speed(theme, h), all = [];
    for (let bar = 0; bar < count; bar++) compose(song, bar, h, mind).forEach(function (one) { all.push(Object.assign({}, one, { at: (bar * song.beats + one.at) * beat, long: one.long * beat })); });
    return all;
  };
  MUSIC.render = function (theme, seconds, how) {
    theme = known(theme);
    const g = window.SFX.studio(seconds), band = window.SFX.band(g), song = read(theme), mind = {}, h = how || { share: 1, power: 0 }, beat = 60 / speed(theme, h);
    return band.load(players(theme)).then(function () {
      band.soft(2900 + 1100 * (h.power || 0), 0.01);
      for (let bar = 0; bar * song.beats * beat < seconds; bar++) compose(song, bar, h, mind).forEach(function (one) { const at = 0.05 + (bar * song.beats + one.at) * beat; if (at < seconds) play(band, one, at, beat, 0.62 * (theme.level || 1)); });
      return g.ac.startRendering();
    });
  };
  MUSIC.RECORDED = RECORDED; MUSIC.DRUMS = DRUMS; MUSIC.SCALES = SCALES; MUSIC.players = players;
})();
