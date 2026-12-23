/* What the band of static/js/music.js plays in each place of VacuumAdventure: a tune, instruments, a key and a pace that belong there. How a theme is written stands at the
   head of music.js. All tunes were written for this game. Calm: hardly one is faster than a walk, and what sounds in the place itself (the piano of the play centre, the
   haunted one in the old house) is in the same key.

   HOME.TUNES.living …        one theme for every place; a place without one gets the living room's */
(function () {
  "use strict";
  const HOME = window.HOME = window.HOME || {};
  HOME.TUNES = {
    // an evening at home: a felt piano, strings behind it
    living: { level: 0.69, key: 53, scale: "major", pace: 64, chords: "0.0246 5 3.0246 4 0.0246 2 3.0246 4.034", tune: "4:1.5 2:0.5 4:2 | 5:1 4:1 2:2 | 3:1.5 5:0.5 7:1 5:1 | 4:3 -:1 | 4:1.5 2:0.5 4:1 7:1 | 8:1 7:1 4:2 | 5:1 3:1 2:1 1:1 | 1:2 0:2",
      pad: ["celli", 0.30, 55], pluck: ["piano", 0.50, 48, ["0.2.3.2.", "0..2.3.4", "0.3.2.3."]], bass: ["bass", 0.42, "r......."], lead: ["clarinet", 0.30, 12], second: ["viola", 0.16, 0], beat: [["brush", 0.22, "x.o.x.o."], ["kick", 0.3, "x...x...", 0.45]] },
    garden: { level: 0.72, key: 55, scale: "major", pace: 74, chords: "0 3 0 4 5 3 0 4", tune: "2:0.5 3:0.5 4:1 4:1 7:1 | 5:1 3:1 5:2 | 4:0.5 3:0.5 2:1 4:1 2:1 | 1:3 -:1 | 5:0.5 6:0.5 7:1 7:1 5:1 | 5:1 3:1 5:2 | 4:1 2:1 1:1 2:1 | 1:2 4:2",
      pad: ["viola", 0.16, 57], pluck: ["ukulele", 0.44, 60, ["0.2.1.2.", "0.23.2.1", "0.3.2.3."]], bass: ["bass", 0.40, "r...5..."], lead: ["flute", 0.26, 12], second: ["clarinet", 0.15, 0], beat: [["shaker", 0.16, "xoxoxoxo"], ["cajon", 0.3, "x...o.x.", 0.45]] },
    // a zither, few notes, much room between them
    japan: { level: 1.32, key: 50, scale: "insen", pace: 52, chords: "0.023 2.023 0.023 3.024", tune: "3:3 4:1 | 5:2 3:2 | 2:1 1:1 0:2 | -:4 | 3:2 4:1 5:1 | 6:3 5:1 | 4:1 3:1 2:2 | 3:4",
      pad: ["bowed", 0.14, 60], pluck: ["koto", 0.50, 50, ["0...2.3.", "0.2...4.", "..1.3...", "0......."]], lead: ["flute", 0.24, 12], beat: [["frame", 0.40, "x......o"], ["block", 0.18, "....x...", 0.5]] },
    // what a supermarket plays between two announcements, only played by people
    market: { level: 0.54, key: 50, scale: "major", pace: 88, chords: "0.0246 0.0246 1.0246 4.0246 2.0246 5.0246 1.0246 4.0246", tune: "-:0.5 4:0.5 6:1 5:0.5 4:0.5 2:1 | 2:3 -:1 | -:0.5 3:0.5 5:1 4:0.5 3:0.5 1:1 | 1:3 -:1 | -:0.5 4:0.5 6:1 8:1 6:1 | 5:1.5 4:0.5 2:2 | 3:1 5:1 4:1 3:1 | 4:3 -:1",
      pad: ["viola", 0.12, 60], pluck: ["guitar", 0.44, 50, ["0.2..3.2", "0..2.3.1", "0.23..2."]], bass: ["bass", 0.44, "r..5r..5", true], lead: ["vibes", 0.30, 12], second: ["clarinet", 0.12, 0], beat: [["shaker", 0.10, "xoxoxoxo", 0], ["stick", 0.20, "x..x..x."], ["conga", 0.24, "..x...xx", 0.45]] },
    // a waltz for the old shop: an accordion somewhere at the back
    corner: { level: 0.74, key: 57, scale: "harmonic", beats: 3, pace: 96, chords: "0 3 4 0 5 3 4.0246 0", tune: "4:2 7:1 | 8:1 7:1 5:1 | 6:2 4:1 | 4:3 | 7:2 5:1 | 5:1 3:1 5:1 | 4:1 6:1 8:1 | 7:3",
      pad: ["viola", 0.12, 57], pluck: ["piano", 0.40, 52, ["..2.3.", "..1.3.", "..2.4."]], bass: ["pizz", 0.44, "r.....", true], lead: ["accordion", 0.28, 0], second: ["clarinet", 0.13, 0], beat: [["brush", 0.20, "x.o.o."], ["tambourine", 0.14, "..x.x.", 0.5]] },
    // a music box with wooden flutes; the piano in its floor stands in C as well
    play: { level: 0.77, key: 60, scale: "major", pace: 84, chords: "0 4 5 3 0 3 4 0", tune: "0:0.5 2:0.5 4:1 2:1 4:1 | 1:0.5 2:0.5 4:1 4:2 | 5:0.5 4:0.5 2:1 0:1 2:1 | 3:3 -:1 | 4:0.5 2:0.5 4:1 7:1 4:1 | 5:1 3:1 5:2 | 4:0.5 3:0.5 1:1 4:1 1:1 | 0:3 -:1",
      pad: ["viola", 0.12, 60], pluck: ["kalimba", 0.42, 60, ["0.2.3.2.", "0.3.2.4.", "0.2.1.3."]], bass: ["pizz", 0.38, "r...5..."], lead: ["recorder", 0.20, 0], second: ["marimba", 0.22, 0], beat: [["block", 0.16, "x..x..x."], ["cajon", 0.28, "x...o...", 0.45]] },
    pool: { level: 0.74, key: 51, scale: "lydian", pace: 70, chords: "0.0246 1 0.0246 4", tune: "4:2 2:1 4:1 | 5:3 -:1 | 6:1.5 4:0.5 2:2 | 1:3 -:1 | 4:2 6:1 7:1 | 8:2 5:2 | 6:1 4:1 2:1 1:1 | 2:3 -:1",
      pad: ["bowed", 0.18, 62], pluck: ["ukulele", 0.40, 60, ["0.2.3.2.", "0..2..3.", "0.3.2.1."]], bass: ["bass", 0.42, "r.....5."], lead: ["steel", 0.36, 12], second: ["vibes", 0.16, 0], beat: [["shaker", 0.15, "xoxoxoxo"], ["bongo", 0.22, "x..x.ox.", 0.45]] },
    snow: { level: 0.72, key: 50, scale: "major", beats: 3, pace: 84, chords: "0 4 5 3 0 3 4 0", tune: "0:1 2:1 4:1 | 4:2 3:1 | 2:1 4:1 7:1 | 5:3 | 4:1.5 2:0.5 4:1 | 5:1 3:1 2:1 | 1:2 4:1 | 0:3",
      pad: ["violins", 0.13, 62], pluck: ["harp", 0.42, 55, ["0.2.3.", "0.3.2.", "0.2.4."]], bass: ["bass", 0.38, "r....."], lead: ["horn", 0.32, 0], second: ["clarinet", 0.14, 0], beat: [["bells", 0.12, "x.o.o.", 0], ["frame", 0.30, "x.....", 0.4]] },
    // skaters go round in three
    ice: { level: 0.73, key: 57, scale: "major", beats: 3, pace: 100, chords: "0 0 1 4 1 4 0 4.0246", tune: "4:2 5:1 | 4:2 2:1 | 3:2 4:1 | 3:3 | 1:1 3:1 5:1 | 6:2 5:1 | 4:1 2:1 4:1 | 1:3",
      pad: ["violins", 0.13, 64], pluck: ["vibes", 0.26, 57, ["..2.3.", "..1.2.", "..3.2."]], bass: ["pizz", 0.44, "r.....", true], lead: ["clarinet", 0.28, 0], second: ["violins", 0.12, 0], beat: [["brush", 0.18, "x.o.o."], ["triangle", 0.10, "x.....", 0.5]] },
    // hammered strings, a reed and a frame drum that has been going since the pharaohs
    egypt: { level: 0.91, key: 50, scale: "hijaz", pace: 72, chords: "0.047 0.047 1 0.047 3 1 6 0.047", tune: "4:1.5 5:0.5 4:1 3:1 | 2:1 1:1 0:2 | 1:1 2:1 3:1 4:1 | 4:3 -:1 | 7:1.5 6:0.5 5:1 4:1 | 5:1 3:1 2:2 | 3:0.5 2:0.5 1:1 2:1 1:1 | 0:3 -:1",
      pad: ["celli", 0.26, 50], pluck: ["khim", 0.36, 50, ["0...2.1.", "0.1.2...", "0..2.3.2"]], lead: ["oboe", 0.22, 12], second: ["khim", 0.18, 12], beat: [["frame", 0.22, "x.o.xo.o", 0], ["conga", 0.26, "x..xx.x.", 0.4], ["tambourine", 0.12, "..x...x.", 0.6]] },
    // hardly anything: it is the moon
    moon: { level: 0.93, key: 52, scale: "lydian", pace: 50, chords: "0.0246 1 0.0246 5", tune: "4:4 | 3:2 2:2 | 6:4 | 5:2 4:2 | 2:4 | 3:3 4:1 | 4:2 1:2 | 2:4",
      pad: ["bowed", 0.30, 62], pluck: ["piano", 0.36, 64, ["0.......", "....3...", "0...4...", "..2....."]], bass: ["bass", 0.36, "r......."], lead: ["choir", 0.22, 0], beat: [["timpani", 0.34, "x......."], ["kick", 0.30, "x...x...", 0.5]] },
    lake: { level: 0.94, key: 55, scale: "mixo", pace: 66, chords: "0 6 3 0 0 6 4 0", tune: "4:1 2:1 4:2 | 6:1 5:1 3:2 | 5:1.5 4:0.5 3:1 2:1 | 2:3 -:1 | 4:1 7:1 8:2 | 6:1.5 5:0.5 3:2 | 4:1 2:1 1:1 1:1 | 0:3 -:1",
      pad: ["harmonium", 0.16, 57], pluck: ["guitar", 0.46, 43, ["0.2.3.4.", "0.3.2.4.", "0..2.3.2"]], lead: ["panflute", 0.26, 0], second: ["viola", 0.14, 0], beat: [["shaker", 0.14, "x.o.x.o."], ["frame", 0.30, "x...o.x.", 0.4]] },
    clouds: { level: 0.95, key: 58, scale: "lydian", pace: 60, chords: "0.0246 1 5 4", tune: "4:2 5:1 6:1 | 8:3 7:1 | 5:2 4:1 2:1 | 1:3 -:1 | 4:2 6:1 8:1 | 9:3 8:1 | 7:1 5:1 4:1 2:1 | 4:3 -:1",
      pad: ["choir", 0.26, 60], pluck: ["harp", 0.36, 58, ["0.2.3.4.", "0.3.4.2.", "0...3.4."]], bass: ["bass", 0.32, "r......."], lead: ["flute", 0.22, 0], second: ["violins", 0.10, 0], beat: [["frame", 0.30, "x...o..."], ["shaker", 0.14, "xoxoxoxo", 0.45]] },
    candy: { level: 0.63, key: 53, scale: "major", pace: 88, swing: 0.08, chords: "0 5 1 4 0 3 4 0", tune: "4:0.5 4:0.5 2:1 4:1 2:1 | 5:1.5 4:0.5 2:2 | 3:0.5 3:0.5 1:1 3:1 5:1 | 4:3 -:1 | 7:0.5 7:0.5 4:1 2:1 4:1 | 5:1 7:1 5:2 | 4:0.5 3:0.5 2:1 1:1 1:1 | 0:3 -:1",
      pluck: ["marimba", 0.36, 60, ["0.2.3.2.", "0.3.2.3.", "0.2.4.3."]], bass: ["pizz", 0.46, "r...5...", true], lead: ["clarinet", 0.28, 12], second: ["kalimba", 0.24, 12], beat: [["block", 0.14, "x.o.x.oo"], ["cajon", 0.28, "x..ox.o.", 0.45]] },
    // a spell in three, half in shadow
    magic: { level: 0.66, key: 52, scale: "harmonic", beats: 3, pace: 84, chords: "0 3 1 4 5 3 4.0246 0", tune: "7:1 4:1 2:1 | 3:2 4:1 | 5:1 3:1 1:1 | 4:3 | 7:1 8:1 9:1 | 8:2 5:1 | 4:1 3:1 1:1 | 0:3",
      pad: ["violins", 0.12, 62], pluck: ["harp", 0.40, 52, ["0.2.3.", "0.3.4.", "0.2.1."]], bass: ["pizz", 0.38, "r....."], lead: ["vibes", 0.26, 12], second: ["clarinet", 0.14, 0], beat: [["triangle", 0.10, "x.....", 0.2], ["frame", 0.30, "x...o.", 0.4]] },
    // a bassoon tiptoes between the graves
    spooky: { level: 0.9, key: 50, scale: "harmonic", pace: 76, swing: 0.10, chords: "0 0 3 4 0 5 4.0246 0", tune: "0:0.5 1:0.5 2:1 4:1 2:1 | 3:1.5 2:0.5 0:2 | 3:0.5 4:0.5 5:1 7:1 5:1 | 4:3 -:1 | 7:0.5 6:0.5 7:1 4:1 2:1 | 5:1 4:1 2:2 | 1:1 -1:1 1:1 4:1 | 0:3 -:1",
      pad: ["celli", 0.12, 53], pluck: ["pizz", 0.42, 50, ["0.2.1.2.", "0...2.1.", "0.1.2..."]], lead: ["bassoon", 0.32, 0], second: ["cembalo", 0.14, 12], beat: [["block", 0.18, "x..o..x."], ["timpani", 0.34, "x...x...", 0.45]] },
    // the first café opens while the street is swept: piano, bass, brushes
    street: { level: 0.53, key: 46, scale: "major", pace: 76, swing: 0.12, chords: "0.0246 5.0246 1.0246 4.0246", tune: "-:1 4:0.5 5:0.5 6:1.5 4:0.5 | 2:3 -:1 | -:1 3:0.5 4:0.5 5:1.5 3:0.5 | 1:3 -:1 | -:1 4:0.5 5:0.5 8:1.5 6:0.5 | 7:2 4:2 | 5:1 3:1 1:1 4:1 | 2:3 -:1",
      pluck: ["piano", 0.42, 53, ["..13..2.", "0..2..3.", "..2..31."]], bass: ["bass", 0.50, "r.5.8.5.", true], lead: ["clarinet", 0.30, 12], second: ["vibes", 0.16, 12], beat: [["brush", 0.16, "x.oxx.ox", 0], ["stick", 0.18, "..x...x.", 0.4]] },
    // the band of the carnival itself, a little tired after the parade
    carnival: { level: 0.59, key: 58, scale: "major", pace: 100, chords: "0 3 0 4 0 3 4 0", tune: "4:1 2:1 4:1 7:1 | 5:1.5 4:0.5 3:2 | 2:1 4:1 2:1 0:1 | 1:3 -:1 | 4:1 2:1 4:1 7:1 | 8:1.5 7:0.5 5:2 | 6:1 4:1 1:1 6:1 | 7:3 -:1",
      pluck: ["accordion", 0.24, 58, ["..2...3.", "..3...2.", "..1...2."]], bass: ["tuba", 0.46, "r...5...", true], lead: ["clarinet", 0.28, 0], second: ["trumpet", 0.13, 0], beat: [["frame", 0.24, "x...x...", 0], ["tambourine", 0.13, "..x...x.", 0.2], ["brush", 0.24, "x.xxx.xx", 0.45]] },
    // the piano upstairs plays in C, so does this
    horror: { level: 1.06, key: 48, scale: "harmonic", pace: 50, chords: "0 5 3 4 0 3 4.0246 0", tune: "7:2 6:2 | 7:1 4:3 | 5:2 4:1 2:1 | 1:4 | 2:2 4:2 | 3:1 2:3 | 1:2 -1:2 | 0:4",
      pad: ["celli", 0.26, 50], pluck: ["cembalo", 0.20, 60, ["0...1...", "..2...0.", "0.......", "....2..."]], lead: ["piano", 0.40, 12], second: ["viola", 0.14, 12], beat: [["timpani", 0.40, "x......o"], ["frame", 0.26, "..x...x.", 0.5]] },
    crypt: { level: 1.26, key: 50, scale: "phrygian", pace: 46, chords: "0.047 1 0.047 6", tune: "4:4 | 5:2 4:2 | 2:3 3:1 | 1:4 | 4:3 5:1 | 8:2 7:2 | 5:2 4:1 3:1 | 4:4",
      pad: ["organ", 0.18, 52], pluck: ["harp", 0.30, 50, ["0.......", "0...2...", "....3..."]], lead: ["choir", 0.24, 0], beat: [["timpani", 0.40, "x......."], ["frame", 0.30, "....x.o.", 0.45]] },
    // a carol of our own, with a horn and a sleigh far away
    xmas: { level: 0.72, key: 53, scale: "major", pace: 72, chords: "0 3 0 4 5 3 4 0", tune: "4:1 7:1 6:0.5 7:0.5 8:1 | 5:2 3:2 | 4:1 2:1 3:1 4:1 | 1:3 -:1 | 5:1 7:1 6:0.5 5:0.5 4:1 | 5:1.5 4:0.5 3:2 | 2:1 4:1 1:1 1:1 | 0:3 -:1",
      pad: ["violins", 0.12, 60], pluck: ["guitar", 0.44, 48, ["0.2.3.2.", "0.3.2.4.", "0.2.4.3."]], bass: ["bass", 0.38, "r...5..."], lead: ["horn", 0.30, 0], second: ["vibes", 0.16, 12], beat: [["bells", 0.11, "x.x.x.x.", 0], ["frame", 0.30, "x...o...", 0.4]] },
    // somebody practises the organ while the church is swept
    church: { level: 0.91, key: 48, scale: "major", pace: 56, chords: "0 3 4 0 5 3 1 4", tune: "2:2 3:1 4:1 | 5:3 4:1 | 4:2 1:2 | 2:4 | 4:2 7:2 | 5:2 3:2 | 3:1 2:1 1:2 | 1:4",
      pad: ["organ", 0.26, 57], pluck: ["harp", 0.24, 55, ["0...2...", "0.2.3...", "0...3.2."]], bass: ["celli", 0.26, "r.......", true], lead: ["choir", 0.24, 12], second: ["organ", 0.12, 12], beat: [["timpani", 0.34, "x......."], ["triangle", 0.10, "x...x...", 0.45]] },
    field: { level: 0.72, key: 57, scale: "mixo", pace: 80, chords: "0 6 3 0 0 3 4 0", tune: "0:0.5 2:0.5 4:1 4:1 5:1 | 6:1.5 5:0.5 4:2 | 5:0.5 4:0.5 3:1 5:1 3:1 | 2:3 -:1 | 4:0.5 5:0.5 7:1 7:1 5:1 | 5:1.5 4:0.5 3:2 | 4:1 2:1 1:1 1:1 | 0:3 -:1",
      pad: ["harmonium", 0.10, 57], pluck: ["guitar", 0.46, 45, ["0.2.3.2.", "0.3.2.4.", "0.23.2.3"]], bass: ["bass", 0.40, "r...5..."], lead: ["harmonica", 0.22, 0], second: ["viola", 0.13, 0], beat: [["tambourine", 0.12, "..x...x."], ["kick", 0.32, "x...x...", 0.35]] },
    // a fiddle and a banjo for the cows
    barn: { level: 0.75, key: 55, scale: "major", pace: 84, swing: 0.10, chords: "0 0 3 0 0 3 4 0", tune: "2:0.5 4:0.5 4:0.5 2:0.5 4:1 5:1 | 4:1 2:1 0:2 | 3:0.5 5:0.5 5:0.5 3:0.5 5:1 7:1 | 4:3 -:1 | 7:0.5 5:0.5 4:0.5 2:0.5 4:1 2:1 | 3:1 5:1 3:2 | 1:0.5 2:0.5 3:1 1:1 4:1 | 0:3 -:1",
      pluck: ["banjo", 0.38, 55, ["0.2.3.2.", "0.3.2.4.", "0.2.1.3."]], bass: ["pizz", 0.44, "r...5...", true], lead: ["viola", 0.24, 0], second: ["accordion", 0.12, 0], beat: [["cajon", 0.24, "x...o..."], ["shaker", 0.14, "xoxoxoxo", 0.4]] },
    // work with a rhythm in it
    build: { level: 0.6, key: 52, scale: "dorian", pace: 84, chords: "0 3 0 6", tune: "-:1 4:0.5 3:0.5 2:1 4:1 | 5:2 3:2 | -:1 2:0.5 3:0.5 4:1 2:1 | 1:3 -:1 | -:1 4:0.5 5:0.5 7:1 6:1 | 5:2 3:2 | 4:1 2:1 1:1 2:1 | 1:3 -:1",
      pad: ["harmonium", 0.10, 55], pluck: ["marimba", 0.42, 52, ["0..2..3.", "0.3..2.1", "0..3.2.."]], bass: ["bass", 0.48, "r..r..5.", true], lead: ["steel", 0.36, 12], second: ["clarinet", 0.12, 0], beat: [["cajon", 0.20, "x.oox.o.", 0], ["stick", 0.20, "..x...x.", 0.3], ["shaker", 0.14, "xoxoxoxo", 0.5]] },
    autumn: { level: 0.79, key: 50, scale: "dorian", pace: 66, chords: "0 3 0 6 2 6 3 0", tune: "4:1.5 3:0.5 2:1 0:1 | 5:1 3:1 2:2 | 4:1 2:1 3:1 4:1 | 1:3 -:1 | 6:1.5 5:0.5 4:1 2:1 | 3:1 1:1 3:2 | 5:1 3:1 2:1 1:1 | 0:3 -:1",
      pad: ["celli", 0.20, 53], pluck: ["guitar", 0.48, 45, ["0.2.3.2.", "0..3.2.4", "0.3.4.2."]], bass: ["bass", 0.36, "r......."], lead: ["viola", 0.26, 12], second: ["piano", 0.22, 0], beat: [["shaker", 0.13, "x.o.x.o."], ["frame", 0.30, "x...o.x.", 0.4]] },
    // before the final: horns far away and drums from the stands
    stadium: { level: 0.72, key: 53, scale: "major", pace: 78, chords: "0 4 5 3 0 3 4 0", tune: "0:1 2:1 4:2 | 4:1.5 3:0.5 1:2 | 2:1 4:1 7:2 | 5:3 -:1 | 7:1.5 6:0.5 4:2 | 5:1 3:1 2:2 | 1:1 2:1 3:1 4:1 | 0:3 -:1",
      pad: ["celli", 0.20, 53], pluck: ["guitar", 0.42, 53, ["0.2.3.2.", "0..2.3.4", "0.3.2.3."]], bass: ["bass", 0.42, "r...5..."], lead: ["horn", 0.30, 0], second: ["violins", 0.12, 12], beat: [["kick", 0.30, "x...x...", 0.2], ["tambourine", 0.10, "..x...x.", 0.3], ["conga", 0.24, "x.xx.xx.", 0.5]] },
    // a marching band that keeps its hands warm
    football: { level: 0.72, key: 58, scale: "major", pace: 84, chords: "0 5 3 4 0 5 1 4", tune: "4:1 2:0.5 4:0.5 7:2 | 5:1 7:1 4:2 | 3:1 5:0.5 3:0.5 2:1 1:1 | 1:3 -:1 | 4:1 2:0.5 4:0.5 7:2 | 9:1 7:1 5:2 | 3:1 2:1 1:1 4:1 | 0:3 -:1",
      pad: ["horn", 0.10, 58], pluck: ["vibes", 0.26, 58, ["0.2.3.2.", "0..2.3.4", "0.3.2.3."]], bass: ["tuba", 0.34, "r...5..."], lead: ["trumpet", 0.18, 0], second: ["clarinet", 0.13, 0], beat: [["stick", 0.16, "x.xxx.x."], ["kick", 0.30, "x...x...", 0.3], ["bells", 0.08, "x...x...", 0.5]] },
    // the pianist of the silent films plays a slow waltz, two strings beside him
    cinema: { level: 0.72, key: 56, scale: "major", beats: 3, pace: 88, chords: "0 5 1 4.0246 0 5 3 4.0246", tune: "4:2 2:1 | 7:2 5:1 | 5:1 4:1 3:1 | 6:3 | 8:2 7:1 | 5:2 4:1 | 3:1 5:1 2:1 | 1:3",
      pad: ["viola", 0.12, 56], pluck: ["piano", 0.40, 50, ["0.2.3.", "0.3.2.", "0.23.2"]], bass: ["pizz", 0.34, "r....."], lead: ["violins", 0.18, 12], second: ["piano", 0.24, 12], beat: [["brush", 0.14, "x.o.o."]] },
    // a car radio, turned down: a slow dance on a guitar, a vibraphone hums along
    drivein: { level: 0.72, key: 53, scale: "major", beats: 3, pace: 74, chords: "0 5 3 4 0 5 3 4", tune: "4:2 5:1 | 4:1 2:2 | 3:2 5:1 | 4:3 | 7:2 6:1 | 5:1 4:2 | 3:1 2:1 1:1 | 0:3",
      pad: ["accordion", 0.07, 53], pluck: ["guitar", 0.42, 53, ["0.2.3.", "0.3.2."]], bass: ["bass", 0.40, "r...5."], lead: ["vibes", 0.24, 12], second: ["clarinet", 0.12, 0], beat: [["brush", 0.14, "x.x.x."], ["stick", 0.06, "..x..."]] },
    // a harpsichord in an empty hall, a cello walks between the bones
    museum: { level: 0.72, key: 50, scale: "minor", beats: 3, pace: 66, chords: "0 4 5 2 3 0 3 4", tune: "0:2 2:1 | 4:2 1:1 | 5:1 4:1 2:1 | 2:3 | 3:2 5:1 | 4:1 2:1 0:1 | 3:1 1:1 6:1 | 0:3",
      pad: ["celli", 0.14, 50], pluck: ["cembalo", 0.20, 50, ["0.2.3.", "0.3.4.", "0.2.4."]], bass: ["celli", 0.26, "r....."], lead: ["bassoon", 0.22, 0], second: ["vibes", 0.12, 24], beat: [["triangle", 0.05, "x....."]] },
    // a music box that somebody forgot to shut, a clarinet hums along
    toyshop: { level: 0.72, key: 53, scale: "major", beats: 3, pace: 88, chords: "0 0 3 4 0 5 1 4", tune: "4:1 2:1 4:1 | 7:2 4:1 | 5:1 3:1 5:1 | 4:3 | 2:1 4:1 7:1 | 9:2 7:1 | 8:1 6:1 5:1 | 4:3",
      pad: ["harmonium", 0.08, 53], pluck: ["vibes", 0.16, 65, ["0.2.4.", "0.4.2.", "0.3.4."]], bass: ["pizz", 0.24, "r.5.5."], lead: ["kalimba", 0.24, 12], second: ["clarinet", 0.12, 0], beat: [["triangle", 0.04, "x....."], ["bells", 0.03, "....x."]] },
    saloon: { level: 0.72, key: 55, scale: "major", pace: 92, swing: 0.16, chords: "0 0 3 0 4 3 0 4", tune: "4:1 5:1 4:1 2:1 | 0:2 2:2 | 5:1 5:1 4:1 5:1 | 4:4 | 1:1 2:1 4:1 6:1 | 5:2 4:1 2:1 | 1:1 0:1 1:1 2:1 | 0:4",
      pad: ["accordion", 0.06, 55], pluck: ["guitar", 0.34, 55, ["..2...4.", "..3...2."]], bass: ["bass", 0.36, "r...5..."], lead: ["harmonica", 0.17, 0], second: ["banjo", 0.14, 12], beat: [["brush", 0.12, "..x...x."], ["block", 0.05, "x..x..x."]] },
    restaurant: { level: 0.72, key: 57, scale: "minor", beats: 3, pace: 100, chords: "0 0 3 0 5 3 4.0246 0", tune: "4:1 5:1 4:1 | 2:2 0:1 | 3:1 4:1 5:1 | 4:3 | 7:1 6:1 5:1 | 5:2 3:1 | 4:1 3:1 1:1 | 0:3",
      pad: ["celli", 0.13, 52], pluck: ["guitar", 0.46, 50, ["..2.3.", "..1.3.", "..2.4."]], bass: ["pizz", 0.42, "r.....", true], lead: ["ukulele", 0.40, 12], second: ["accordion", 0.13, 0], beat: [["tambourine", 0.13, "x.o.o."], ["brush", 0.16, "..x.x."]] },
    joinery: { level: 0.72, key: 53, scale: "major", pace: 80, swing: 0.08, chords: "0 3 0 4 5 3 1 4", tune: "4:0.5 2:1.5 4:0.5 2:1.5 | 3:1 5:1 4:2 | 4:0.5 2:0.5 4:1 7:1 4:1 | 4:3 -:1 | 5:1 4:1 2:2 | 3:1 5:1 7:2 | 5:0.5 3:1.5 5:0.5 3:1.5 | 1:2 4:2",
      pad: ["harmonium", 0.11, 53], pluck: ["pizz", 0.34, 53, ["0.2.3.2.", "0.3.2.3.", "0.2.1.2."]], bass: ["bass", 0.40, "r...5..."], lead: ["recorder", 0.19, 0], second: ["guitar", 0.26, 0], beat: [["block", 0.15, "x.o.x.o."], ["brush", 0.18, "..x...x.", 0.4], ["kick", 0.24, "x...x...", 0.5]] },
    pirate: { level: 0.72, key: 50, scale: "dorian", beats: 3, pace: 92, chords: "0 6 0 4 3 0 6 0", tune: "0:1 2:1 4:1 | 5:1.5 4:0.5 3:1 | 4:2 2:1 | 1:3 | 5:1 7:1 5:1 | 4:1.5 2:0.5 0:1 | 1:1 3:1 1:1 | 0:3",
      pad: ["celli", 0.16, 50], pluck: ["guitar", 0.38, 50, ["..2.3.", "0.2.3.", "..3.2."]], bass: ["bass", 0.42, "r....."], lead: ["accordion", 0.17, 0], second: ["viola", 0.14, 0], beat: [["frame", 0.30, "x...o."], ["tambourine", 0.07, "..x.x.", 0.5]] },
    island: { level: 0.74, key: 55, scale: "five", beats: 4, pace: 70, swing: 0.12, chords: "0 3 1 4 0 3 4 0", tune: "4:1 3:1 2:2 | 3:1.5 2:0.5 1:2 | 2:1 4:1 5:2 | 4:3 -:1 | 5:1 4:1 2:2 | 3:1 2:1 0:2 | 1:1 2:1 4:1 2:1 | 0:4",
      pad: ["harmonium", 0.08, 50], pluck: ["ukulele", 0.34, 62, ["0.2.3.2.", "..2.0.3.", "0..2.3.."]], bass: ["bass", 0.36, "r...5..."], lead: ["marimba", 0.30, 0], second: ["panflute", 0.10, 12], beat: [["shaker", 0.10, "x.x.x.x.", 0.6], ["conga", 0.20, "x..o..x."]] },
    jungle: { level: 0.72, key: 45, scale: "five_minor", beats: 4, pace: 66, swing: 0.08, chords: "0 0 3 0 4 3 0 0", tune: "0:1.5 1:0.5 2:2 | 3:1 2:1 1:2 | 4:3 3:1 | 2:4 | 5:1.5 4:0.5 3:2 | 2:1 1:1 0:2 | 1:1 2:1 3:2 | 0:4",
      pad: ["bowed", 0.10, 45], pluck: ["kalimba", 0.24, 57, ["0...3.2.", "..2.0...", "0..2..3."]], bass: ["bass", 0.34, "r.....5."], lead: ["panflute", 0.20, 12], second: ["marimba", 0.14, 0], beat: [["frame", 0.24, "x..o..x."], ["shaker", 0.06, "..x...x.", 0.6], ["block", 0.07, "....x..x"]] },
    castle: { level: 0.70, key: 50, scale: "dorian", beats: 6, pace: 74, swing: 0, chords: "0 0 6 0 3 6 0 0", tune: "0:2 1:1 2:3 | 3:1 2:1 1:1 0:3 | 1:2 2:1 1:1.5 -1:1.5 | 0:6 | 4:2 3:1 2:3 | 3:1 4:1 3:1 2:3 | 1:1 2:1 1:1 -1:3 | 0:6",
      pad: ["celli", 0.09, 38], pluck: ["harp", 0.22, 62, ["0..2..3..2..", "3..2..0..2..", "0.2.3.4.3.2."]], bass: ["bass", 0.28, "r..5..r....."], lead: ["oboe", 0.15, 12], second: ["harp", 0.12, 12], beat: [["frame", 0.22, "x..o.xx..o.x"], ["tambourine", 0.05, "...x.....x..", 0.7]] },
    dungeon: { level: 0.70, key: 50, scale: "harmonic", beats: 4, pace: 72, swing: 0, chords: "0 0 5 5 3 3 4 4", tune: "0:3 2:1 | 4:4 | 5:2 4:2 | 2:4 | 3:3 2:1 | 1:2 3:2 | 4:3 1:1 | -1:4",
      pad: ["choir", 0.07, 50], pluck: ["vibes", 0.15, 62, ["0.2.4.2.", "0.3.4.3.", "4.2.0.2."]], bass: ["celli", 0.24, "r...5..."], lead: ["recorder", 0.12, 12], second: ["harp", 0.10, 12], beat: [["frame", 0.16, "x.....o."], ["triangle", 0.03, "....x...", 0.7]] },
    // the last blues of the night, after everybody has gone: a bass that walks, brushes, a trumpet with its mute in
    billiard: { level: 0.72, key: 58, scale: "dorian", beats: 4, pace: 78, swing: 0.16, chords: "0.0246 3.0246 0.0246 0.0246 3.0246 3.0246 0.0246 0.0246 4.0246 3.0246 0.0246 4.0246", tune: "-:0.5 0:0.5 2:0.5 3:0.5 4:2 | 3:0.5 2:0.5 0:2 -:1 | -:0.5 4:0.5 6:0.5 4:0.5 3:0.5 2:0.5 0:1 | 2:2 -:2 | -:0.5 3:0.5 5:0.5 6:0.5 7:2 | 6:0.5 5:0.5 3:2 -:1 | 4:0.5 3:0.5 2:1 0:2 | -:4 | 4:1 6:0.5 8:0.5 7:2 | 6:0.5 5:0.5 3:1 2:2 | 0:1.5 2:0.5 0:2 | -:4",
      pad: ["organ", 0.05, 58], pluck: ["piano", 0.24, 58, ["...2.3..", "..3..2..", "...1.3.2"]], bass: ["bass", 0.42, "r.5.8.5.", true], lead: ["trumpet", 0.13, 0], second: ["vibes", 0.16, 12], beat: [["brush", 0.15, "x.xox.xo", 0], ["stick", 0.07, "..x...x.", 0.2], ["kick", 0.22, "x...x...", 0.5]] },
  };
})();
