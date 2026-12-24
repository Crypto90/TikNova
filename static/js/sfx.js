/* TikNova game sound. Every sound of the full-page games is built here from oscillators, noise and
   filters, layered and sent through one hall reverb and one compressor. The games ship no audio
   files, and a sound can follow what happens: a bigger gift lands deeper and rings longer.

   SFX.hear(state.sound, audible)        what the streamer chose, as the server sends it; audible: false in a preview nobody listens to
   SFX.setup({ on, volume, music, musicVolume })   the same one by one. Game sounds and game music each have a switch and a volume, and neither touches the other:
                                         a streamer who plays music of their own turns ours off and keeps the sounds
   SFX.play("strike")                    one of the sounds below; some return { stop() }
   SFX.mood(2, 55)                       the quiet background, which counts as music: 0 = none, 1 to 3 = more tension; the note it sits on
   SFX.render("strike", {}, 3)           the same sound into a buffer without speakers (used to check levels)
   SFX.sample("wave")                    a RECORDED sound: real instruments and effects (static/sounds/play, built by scripts/game_sounds.py)
   SFX.bed("bed", 0.5)                   a recorded bed (music as well) that plays under a game without an end; 0 lets it fade away
   SFX.band()                            recorded notes, each at its own moment: what static/js/music.js plays a tune with
   SFX.voice("brush", 6)                 a recorded sound that runs on and follows the game: { set(level, rate), stop() }; 6: after how many seconds it repeats

   The games the streamer plays use the recorded sounds; new games should too (the owner, 15 Dec 2026: real, warm
   sound, no synthesised beeps). The sounds built from oscillators below are what the older games still use.

   Rules for a new sound: no bare oscillator (always an envelope, mostly a filter), an attack of at
   least 2 ms so nothing clicks, and peaks that leave the compressor room. */
(function () {
  "use strict";
  const Context = window.AudioContext || window.webkitAudioContext;
  const prefs = { on: true, volume: 70, music: true, musicVolume: 70 };
  let live = null, tune = null, bed = null, taps = [], hummed = null;             // live: the path of the game's sounds; tune: the path of its music; hummed: the hum a game asked for last, so it comes back when the music is switched on again

  // ── The signal path ─────────────────────────────────────────────────────
  function hall(ac, seconds) {
    // A reverb tail made of noise that fades and loses its highs as it rings out.
    const length = Math.floor(ac.sampleRate * seconds), buffer = ac.createBuffer(2, length, ac.sampleRate), delay = Math.floor(ac.sampleRate * 0.012);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let smooth = 0;
      for (let i = delay; i < length; i++) {
        const age = (i - delay) / (length - delay), keep = 0.75 * Math.pow(1 - age, 1.6) + 0.04;     // how much of the highs survives
        smooth += ((Math.random() * 2 - 1) - smooth) * keep;
        data[i] = smooth * Math.pow(1 - age, 2.6);
      }
    }
    return buffer;
  }
  /** Where sounds and music meet. Quiet or loud, nothing changes; only what both together drive too high bends instead of breaking. */
  function roof(ac) {
    const half = ac.createGain(), bend = ac.createWaveShaper(), curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) { const x = (i / 1024 - 1) * 2, high = Math.abs(x) - 0.9; curve[i] = high <= 0 ? x : Math.sign(x) * (0.9 + 0.1 * Math.tanh(high / 0.1)); }
    half.gain.value = 0.5; bend.curve = curve; half.connect(bend); bend.connect(ac.destination);
    return half;
  }
  /** One path: a dry way and a way through the hall, a compressor, a ceiling, a volume. other: a path whose noise and hall it can share; end: where it leads. */
  function graph(ac, end, other) {
    const dry = ac.createGain(), send = ac.createGain(), room = ac.createConvolver(), wet = ac.createGain(), squeeze = ac.createDynamicsCompressor(), push = ac.createGain(), master = ac.createGain();
    let noise = other && other.noise;
    if (!noise) { noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const samples = noise.getChannelData(0); for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1; }
    room.buffer = other ? other.tail : hall(ac, 2.8);
    wet.gain.value = 1.4;
    squeeze.threshold.value = -15; squeeze.knee.value = 14; squeeze.ratio.value = 4; squeeze.attack.value = 0.004; squeeze.release.value = 0.24;
    const ceiling = ac.createWaveShaper(), curve = new Float32Array(2049);     // whatever the compressor lets through bends instead of breaking
    for (let i = 0; i < curve.length; i++) { const x = i / 1024 - 1; curve[i] = Math.tanh(x * 1.25) / Math.tanh(1.25) * 0.92; }     // a little room on top: smoothing the bend can swing past it
    ceiling.curve = curve; ceiling.oversample = "2x";
    dry.connect(squeeze); send.connect(room); room.connect(wet); wet.connect(squeeze); squeeze.connect(push); push.connect(ceiling); ceiling.connect(master); master.connect(end || ac.destination);
    return { ac: ac, dry: dry, send: send, push: push, master: master, noise: noise, tail: room.buffer, end: end };
  }
  /** Connect a voice: where it sits between left and right, and how much of it goes into the hall. */
  function out(g, node, pan, wet) {
    let last = node;
    if (pan && g.ac.createStereoPanner) { const side = g.ac.createStereoPanner(); side.pan.value = Math.max(-1, Math.min(1, pan)); last.connect(side); last = side; }
    last.connect(g.dry);
    if (wet) { const share = g.ac.createGain(); share.gain.value = wet; last.connect(share); share.connect(g.send); }
  }
  function swell(param, t, peak, attack, hold, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + attack);
    if (hold) param.setValueAtTime(peak, t + attack + hold);
    param.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay);
    return t + attack + hold + decay;
  }

  // ── Voices ──────────────────────────────────────────────────────────────
  /** One oscillator with an envelope: { freq, to, glide, type, peak, attack, hold, decay, detune, pan, wet, filter: { type, freq, to, sweep, q } } */
  function tone(g, t, o) {
    const osc = g.ac.createOscillator(), amp = g.ac.createGain(), attack = o.attack || 0.004;
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || attack + (o.hold || 0) + o.decay));
    if (o.detune) osc.detune.value = o.detune;
    const end = swell(amp.gain, t, o.peak, attack, o.hold || 0, o.decay);
    let last = osc;
    if (o.filter) {
      const filter = g.ac.createBiquadFilter();
      filter.type = o.filter.type || "lowpass";
      filter.frequency.setValueAtTime(o.filter.freq, t);
      if (o.filter.to) filter.frequency.exponentialRampToValueAtTime(o.filter.to, t + (o.filter.sweep || end - t));
      filter.Q.value = o.filter.q || 0.7;
      last.connect(filter); last = filter;
    }
    last.connect(amp);
    out(g, amp, o.pan, o.wet);
    osc.start(t); osc.stop(end + 0.05);
  }
  /** Filtered noise: { dur, peak, attack, type, freq, to, q, pan, wet } */
  function hiss(g, t, o) {
    const source = g.ac.createBufferSource(), filter = g.ac.createBiquadFilter(), amp = g.ac.createGain(), attack = Math.min(o.attack || 0.004, o.dur * 0.8);
    source.buffer = g.noise; source.loop = true;
    filter.type = o.type || "bandpass";
    filter.frequency.setValueAtTime(o.freq, t);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    filter.Q.value = o.q || 0.8;
    swell(amp.gain, t, o.peak, attack, 0, o.dur - attack);
    source.connect(filter); filter.connect(amp);
    out(g, amp, o.pan, o.wet);
    source.start(t, Math.random() * 1.5); source.stop(t + o.dur + 0.05);
  }
  /** A struck bell or glass: partials that are not whole multiples, each dying faster than the one below. */
  function bell(g, t, o) {
    (o.ratios || [1, 2.76, 5.4, 8.93]).forEach(function (ratio, i) {
      tone(g, t, { freq: o.freq * ratio, peak: o.peak / (1 + i * 1.5), decay: o.decay / (1 + i * 0.7), attack: 0.002, pan: o.pan, wet: o.wet });
    });
  }
  /** A low blow: a sine falling in pitch, its octave for body, a knock that small speakers can play, and a thud of noise.
      Most viewers listen on a phone: what matters in every sound sits between 200 Hz and 4 kHz, the deep part is a bonus. */
  function boom(g, t, o) {
    tone(g, t, { freq: o.from, to: o.to, glide: o.dur * 0.7, peak: o.peak * 0.52, attack: 0.003, decay: o.dur, wet: o.wet });                                     // the depth
    tone(g, t, { type: "triangle", freq: o.from * 2, to: o.to * 2, glide: o.dur * 0.5, peak: o.peak * 0.46, attack: 0.003, decay: o.dur * 0.7, wet: o.wet });      // its octave
    tone(g, t, { type: "triangle", freq: o.from * 4, to: o.to * 3.4, glide: o.dur * 0.45, peak: o.peak * 0.36, attack: 0.003, decay: o.dur * 0.5, wet: o.wet });   // the body a phone still plays
    tone(g, t, { freq: o.from * 3.4, to: o.from * 1.3, glide: 0.07, peak: o.peak * 0.6, attack: 0.002, decay: 0.17, wet: o.wet });                                // the knock
    hiss(g, t, { freq: 1500, to: 320, q: 0.6, dur: o.dur * 0.6, peak: o.peak * 0.62, wet: o.wet });                                                             // the thud
  }
  /** A brass note: three saws a little apart, a filter that opens with the breath, vibrato once the note stands. */
  function brass(g, t, o) {
    const mix = g.ac.createGain(), filter = g.ac.createBiquadFilter(), amp = g.ac.createGain(), wobble = g.ac.createOscillator(), depth = g.ac.createGain(), end = t + o.dur + 0.3;
    mix.gain.value = 0.34;
    wobble.frequency.value = 5.3;
    depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(o.dur > 0.5 ? 9 : 0, t + Math.min(o.dur, 0.5));
    wobble.connect(depth);
    [-7, 0, 6].forEach(function (cents) {
      const osc = g.ac.createOscillator();
      osc.type = "sawtooth"; osc.frequency.value = o.freq; osc.detune.value = cents;
      depth.connect(osc.detune); osc.connect(mix); osc.start(t); osc.stop(end);
    });
    filter.type = "lowpass"; filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(o.freq * 1.3, t);
    filter.frequency.exponentialRampToValueAtTime(Math.min(o.freq * 7, 5200), t + 0.09);
    filter.frequency.exponentialRampToValueAtTime(o.freq * 3.2, t + o.dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(o.peak, t + 0.055);
    amp.gain.setValueAtTime(o.peak * 0.9, t + o.dur);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    mix.connect(filter); filter.connect(amp);
    out(g, amp, o.pan, o.wet === undefined ? 0.45 : o.wet);
    wobble.start(t); wobble.stop(end);
  }
  /** The voice of a giant: a rough low saw through two moving mouth shapes, with breath. { pitch, length } */
  function growl(g, t, o) {
    const pitch = o.pitch || 1, length = o.length || 1.3, end = t + length + 0.7, rough = g.ac.createOscillator(), roughness = g.ac.createGain(), throat = g.ac.createGain(), amp = g.ac.createGain();
    [78, 117.6].forEach(function (freq, i) {
      const osc = g.ac.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(freq * pitch * 0.66, t + length);
      osc.detune.value = i ? 11 : -5;
      osc.connect(throat); osc.start(t); osc.stop(end);
    });
    rough.frequency.value = 27 * pitch;                               // the rattle in the voice
    roughness.gain.value = 0.45; throat.gain.value = 0.55;
    rough.connect(roughness); roughness.connect(throat.gain);
    [[520, 330, 3, 2.7], [1150, 800, 4, 2.7], [2300, 1650, 5, 1.6]].forEach(function (mouth) {     // most of the voice sits where a phone can play it
      const filter = g.ac.createBiquadFilter(), share = g.ac.createGain();
      filter.type = "bandpass"; filter.Q.value = mouth[2];
      filter.frequency.setValueAtTime(mouth[0] * pitch, t);
      filter.frequency.exponentialRampToValueAtTime(mouth[1] * pitch, t + length);
      share.gain.value = mouth[3];
      throat.connect(filter); filter.connect(share); share.connect(amp);
    });
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(o.peak || 0.36, t + 0.12);
    amp.gain.setValueAtTime(o.peak || 0.36, t + length * 0.55);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    out(g, amp, 0, 0.6);
    rough.start(t); rough.stop(end);
    hiss(g, t, { freq: 900 * pitch, to: 380 * pitch, q: 1, dur: length + 0.4, attack: 0.1, peak: 0.24, wet: 0.6 });
    tone(g, t, { type: "triangle", freq: 156 * pitch, to: 104 * pitch, peak: 0.17, attack: 0.1, hold: length * 0.4, decay: length * 0.7, wet: 0.4 });
    tone(g, t, { freq: 52 * pitch, to: 36 * pitch, peak: 0.11, attack: 0.1, hold: length * 0.4, decay: length * 0.7, wet: 0.3 });
  }

  /** The fanfare of a win: three rising brass notes, then the chord with a bell on top. */
  function triumph(g, start) {
    [293.7, 370, 440].forEach(function (freq, i) {
      brass(g, start + i * 0.2, { freq: freq, dur: 0.17, peak: 0.26, pan: (i - 1) * 0.2 });
      bell(g, start + i * 0.2, { freq: freq * 4, peak: 0.07, decay: 0.6, wet: 0.6 });
    });
    const chord = start + 0.6;
    boom(g, chord, { from: 110, to: 52, dur: 0.9, peak: 0.6, wet: 0.5 });
    [[146.8, 0.2, -0.3], [293.7, 0.22, -0.1], [370, 0.18, 0.1], [440, 0.18, 0.3], [587.3, 0.26, 0]].forEach(function (note) { brass(g, chord, { freq: note[0], dur: 1.5, peak: note[1], pan: note[2], wet: 0.55 }); });
    bell(g, chord, { freq: 1174.7, peak: 0.12, decay: 2.2, wet: 0.7 });
    hiss(g, chord, { type: "highpass", freq: 6000, dur: 1.7, attack: 0.2, peak: 0.04, wet: 0.6 });
  }

  // ── The sounds ──────────────────────────────────────────────────────────
  const SCALE = [554.4, 659.3, 740, 830.6, 987.8, 1108.7, 1318.5];    // taps fall on one scale, so a storm of them is a chord and no noise
  const SOUNDS = {
    /** A like lands. */
    tap(g, t) {
      const freq = SCALE[Math.floor(Math.random() * SCALE.length)], pan = (Math.random() - 0.5) * 1.2;
      tone(g, t, { freq: freq, peak: 0.15, decay: 0.17, pan: pan, wet: 0.3 });
      tone(g, t, { freq: freq * 2.76, peak: 0.045, decay: 0.07, pan: pan, wet: 0.3 });
      hiss(g, t, { type: "highpass", freq: 4200, dur: 0.03, peak: 0.06, pan: pan, wet: 0.1 });
    },
    /** The fire spell: the bolt flies, lands and crackles. */
    fire(g, t) {
      hiss(g, t, { freq: 500, to: 2600, q: 1.1, dur: 0.32, attack: 0.08, peak: 0.4, wet: 0.3 });
      boom(g, t + 0.14, { from: 170, to: 55, dur: 0.36, peak: 0.6, wet: 0.35 });
      for (let i = 0; i < 7; i++) hiss(g, t + 0.16 + Math.random() * 0.4, { type: "highpass", freq: 2500 + Math.random() * 3000, dur: 0.03 + Math.random() * 0.04, peak: 0.11, pan: Math.random() - 0.5, wet: 0.2 });
    },
    /** A gift on its way: a shimmer that climbs. */
    gift_fly(g, t) {
      [1, 1.5, 2, 3].forEach(function (ratio, i) { tone(g, t, { freq: 620 * ratio, to: 1240 * ratio, glide: 0.6, peak: 0.05 / (1 + i * 0.5), attack: 0.3, decay: 0.34, pan: i % 2 ? 0.4 : -0.4, wet: 0.5 }); });
      hiss(g, t, { type: "highpass", freq: 5000, to: 9000, dur: 0.62, attack: 0.45, peak: 0.05, wet: 0.4 });
    },
    /** A gift lands: a blow from below and breaking glass. size 0 (a rose) to 1 (a lion). */
    gift_hit(g, t, o) {
      const size = Math.max(0, Math.min(1, o.size || 0)), base = 1180 - 480 * size;
      boom(g, t, { from: 150 - 40 * size, to: 42 - 12 * size, dur: 0.5 + 0.7 * size, peak: 0.6 + 0.16 * size, wet: 0.4 + 0.2 * size });
      boom(g, t, { from: 260 - 30 * size, to: 95, dur: 0.3 + 0.25 * size, peak: 0.3 + 0.16 * size, wet: 0.4 });       // the part of the blow a phone plays
      [1, 1.34, 1.87, 2.41, 2.93, 3.61, 4.2].forEach(function (ratio, i) {
        tone(g, t + 0.008 * i, { freq: base * ratio, peak: 0.1 / (1 + i * 0.35), decay: 0.5 + 1.1 * size + Math.random() * 0.4, attack: 0.002, pan: i % 2 ? 0.5 : -0.5, wet: 0.6 });
      });
      hiss(g, t, { type: "highpass", freq: 3000, dur: 0.18, peak: 0.22, wet: 0.5 });
      if (size > 0.6) hiss(g, t + 0.05, { type: "lowpass", freq: 500, to: 80, dur: 1.4, peak: 0.3, wet: 0.5 });
    },
    /** A follow, a share or a subscription: two bright notes. */
    support(g, t) {
      bell(g, t, { freq: 1318.5, peak: 0.17, decay: 0.7, wet: 0.5, pan: -0.2 });
      bell(g, t + 0.12, { freq: 1975.5, peak: 0.15, decay: 0.9, wet: 0.5, pan: 0.2 });
    },
    /** The Titan gathers its strength: a tone that rises and shakes faster and faster. Returns { stop() }. */
    charge(g, t, o) {
      const seconds = o.seconds || 6, end = t + seconds, mix = g.ac.createGain(), filter = g.ac.createBiquadFilter(), shake = g.ac.createGain(), amp = g.ac.createGain(), lfo = g.ac.createOscillator(), depth = g.ac.createGain();
      const voices = [55, 55.5, 82.6].map(function (freq) {
        const osc = g.ac.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.19, end);
        osc.connect(mix); osc.start(t); osc.stop(end + 0.2);
        return osc;
      });
      mix.gain.value = 0.3;
      filter.type = "lowpass"; filter.Q.value = 6;
      filter.frequency.setValueAtTime(170, t);
      filter.frequency.exponentialRampToValueAtTime(2000, end);
      lfo.frequency.setValueAtTime(2.5, t);
      lfo.frequency.exponentialRampToValueAtTime(17, end);
      depth.gain.value = 0.24; shake.gain.value = 0.76;
      lfo.connect(depth); depth.connect(shake.gain);
      amp.gain.setValueAtTime(0.0001, t);
      amp.gain.exponentialRampToValueAtTime(0.12, t + 0.4);
      amp.gain.exponentialRampToValueAtTime(0.55, end);
      amp.gain.linearRampToValueAtTime(0, end + 0.05);
      mix.connect(filter); filter.connect(shake); shake.connect(amp);
      out(g, amp, 0, 0.35);
      lfo.start(t); lfo.stop(end + 0.2);
      hiss(g, t, { freq: 320, to: 1800, q: 0.9, dur: seconds, attack: seconds * 0.9, peak: 0.3, wet: 0.3 });
      return { stop: function () {
        const now = g.ac.currentTime;
        amp.gain.cancelScheduledValues(now);
        amp.gain.setTargetAtTime(0, now, 0.03);
        voices.concat(lfo).forEach(function (osc) { try { osc.stop(now + 0.25); } catch (error) { /* already over */ } });
      } };
    },
    /** The Titan strikes: the blow, the ring of it and its echo. */
    strike(g, t) {
      boom(g, t, { from: 95, to: 26, dur: 0.95, peak: 0.56, wet: 0.55 });
      boom(g, t, { from: 230, to: 85, dur: 0.42, peak: 0.44, wet: 0.5 });                          // the same blow an octave up: what a phone plays of it
      bell(g, t, { freq: 196, ratios: [1, 1.48, 2.09, 2.92, 3.87], peak: 0.4, decay: 1.2, wet: 0.6 });
      hiss(g, t, { freq: 1300, q: 0.7, dur: 0.14, peak: 0.62, wet: 0.5 });                    // the crack of the blow
      hiss(g, t, { freq: 1900, to: 320, q: 0.6, dur: 0.6, peak: 0.6, wet: 0.5 });
      boom(g, t + 0.3, { from: 115, to: 45, dur: 0.7, peak: 0.26, wet: 0.7 });
    },
    /** The shield holds: a great bell and the blow sliding off it. */
    blocked(g, t) {
      bell(g, t, { freq: 392, ratios: [1, 1.41, 2.37, 3.19, 4.6], peak: 0.3, decay: 1.5, wet: 0.6 });
      hiss(g, t, { freq: 3400, to: 500, q: 1.4, dur: 0.42, peak: 0.36, wet: 0.4 });
      boom(g, t, { from: 130, to: 60, dur: 0.3, peak: 0.4, wet: 0.3 });
      for (let i = 0; i < 6; i++) tone(g, t + 0.05 + Math.random() * 0.5, { freq: 2000 + Math.random() * 2600, peak: 0.04, decay: 0.2, pan: Math.random() * 1.6 - 0.8, wet: 0.6 });
    },
    /** Somebody raises the shield: a chord of glass that opens. */
    shield(g, t) {
      [440, 554.4, 659.3, 880].forEach(function (freq, i) {
        tone(g, t + i * 0.03, { type: "triangle", freq: freq, peak: 0.1, attack: 0.22, decay: 1, pan: (i - 1.5) * 0.3, wet: 0.6, filter: { freq: 600, to: 3200, sweep: 0.4 } });
      });
      hiss(g, t, { freq: 6500, q: 2, dur: 0.9, attack: 0.3, peak: 0.05, wet: 0.6 });
    },
    /** The raid is healed: five soft notes upwards and a breath. */
    heal(g, t) {
      [523.3, 659.3, 784, 1046.5, 1318.5].forEach(function (freq, i) {
        tone(g, t + i * 0.1, { freq: freq, peak: 0.15, attack: 0.01, decay: 0.55, pan: (i - 2) * 0.25, wet: 0.6 });
        tone(g, t + i * 0.1, { type: "triangle", freq: freq * 2, peak: 0.035, attack: 0.01, decay: 0.3, pan: (i - 2) * 0.25, wet: 0.6 });
      });
      hiss(g, t, { type: "lowpass", freq: 900, dur: 0.8, attack: 0.3, peak: 0.07, wet: 0.5 });
    },
    /** The streamer calls the rally: a drum and a horn call, a fifth upwards. */
    rally(g, t) {
      boom(g, t, { from: 120, to: 50, dur: 0.35, peak: 0.6, wet: 0.3 });
      brass(g, t + 0.02, { freq: 146.8, dur: 0.38, peak: 0.3, pan: -0.15 });
      brass(g, t + 0.02, { freq: 220, dur: 0.38, peak: 0.17, pan: 0.15 });
      boom(g, t + 0.46, { from: 110, to: 46, dur: 0.4, peak: 0.5, wet: 0.3 });
      brass(g, t + 0.46, { freq: 220, dur: 0.95, peak: 0.32, pan: -0.15 });
      brass(g, t + 0.46, { freq: 293.7, dur: 0.95, peak: 0.22, pan: 0.15 });
      brass(g, t + 0.46, { freq: 440, dur: 0.95, peak: 0.1 });
    },
    /** A big gift throws the Titan off its attack: a crack and a groan that sinks. */
    stagger(g, t, o) {
      hiss(g, t, { type: "highpass", freq: 1800, dur: 0.08, peak: 0.45, wet: 0.3 });
      boom(g, t, { from: 140, to: 48, dur: 0.4, peak: 0.36, wet: 0.4 });
      growl(g, t + 0.05, { pitch: (o.pitch || 1) * 1.25, length: 0.55, peak: 0.34 });
    },
    /** The Titan roars: when it appears and when it turns enraged. */
    roar(g, t, o) { growl(g, t, { pitch: o.pitch || 1, length: o.length || 1.3 }); },
    /** A new Titan rises out of the ground and roars. */
    spawn(g, t, o) {
      hiss(g, t, { type: "lowpass", freq: 70, to: 520, dur: 1.15, attack: 0.95, peak: 0.42, wet: 0.5 });
      hiss(g, t, { freq: 260, to: 1300, q: 1.4, dur: 1.15, attack: 0.95, peak: 0.2, wet: 0.6 });          // the part of the rise a phone plays
      tone(g, t, { freq: 30, to: 76, glide: 1.1, peak: 0.34, attack: 0.85, decay: 0.45, wet: 0.3 });
      growl(g, t + 1, { pitch: o.pitch || 1, length: 1.3 });
    },
    /** The Titan falls: it breaks apart, then the raid's fanfare. */
    fallen(g, t) {
      hiss(g, t, { type: "lowpass", freq: 900, to: 90, dur: 1.8, attack: 0.05, peak: 0.6, wet: 0.6 });
      tone(g, t, { freq: 62, to: 24, glide: 1.5, peak: 0.5, attack: 0.01, decay: 1.7, wet: 0.4 });
      tone(g, t, { type: "triangle", freq: 186, to: 72, glide: 1.5, peak: 0.3, attack: 0.01, decay: 1.6, wet: 0.5 });
      for (let i = 0; i < 16; i++) tone(g, t + Math.random() * 1.3, { freq: 900 + Math.random() * 2900, peak: 0.06, decay: 0.3 + Math.random() * 0.6, attack: 0.002, pan: Math.random() * 1.6 - 0.8, wet: 0.6 });
      triumph(g, t + 1.05);
    },
    /** A round is won. */
    fanfare(g, t) { triumph(g, t); },
    /** A round begins: a drum and two horn notes. */
    start(g, t) {
      boom(g, t, { from: 120, to: 50, dur: 0.35, peak: 0.5, wet: 0.3 });
      brass(g, t + 0.02, { freq: 196, dur: 0.22, peak: 0.26 });
      brass(g, t + 0.3, { freq: 293.7, dur: 0.6, peak: 0.3 });
      brass(g, t + 0.3, { freq: 392, dur: 0.6, peak: 0.14, pan: 0.2 });
    },
    /** A field changes hands: a soft plucked note in the pitch of its fleet (team 0 to 3). */
    capture(g, t, o) {
      const team = o.team || 0, freq = [392, 466.2, 523.3, 622.3][team] * (o.high ? 2 : 1), pan = [-0.5, 0.5, -0.3, 0.3][team];
      tone(g, t, { type: "triangle", freq: freq, peak: 0.15, attack: 0.003, decay: 0.22, pan: pan, wet: 0.35, filter: { freq: 2600, to: 700, sweep: 0.2 } });
      tone(g, t, { freq: freq * 2, peak: 0.045, decay: 0.12, pan: pan, wet: 0.35 });
    },
    /** A viewer joins: two quick notes upwards, in the pitch of their fleet or side. */
    join(g, t, o) {
      const freq = [392, 466.2, 523.3, 622.3][o.team || 0];
      tone(g, t, { type: "triangle", freq: freq, peak: 0.12, decay: 0.12, wet: 0.3 });
      tone(g, t + 0.08, { type: "triangle", freq: freq * 1.5, peak: 0.14, decay: 0.22, wet: 0.4 });
    },
    /** A ship leaves its base. size 0 (a fighter) to 1 (a mothership). */
    launch(g, t, o) {
      const size = Math.max(0, Math.min(1, o.size || 0));
      hiss(g, t, { freq: 300, to: 2400 - 900 * size, q: 1.3, dur: 0.5 + 0.4 * size, attack: 0.2, peak: 0.3 + 0.12 * size, wet: 0.3 });
      tone(g, t, { type: "sawtooth", freq: 70, to: 180 - 60 * size, glide: 0.5, peak: 0.16, attack: 0.1, decay: 0.5 + 0.3 * size, filter: { freq: 500, to: 1400, q: 2 }, wet: 0.3 });
    },
    /** It arrives: an explosion, short for a fighter, wide and ringing for a mothership. */
    blast(g, t, o) {
      const size = Math.max(0, Math.min(1, o.size || 0));
      boom(g, t, { from: 160 - 60 * size, to: 45 - 10 * size, dur: 0.45 + 0.7 * size, peak: 0.55 + 0.2 * size, wet: 0.45 });
      boom(g, t, { from: 250 - 30 * size, to: 90, dur: 0.3 + 0.25 * size, peak: 0.28 + 0.16 * size, wet: 0.45 });     // the part of the blast a phone plays
      hiss(g, t, { freq: 1800, to: 400, q: 0.7, dur: 0.35 + 0.5 * size, peak: 0.4, wet: 0.5 });
      for (let i = 0; i < 6; i++) hiss(g, t + 0.05 + Math.random() * (0.3 + size * 0.5), { type: "highpass", freq: 2400 + Math.random() * 3000, dur: 0.04, peak: 0.1, pan: Math.random() - 0.5, wet: 0.3 });
      if (size > 0.5) bell(g, t + 0.04, { freq: 220, ratios: [1, 1.48, 2.09, 2.92], peak: 0.13, decay: 1.4, wet: 0.6 });
    },
    /** Asteroids cross the map: a rush of air, a rumble and a row of impacts. */
    storm(g, t) {
      hiss(g, t, { freq: 320, to: 1700, q: 0.8, dur: 1.2, attack: 0.9, peak: 0.5, wet: 0.4 });
      hiss(g, t + 1.1, { freq: 1700, to: 300, q: 0.8, dur: 1.3, attack: 0.05, peak: 0.5, wet: 0.5 });
      tone(g, t, { type: "triangle", freq: 80, to: 110, glide: 1.2, peak: 0.3, attack: 0.8, decay: 1.4, wet: 0.4 });
      for (let i = 0; i < 8; i++) boom(g, t + 0.5 + Math.random() * 1.5, { from: 150 + Math.random() * 60, to: 60, dur: 0.25, peak: 0.28, wet: 0.5 });
    },
    /** A comet boosts: a short breath of air that climbs, with a note on top. */
    boost(g, t) {
      const pan = (Math.random() - 0.5) * 1.2, freq = SCALE[Math.floor(Math.random() * 4)] / 2;
      hiss(g, t, { freq: 700, to: 2600, q: 1.6, dur: 0.2, attack: 0.05, peak: 0.26, pan: pan, wet: 0.3 });
      tone(g, t, { type: "triangle", freq: freq, to: freq * 1.5, glide: 0.16, peak: 0.11, attack: 0.02, decay: 0.16, pan: pan, wet: 0.3 });
    },
    /** A boost pad or a tailwind: the comet is pulled forward. */
    pad(g, t) {
      hiss(g, t, { freq: 500, to: 3200, q: 1.2, dur: 0.42, attack: 0.16, peak: 0.26, wet: 0.4 });
      [1, 1.5, 2].forEach(function (ratio, i) { tone(g, t + i * 0.03, { type: "triangle", freq: 440 * ratio, to: 660 * ratio, glide: 0.3, peak: 0.08 / (1 + i * 0.4), attack: 0.04, decay: 0.34, pan: (i - 1) * 0.4, wet: 0.5 }); });
    },
    /** Somebody lays a trap on the track: two dark notes and a click as it arms. */
    trap(g, t) {
      [311.1, 233.1].forEach(function (freq, i) {
        tone(g, t + i * 0.13, { type: "sawtooth", freq: freq, peak: 0.13, attack: 0.008, decay: 0.24, wet: 0.4, filter: { freq: 2400, to: 500, sweep: 0.24, q: 2 } });
        tone(g, t + i * 0.13, { type: "triangle", freq: freq / 2, peak: 0.12, attack: 0.008, decay: 0.26, wet: 0.3 });
      });
      hiss(g, t + 0.3, { type: "highpass", freq: 3200, dur: 0.035, peak: 0.16, wet: 0.2 });
      tone(g, t + 0.3, { freq: 1480, peak: 0.08, decay: 0.12, wet: 0.4 });
    },
    /** A comet flies into a trap: a crack, and its engine winds down as it tumbles. */
    spin(g, t) {
      hiss(g, t, { type: "highpass", freq: 2200, dur: 0.07, peak: 0.4, wet: 0.3 });
      boom(g, t, { from: 180, to: 70, dur: 0.3, peak: 0.42, wet: 0.35 });
      tone(g, t + 0.03, { type: "sawtooth", freq: 880, to: 150, glide: 0.75, peak: 0.16, attack: 0.01, decay: 0.8, wet: 0.45, filter: { freq: 3000, to: 500, sweep: 0.8, q: 3 } });
      for (let i = 0; i < 5; i++) tone(g, t + 0.12 + i * 0.13, { type: "triangle", freq: 620 - i * 70, peak: 0.07, decay: 0.09, pan: i % 2 ? 0.5 : -0.5, wet: 0.4 });
    },
    /** A shield takes a trap and breaks: glass that rings and scatters. */
    deflect(g, t) {
      bell(g, t, { freq: 587.3, ratios: [1, 1.5, 2.76, 4.1], peak: 0.24, decay: 1.1, wet: 0.6 });
      hiss(g, t, { freq: 4200, to: 900, q: 1.3, dur: 0.3, peak: 0.26, wet: 0.4 });
      for (let i = 0; i < 7; i++) tone(g, t + 0.04 + Math.random() * 0.4, { freq: 1800 + Math.random() * 2400, peak: 0.045, decay: 0.16, pan: Math.random() * 1.6 - 0.8, wet: 0.6 });
    },
    /** The lights go green: a bright chord of horns and the rush of the start. */
    go(g, t) {
      [392, 523.3, 659.3].forEach(function (freq, i) { brass(g, t, { freq: freq, dur: 0.55, peak: 0.24 - i * 0.05, pan: (i - 1) * 0.25 }); });
      bell(g, t, { freq: 1046.5, peak: 0.1, decay: 0.9, wet: 0.6 });
      hiss(g, t + 0.02, { freq: 400, to: 3000, q: 0.9, dur: 0.7, attack: 0.25, peak: 0.3, wet: 0.5 });
      boom(g, t, { from: 130, to: 55, dur: 0.3, peak: 0.36, wet: 0.3 });
    },
    /** A comet crosses the line: bells upwards; the winner gets the whole run and a drum under it. place 1, 2, 3 … */
    finish(g, t, o) {
      const first = (o.place || 1) === 1, notes = first ? [659.3, 830.6, 987.8, 1318.5] : [659.3, 987.8];
      notes.forEach(function (freq, i) { bell(g, t + i * 0.08, { freq: freq, peak: first ? 0.17 : 0.1, decay: first ? 1.4 : 0.7, pan: (i - 1.5) * 0.3, wet: 0.6 }); });
      hiss(g, t, { freq: 2400, to: 600, q: 0.9, dur: 0.4, peak: first ? 0.22 : 0.12, wet: 0.5 });
      if (first) boom(g, t, { from: 150, to: 55, dur: 0.4, peak: 0.42, wet: 0.4 });
    },
    /** A field is dug up: the spade in the ground, then a note that tells how warm it is. warmth 0 (cold), 1 (warm), 2 (hot). */
    dig(g, t, o) {
      const warmth = Math.max(0, Math.min(2, o.warmth || 0));
      hiss(g, t, { type: "lowpass", freq: 1400, to: 300, dur: 0.14, peak: 0.3, wet: 0.2 });
      tone(g, t, { type: "triangle", freq: 240, to: 150, glide: 0.1, peak: 0.16, decay: 0.12, wet: 0.2 });
      [[392], [440, 554.4], [659.3, 830.6, 987.8]][warmth].forEach(function (freq, i) {
        tone(g, t + 0.1 + i * 0.07, { type: "triangle", freq: freq, peak: 0.13, attack: 0.004, decay: 0.2 + warmth * 0.12, pan: (i - 1) * 0.3, wet: 0.4 + warmth * 0.1, filter: { freq: 3000, to: 900, sweep: 0.3 } });
        if (warmth === 2) bell(g, t + 0.1 + i * 0.07, { freq: freq * 2, peak: 0.05, decay: 0.6, wet: 0.6 });
      });
    },
    /** A small find: two coins ring. */
    coin(g, t) {
      bell(g, t, { freq: 1318.5, ratios: [1, 2.4, 3.9], peak: 0.15, decay: 0.5, pan: -0.2, wet: 0.5 });
      bell(g, t + 0.09, { freq: 1760, ratios: [1, 2.4, 3.9], peak: 0.17, decay: 0.8, pan: 0.2, wet: 0.6 });
    },
    /** A trap in the ground snaps shut. */
    snap(g, t) {
      hiss(g, t, { type: "highpass", freq: 2600, dur: 0.05, peak: 0.42, wet: 0.25 });
      tone(g, t, { type: "square", freq: 700, to: 180, glide: 0.09, peak: 0.12, decay: 0.12, wet: 0.3, filter: { freq: 2600, to: 600, sweep: 0.12 } });
      boom(g, t + 0.01, { from: 170, to: 70, dur: 0.22, peak: 0.34, wet: 0.3 });
      [466.2, 349.2].forEach(function (freq, i) { tone(g, t + 0.14 + i * 0.13, { type: "triangle", freq: freq, peak: 0.1, decay: 0.2, wet: 0.4 }); });
    },
    /** A gift lights up a row: a shimmer that runs across. */
    sweep(g, t) {
      hiss(g, t, { freq: 1800, to: 6200, q: 2.2, dur: 0.85, attack: 0.3, peak: 0.14, pan: 0, wet: 0.5 });
      [523.3, 659.3, 784, 987.8, 1174.7, 1568].forEach(function (freq, i) { tone(g, t + i * 0.1, { freq: freq, peak: 0.07, attack: 0.01, decay: 0.3, pan: -0.7 + i * 0.28, wet: 0.6 }); });
    },
    /** A bomb falls. */
    whistle(g, t) {
      tone(g, t, { freq: 1900, to: 520, glide: 0.5, peak: 0.13, attack: 0.03, decay: 0.48, wet: 0.3 });
      tone(g, t, { type: "triangle", freq: 1905, to: 500, glide: 0.5, peak: 0.05, attack: 0.03, decay: 0.48, wet: 0.3 });
    },
    /** The treasure is dug up: the lid creaks open, gold spills out, then the fanfare. */
    treasure(g, t) {
      tone(g, t, { type: "sawtooth", freq: 180, to: 420, glide: 0.4, peak: 0.07, attack: 0.05, decay: 0.4, wet: 0.3, filter: { freq: 900, to: 2400, sweep: 0.4, q: 3 } });
      for (let i = 0; i < 12; i++) bell(g, t + 0.3 + i * 0.04 + Math.random() * 0.02, { freq: 1046.5 * Math.pow(2, Math.floor(Math.random() * 8) / 6), ratios: [1, 2.4, 3.9], peak: 0.045, decay: 0.4, pan: Math.random() * 1.4 - 0.7, wet: 0.5 });
      hiss(g, t + 0.3, { type: "highpass", freq: 5000, dur: 0.7, attack: 0.1, peak: 0.04, wet: 0.5 });
      triumph(g, t + 1.05);                                // once the coins have rung out, so the two do not pile up
    },
    /** No energy left to dig: a dull knock. */
    empty(g, t) {
      tone(g, t, { type: "triangle", freq: 300, to: 220, glide: 0.08, peak: 0.16, decay: 0.12, wet: 0.2 });
      tone(g, t + 0.11, { type: "triangle", freq: 240, to: 190, glide: 0.08, peak: 0.13, decay: 0.14, wet: 0.2 });
    },
    /** The energy is filled up: four soft notes upwards. */
    refill(g, t) {
      [392, 523.3, 659.3, 784].forEach(function (freq, i) { tone(g, t + i * 0.06, { type: "triangle", freq: freq, peak: 0.1, attack: 0.01, decay: 0.24, pan: -0.3 + i * 0.2, wet: 0.5 }); });
      hiss(g, t, { freq: 900, to: 3200, q: 1.5, dur: 0.4, attack: 0.2, peak: 0.07, wet: 0.5 });
    },
    /** Bricks are laid: a clack of fired clay, a little different every time. */
    brick(g, t) {
      const pan = (Math.random() - 0.5) * 1.1, freq = 520 + Math.random() * 260;
      hiss(g, t, { freq: freq * 3, q: 2.5, dur: 0.045, peak: 0.2, pan: pan, wet: 0.15 });
      tone(g, t, { type: "triangle", freq: freq, to: freq * 0.8, glide: 0.05, peak: 0.12, decay: 0.07, pan: pan, wet: 0.2 });
      tone(g, t + 0.06, { type: "triangle", freq: freq * 1.26, to: freq, glide: 0.05, peak: 0.08, decay: 0.07, pan: -pan, wet: 0.2 });
    },
    /** A floor is finished: it settles, and two warm notes say so. */
    floor(g, t) {
      boom(g, t, { from: 150, to: 70, dur: 0.22, peak: 0.3, wet: 0.3 });
      hiss(g, t, { freq: 900, to: 300, q: 1, dur: 0.16, peak: 0.16, wet: 0.3 });
      [392, 587.3].forEach(function (freq, i) { tone(g, t + 0.08 + i * 0.1, { type: "triangle", freq: freq, peak: 0.13, attack: 0.008, decay: 0.34, pan: i ? 0.25 : -0.25, wet: 0.5, filter: { freq: 2800, to: 900, sweep: 0.3 } }); });
    },
    /** A gifted floor: glass and brass, wider the finer the floor is. size 0 to 1. */
    grand(g, t, o) {
      const size = Math.max(0, Math.min(1, o.size || 0)), notes = [523.3, 659.3, 784, 1046.5].slice(0, 2 + Math.round(size * 2));
      boom(g, t, { from: 140, to: 60, dur: 0.3 + size * 0.3, peak: 0.28 + size * 0.1, wet: 0.4 });
      notes.forEach(function (freq, i) { bell(g, t + 0.06 + i * 0.09, { freq: freq, peak: 0.13, decay: 0.9 + size * 0.8, pan: (i - 1.5) * 0.3, wet: 0.6 }); });
      if (size > 0.5) [261.6, 392].forEach(function (freq, i) { brass(g, t + 0.1, { freq: freq, dur: 0.7, peak: 0.12 - i * 0.03, pan: i ? 0.2 : -0.2 }); });
      hiss(g, t + 0.05, { type: "highpass", freq: 5200, dur: 0.7 + size * 0.5, attack: 0.1, peak: 0.05, wet: 0.6 });
    },
    /** The floor chat voted for is built: a run of bells upwards. */
    voted(g, t) {
      boom(g, t, { from: 150, to: 70, dur: 0.22, peak: 0.26, wet: 0.3 });
      [587.3, 740, 880, 1174.7, 1480].forEach(function (freq, i) { bell(g, t + 0.05 + i * 0.07, { freq: freq, peak: 0.1, decay: 0.8, pan: -0.5 + i * 0.25, wet: 0.6 }); });
    },
    /** A vote is cast: a small wooden click. */
    vote(g, t) {
      const freq = [659.3, 784, 987.8][Math.floor(Math.random() * 3)];
      tone(g, t, { type: "triangle", freq: freq, peak: 0.1, decay: 0.08, pan: (Math.random() - 0.5) * 0.8, wet: 0.25 });
      hiss(g, t, { type: "highpass", freq: 3500, dur: 0.02, peak: 0.05, wet: 0.1 });
    },
    /** A viewer holds the tower: a rope pulled tight. */
    brace(g, t) {
      tone(g, t, { type: "sawtooth", freq: 196, to: 261.6, glide: 0.16, peak: 0.1, attack: 0.02, decay: 0.2, wet: 0.3, filter: { freq: 700, to: 1800, sweep: 0.18, q: 2.5 } });
      tone(g, t + 0.14, { type: "triangle", freq: 523.3, peak: 0.09, decay: 0.16, wet: 0.4 });
      hiss(g, t, { freq: 1200, to: 2400, q: 2, dur: 0.14, attack: 0.06, peak: 0.08, wet: 0.2 });
    },
    /** A storm is announced: wind far away and a horn that calls twice. */
    warning(g, t) {
      hiss(g, t, { freq: 300, to: 900, q: 0.8, dur: 1.8, attack: 1.2, peak: 0.22, wet: 0.5 });
      [0, 0.55].forEach(function (later) { brass(g, t + later, { freq: 233.1, dur: 0.38, peak: 0.24, pan: -0.1 }); brass(g, t + later, { freq: 349.2, dur: 0.38, peak: 0.14, pan: 0.2 }); });
      tone(g, t, { type: "triangle", freq: 70, to: 95, glide: 1.4, peak: 0.2, attack: 0.9, decay: 1, wet: 0.4 });
    },
    /** The storm crosses the scene: gusts that howl, and thunder twice. */
    gale(g, t) {
      [0, 0.9, 1.7].forEach(function (later, i) { hiss(g, t + later, { freq: 500 + i * 120, to: 1900 - i * 200, q: 1.6, dur: 1.5, attack: 0.6, peak: 0.46, pan: i - 1, wet: 0.5 }); });
      tone(g, t, { type: "sawtooth", freq: 310, to: 520, glide: 1.2, peak: 0.1, attack: 0.7, decay: 1.6, wet: 0.6, filter: { type: "bandpass", freq: 900, to: 1600, sweep: 1.6, q: 6 } });
      [0.12, 1.35].forEach(function (later) {
        hiss(g, t + later, { type: "highpass", freq: 2400, dur: 0.06, peak: 0.4, wet: 0.4 });
        boom(g, t + later + 0.03, { from: 150, to: 55, dur: 0.7, peak: 0.3, wet: 0.6 });       // thunder a phone can play: more crack and roll than depth
        hiss(g, t + later + 0.05, { freq: 900, to: 260, q: 0.7, dur: 1.1, peak: 0.3, wet: 0.6 });
      });
    },
    /** Floors come down: stone that breaks and rolls. */
    crumble(g, t) {
      for (let i = 0; i < 7; i++) boom(g, t + i * 0.11 + Math.random() * 0.05, { from: 170 + Math.random() * 70, to: 60, dur: 0.22, peak: 0.34 - i * 0.03, wet: 0.45 });
      hiss(g, t, { freq: 1400, to: 300, q: 0.7, dur: 1, peak: 0.34, wet: 0.5 });
      [392, 311.1, 233.1].forEach(function (freq, i) { tone(g, t + 0.5 + i * 0.16, { type: "triangle", freq: freq, peak: 0.11, decay: 0.3, wet: 0.5 }); });
    },
    /** The tower held: the wind falls away and a bright chord stands. */
    held(g, t) {
      hiss(g, t, { freq: 1600, to: 400, q: 0.9, dur: 0.8, peak: 0.2, wet: 0.5 });
      [392, 523.3, 659.3, 784].forEach(function (freq, i) { tone(g, t + 0.1 + i * 0.06, { type: "triangle", freq: freq, peak: 0.12, attack: 0.02, decay: 1, pan: (i - 1.5) * 0.3, wet: 0.6, filter: { freq: 800, to: 3200, sweep: 0.5 } }); });
      bell(g, t + 0.3, { freq: 1568, peak: 0.09, decay: 1.4, wet: 0.7 });
    },
    /** A question appears: three soft notes that ask. */
    ask(g, t) {
      [523.3, 659.3, 587.3].forEach(function (freq, i) { tone(g, t + i * 0.09, { type: "triangle", freq: freq, peak: 0.11, attack: 0.008, decay: 0.26, pan: (i - 1) * 0.3, wet: 0.5, filter: { freq: 2600, to: 900, sweep: 0.25 } }); });
      hiss(g, t, { freq: 2400, to: 5200, q: 2, dur: 0.3, attack: 0.12, peak: 0.05, wet: 0.5 });
    },
    /** The answer is shown: a short roll, then the chord that settles it. */
    reveal(g, t) {
      for (let i = 0; i < 5; i++) hiss(g, t + i * 0.045, { freq: 1500 + i * 180, q: 2.2, dur: 0.04, peak: 0.1 + i * 0.02, wet: 0.2 });
      [523.3, 659.3, 784, 1046.5].forEach(function (freq, i) { tone(g, t + 0.26 + i * 0.02, { type: "triangle", freq: freq, peak: 0.12, attack: 0.006, decay: 0.7, pan: (i - 1.5) * 0.3, wet: 0.55, filter: { freq: 3400, to: 1000, sweep: 0.6 } }); });
      bell(g, t + 0.27, { freq: 1568, peak: 0.08, decay: 0.9, wet: 0.6 });
    },
    /** The last seconds of a round: a soft tick, higher on the very last ones. */
    tick(g, t, o) {
      const freq = o.last ? 1318.5 : 880;
      tone(g, t, { freq: freq, peak: 0.12, decay: 0.09, wet: 0.2 });
      tone(g, t, { type: "triangle", freq: freq / 2, peak: 0.06, decay: 0.07, wet: 0.2 });
    },
    /** A disc drops into the board: a clack, lower the deeper it falls. */
    disc(g, t, o) {
      const pitch = 1 + (o.row || 0) * 0.07;
      tone(g, t, { type: "triangle", freq: 330 * pitch, to: 220 * pitch, glide: 0.06, peak: 0.2, decay: 0.12, wet: 0.2 });
      hiss(g, t, { freq: 2200, to: 900, q: 1.2, dur: 0.05, peak: 0.16, wet: 0.15 });
      tone(g, t + 0.09, { type: "triangle", freq: 300 * pitch, to: 230 * pitch, glide: 0.04, peak: 0.08, decay: 0.07, wet: 0.2 });      // it bounces once
    },
    /** A code is tried on the vault: the dial ratchets round. */
    dial(g, t) {
      for (let i = 0; i < 6; i++) {
        hiss(g, t + i * 0.05, { freq: 2600 - i * 120, q: 3, dur: 0.03, peak: 0.13, wet: 0.15 });
        tone(g, t + i * 0.05, { type: "triangle", freq: 420 + i * 22, peak: 0.07, decay: 0.045, wet: 0.15 });
      }
    },
    /** The vault's answer: a bright note for every digit in its place, a dull one for every digit that is somewhere else. */
    pegs(g, t, o) {
      const exact = o.exact || 0, near = o.near || 0;
      for (let i = 0; i < exact; i++) bell(g, t + i * 0.1, { freq: 1046.5 * Math.pow(1.122, i), peak: 0.1, decay: 0.5, wet: 0.5 });
      for (let i = 0; i < near; i++) tone(g, t + (exact + i) * 0.1, { type: "triangle", freq: 392, peak: 0.1, decay: 0.16, wet: 0.3 });
      if (!exact && !near) tone(g, t, { type: "triangle", freq: 220, to: 165, glide: 0.2, peak: 0.12, decay: 0.3, wet: 0.3 });
    },
    /** The vault opens: the bolts draw back one by one, the door swings, and gold rings out. */
    unlock(g, t) {
      for (let i = 0; i < 4; i++) boom(g, t + i * 0.13, { from: 300, to: 150, dur: 0.12, peak: 0.24, wet: 0.2 });
      hiss(g, t + 0.6, { freq: 500, to: 2400, q: 0.8, dur: 0.7, attack: 0.3, peak: 0.15, wet: 0.5 });
      [523.3, 659.3, 784, 1046.5, 1318.5].forEach(function (freq, i) { bell(g, t + 0.95 + i * 0.07, { freq: freq, peak: 0.12, decay: 1.6, pan: (i - 2) * 0.3, wet: 0.7 }); });
    },
    /** The vault stays shut: the bolts fall back in and an alarm bleats twice. */
    locked(g, t) {
      boom(g, t, { from: 220, to: 90, dur: 0.35, peak: 0.32, wet: 0.3 });
      for (let i = 0; i < 2; i++) tone(g, t + 0.25 + i * 0.28, { type: "sawtooth", freq: 466, to: 370, glide: 0.2, peak: 0.1, attack: 0.01, decay: 0.22, wet: 0.3, filter: { freq: 2200, to: 900, sweep: 0.2 } });
    },
  };

  // ── The quiet background ────────────────────────────────────────────────
  function still() {
    if (!bed) return;
    const old = bed, now = tune.ac.currentTime;
    bed = null;
    clearInterval(old.pulse);
    old.amp.gain.cancelScheduledValues(now);
    old.amp.gain.setTargetAtTime(0, now, 0.4);
    setTimeout(function () { old.sources.forEach(function (source) { try { source.stop(); } catch (error) { /* already over */ } }); }, 2500);
  }
  function mood(level, note) {
    if (!live || !tuneful() || !level) { still(); return; }
    const g = band(), now = g.ac.currentTime, root = note || 55;
    if (bed && bed.root !== root) still();
    if (!bed) {
      const amp = g.ac.createGain(), filter = g.ac.createBiquadFilter(), drift = g.ac.createOscillator(), reach = g.ac.createGain(), wind = g.ac.createBufferSource(), band = g.ac.createBiquadFilter(), breeze = g.ac.createGain();
      const sources = [[root, "sawtooth", -4], [root * 1.498, "sawtooth", 5], [root / 2, "sine", 0]].map(function (voice) {
        const osc = g.ac.createOscillator();
        osc.type = voice[1]; osc.frequency.value = voice[0]; osc.detune.value = voice[2];
        osc.connect(filter); osc.start();
        return osc;
      });
      filter.type = "lowpass"; filter.Q.value = 0.9; filter.frequency.value = 120;
      drift.frequency.value = 0.07; reach.gain.value = 26;            // the drone breathes very slowly
      drift.connect(reach); reach.connect(filter.frequency); drift.start();
      wind.buffer = g.noise; wind.loop = true;
      band.type = "bandpass"; band.frequency.value = 380; band.Q.value = 0.5; breeze.gain.value = 0.16;
      wind.connect(band); band.connect(breeze); breeze.connect(amp); wind.start();
      amp.gain.value = 0;
      filter.connect(amp);
      out(g, amp, 0, 0.5);
      bed = { amp: amp, filter: filter, sources: sources.concat([drift, wind]), root: root, level: 0, pulse: 0 };
    }
    if (bed.level === level) return;
    bed.level = level;
    bed.amp.gain.setTargetAtTime([0, 0.05, 0.065, 0.08][level], now, 1.2);
    bed.filter.frequency.setTargetAtTime([0, 125, 200, 310][level], now, 1.5);
    clearInterval(bed.pulse);
    if (level === 3) {                                                 // the last stretch has a heartbeat
      const beat = function () {
        if (!bed || !tuneful()) return;
        const at = g.ac.currentTime + 0.02;
        tone(g, at, { freq: 58, to: 40, peak: 0.3, attack: 0.006, decay: 0.16, wet: 0.2 });
        tone(g, at + 0.21, { freq: 52, to: 38, peak: 0.2, attack: 0.006, decay: 0.14, wet: 0.2 });
      };
      bed.pulse = setInterval(beat, 860);
    }
  }

  // ── What a game calls ───────────────────────────────────────────────────
  function loud(volume) { return Math.pow(Math.max(0, Math.min(100, volume)) / 100, 1.6); }
  function loudness() { return prefs.on ? loud(prefs.volume) : 0; }
  function tuneful() { return !!prefs.music && prefs.musicVolume > 0; }     // whether there is music at all
  /** How loud the music is: [how hard it is driven into its ceiling, its volume]. 70 is what 100 was up to version 2.3.1, because next to the sounds of a game nobody heard it (the
      owner, 24 Dec 2026). What is above 70 goes in before the ceiling, which bends, so the loudest music does not break. */
  function musical() { const v = tuneful() ? loud(prefs.musicVolume) / loud(70) : 0; return [Math.max(1, v), Math.min(1, v)]; }
  /** The path of the music. It is only built once there is any. */
  function band() {
    if (!tune) { tune = graph(live.ac, live.end, live); const v = musical(); tune.push.gain.value = v[0]; tune.master.gain.value = v[1]; }
    return tune;
  }
  function ready() {
    if (!Context) return null;
    if (!live) {
      const ac = new Context();
      live = graph(ac, roof(ac));
      live.master.gain.value = loudness();
      const wake = function () { if (live.ac.state === "suspended") live.ac.resume(); };
      ["pointerdown", "keydown", "touchstart"].forEach(function (name) { window.addEventListener(name, wake, { passive: true }); });   // a browser tab stays silent until it is touched; OBS plays at once
    }
    if (live.ac.state === "suspended") live.ac.resume().catch(function () { /* waits for a touch */ });
    return live;
  }
  // ── Recorded sounds ─────────────────────────────────────────────────────
  const elsewhere = {}, takes = {}, under = { amp: null, level: 0, name: "", asked: 0, run: 0, timer: 0, playing: [] };      // the recorded bed: what plays, and what the game asked for
  function take(g, name) {                                       // a recording, fetched once and kept
    if (!takes[name]) {
      takes[name] = fetch(elsewhere[name] || "/static/sounds/play/" + name + ".mp3").then(function (response) { return response.arrayBuffer(); })
        .then(function (bytes) { return g.ac.decodeAudioData(bytes); }).catch(function () { return null; });
    }
    return takes[name];
  }
  const SFX = {
    names: Object.keys(SOUNDS),
    /** "running" while sound can be heard, "suspended" while the browser still waits for a touch, "idle" before the first sound. */
    state() { return live ? live.ac.state : "idle"; },
    setup(options) {
      Object.assign(prefs, options || {});
      if (!live) return;
      live.master.gain.setTargetAtTime(loudness(), live.ac.currentTime, 0.05);
      if (tune) { const v = musical(); tune.push.gain.setTargetAtTime(v[0], live.ac.currentTime, 0.05); tune.master.gain.setTargetAtTime(v[1], live.ac.currentTime, 0.05); }
      if (!tuneful()) still(); else if (hummed && !bed) SFX.mood(hummed[0], hummed[1]);
      if (under.name) SFX.bed(under.name, under.asked);           // the bed obeys the switch at once, not when the game's mood changes next
    },
    hear(sound, audible) { SFX.setup({ on: sound.on && audible, volume: sound.volume, music: sound.music && audible, musicVolume: sound.music_volume }); },
    play(name, options) {
      if (!prefs.on || !SOUNDS[name]) return null;
      const g = ready();
      if (!g || g.ac.state !== "running") return null;
      if (name === "tap" || name === "capture" || name === "boost" || name === "brick" || name === "vote") {  // a hundred taps a second would be a wall of sound
        const now = performance.now();
        taps = taps.filter(function (at) { return now - at < 500; });
        if (taps.length >= 9) return null;
        taps.push(now);
      }
      return SOUNDS[name](g, g.ac.currentTime + 0.012, options || {}) || null;
    },
    mood(level, note) { hummed = [level, note]; if (tuneful() && level) ready(); if (live && live.ac.state === "running") mood(level, note); },
    /** Where a recording lies that is not part of the app: a level that is sold brings its own (HOME.unlock). */
    from(name, url) { if (elsewhere[name] !== url) { elsewhere[name] = url; delete takes[name]; } },
    /** A recorded sound, through the same hall and the same volume as the other sounds of the game. options: gain, rate (pitch), pan, wet. */
    sample(name, options) {
      if (!prefs.on) return;
      const g = ready(), o = options || {};
      if (!g || g.ac.state !== "running") return;
      take(g, name).then(function (buffer) {
        if (!buffer || !prefs.on) return;
        const source = g.ac.createBufferSource(), amp = g.ac.createGain();
        source.buffer = buffer;
        source.playbackRate.value = o.rate || 1;
        amp.gain.value = o.gain === undefined ? 1 : o.gain;
        source.connect(amp);
        out(g, amp, o.pan, o.wet === undefined ? 0.2 : o.wet);
        source.start();
      });
    },
    /** A recorded sound that runs on and follows what happens: brushes that work harder, a motor that turns faster. The file repeats
        after exactly six seconds (or as many as are said) and carries a little more at both ends (scripts/game_sounds.py), so it turns round without a seam. */
    voice(name, seconds) {
      const g = ready(), handle = { set() {}, stop() {} };
      if (!g) return handle;
      const amp = g.ac.createGain();
      let source = null;
      amp.gain.value = 0;
      out(g, amp, 0, 0.08);
      take(g, name).then(function (buffer) {
        if (!buffer) return;
        source = g.ac.createBufferSource();
        Object.assign(source, { buffer: buffer, loop: true, loopStart: 0.1, loopEnd: 0.1 + (seconds || 6) });
        source.connect(amp);
        source.start(0, 0.1);
      });
      handle.set = function (level, rate) {
        amp.gain.setTargetAtTime(prefs.on ? Math.max(0, level) : 0, g.ac.currentTime, 0.14);
        if (source && rate) source.playbackRate.setTargetAtTime(rate, g.ac.currentTime, 0.25);
      };
      handle.stop = function () { amp.gain.setTargetAtTime(0, g.ac.currentTime, 0.1); if (source) source.stop(g.ac.currentTime + 0.6); };
      return handle;
    },
    /** The recorded bed under a game. It is played over itself, a new start before the last one ends, so it has no seam. level 0 stops it. */
    bed(name, level) {
      const wanted = tuneful() ? level || 0 : 0;
      under.name = name; under.asked = level || 0;
      if (!wanted) {
        if (!under.level) return;
        const over = under.playing.splice(0), end = under.amp.context.currentTime + 4;
        under.level = 0; under.run += 1; clearTimeout(under.timer);
        under.amp.gain.setTargetAtTime(0, under.amp.context.currentTime, 0.8);
        over.forEach(function (source) { source.stop(end); });     // when it has faded away
        under.amp = null;                                          // a new start gets a way of its own, so it cannot bring the old one back
        return;
      }
      const g = ready();
      if (!g || g.ac.state !== "running") return;
      if (!under.amp) { under.amp = g.ac.createGain(); under.amp.gain.value = 0; under.amp.connect(band().dry); }
      under.amp.gain.setTargetAtTime(wanted, g.ac.currentTime, 1.2);
      if (under.level) { under.level = wanted; return; }
      under.level = wanted;
      const run = under.run, way = under.amp;
      take(g, name).then(function (buffer) {
        if (!buffer) return;
        const lap = 3, again = function () {
          if (run !== under.run) return;                           // it was switched off meanwhile
          const source = g.ac.createBufferSource(), fade = g.ac.createGain(), now = g.ac.currentTime;
          source.buffer = buffer;
          fade.gain.setValueAtTime(0, now); fade.gain.linearRampToValueAtTime(1, now + lap);
          fade.gain.setValueAtTime(1, now + buffer.duration - lap); fade.gain.linearRampToValueAtTime(0, now + buffer.duration);
          source.connect(fade); fade.connect(way);
          source.start(now);
          under.playing = under.playing.slice(-1).concat(source);
          under.timer = setTimeout(again, (buffer.duration - lap) * 1000);
        };
        again();
      });
    },
    /** The players of a tune (static/js/music.js): single recorded notes at the moment they are due, through one gentle low pass, so nothing in the music is ever shrill. It is silent
        while the streamer has switched the music off. A signal (what the band plays for a gift) belongs to the sounds of the game and has their volume. With a graph of its own (render) it
        plays into a buffer. */
    band(own) {
      let g = own || null, door = null, veil = null, amp = null, bell = null;
      const kept = {}, open = function () {
        if (!g) g = ready();
        if (!g) return false;
        if (door) return true;
        door = g.ac.createGain(); veil = g.ac.createBiquadFilter(); amp = g.ac.createGain();
        const send = g.ac.createGain(), far = g.ac.createGain(), way = own || band(), mild = g.ac.createBiquadFilter();
        veil.type = mild.type = "lowpass"; veil.frequency.value = 3000; mild.frequency.value = 3400; veil.Q.value = mild.Q.value = 0.3; amp.gain.value = own ? 1 : 0; send.gain.value = far.gain.value = 0.30;
        door.connect(veil); veil.connect(amp); amp.connect(way.dry); amp.connect(send); send.connect(way.send);
        bell = g.ac.createGain(); bell.connect(mild); mild.connect(g.dry); mild.connect(far); far.connect(g.send);
        return true;
      };
      return {
        /** Whether music is wanted, and whether it can be heard already (a browser tab waits for the first touch). */
        on: function () { return !!own || tuneful(); },
        awake: function () { return !!own || (open() && g.ac.state === "running"); },
        now: function () { return g ? g.ac.currentTime : 0; },
        load: function (names) { if (!open()) return Promise.resolve(); return Promise.all(names.map(function (name) { return take(g, name).then(function (buffer) { kept[name] = buffer; }); })); },
        volume: function (level, seconds) { if (open()) amp.gain.setTargetAtTime(level, g.ac.currentTime, seconds || 0.4); },
        soft: function (hz, seconds) { if (open()) veil.frequency.setTargetAtTime(hz, g.ac.currentTime, seconds || 0.5); },
        /** One note: which recording, where in it and how much of it; { at, rate, gain, rise, fall, pan, signal }. */
        play: function (name, from, long, o) {
          const buffer = kept[name];
          if (!buffer || !door) return;
          const at = Math.max(g.ac.currentTime, o.at), source = g.ac.createBufferSource(), level = g.ac.createGain(), rate = o.rate || 1, last = Math.min(long / rate, o.long || 99), rise = Math.min(o.rise || 0.004, last / 2), fall = Math.min(o.fall || 0.12, last / 2);
          source.buffer = buffer; source.playbackRate.value = rate;
          level.gain.setValueAtTime(0, at); level.gain.linearRampToValueAtTime(o.gain, at + rise); level.gain.setValueAtTime(o.gain, at + last - fall); level.gain.linearRampToValueAtTime(0, at + last);
          source.connect(level);
          let end = level;
          if (o.pan && g.ac.createStereoPanner) { end = g.ac.createStereoPanner(); end.pan.value = o.pan; level.connect(end); }
          end.connect(o.signal ? bell : door);
          source.start(at, from); source.stop(at + last + 0.02);
        },
      };
    },
    /** The path of all sounds in a buffer instead of speakers: for checking the music. */
    studio: function (seconds) { const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext; return graph(new Offline(2, Math.ceil(44100 * seconds), 44100)); },
    /** The sound as a buffer, without speakers: for checking levels. */
    render(name, options, seconds) {
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext, ac = new Offline(2, Math.ceil(44100 * (seconds || 3)), 44100);
      SOUNDS[name](graph(ac), 0.02, options || {});
      return ac.startRendering();
    },
  };
  window.SFX = SFX;
})();
