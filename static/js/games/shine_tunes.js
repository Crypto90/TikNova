/* What the band of static/js/music.js plays on each deck of Station Shine. How a theme is written stands at the head of music.js. The dust that is swept up plays notes itself
   (the five of a major pentatonic, on the key of the deck: `key` in the colours of shine_decks.js), so every theme stands on the same key and in a scale that has these five.
   All tunes were written for this game. */
(function () {
  "use strict";
  window.SHINE_TUNES = {
    // under the stars: long bows, a few notes of a piano
    observatory: { level: 0.99, key: 60, scale: "lydian", pace: 54, chords: "0.0246 1 0.0246 4", tune: "4:3 2:1 | 5:2 4:2 | 6:3 4:1 | 1:4 | 2:2 4:2 | 8:3 7:1 | 4:2 2:2 | 1:4",
      pad: ["bowed", 0.28, 62], pluck: ["piano", 0.36, 60, ["0...3...", "0..2..4.", "..3...2."]], bass: ["bass", 0.36, "r......."], lead: ["choir", 0.22, 0], second: ["viola", 0.12, 0], beat: [["frame", 0.34, "x...o..."], ["shaker", 0.15, "xoxoxoxo", 0.45], ["kick", 0.34, "x...x...", 0.6]] },
    biodome: { level: 0.76, key: 62, scale: "major", pace: 68, chords: "0 3 5 4 0 3 1 4", tune: "2:1 4:1 5:2 | 7:1 5:1 3:2 | 4:1 2:1 0:2 | 1:3 -:1 | 2:1 4:1 7:2 | 8:1 7:1 5:2 | 5:1 3:1 1:2 | 4:3 -:1",
      pad: ["harmonium", 0.12, 57], pluck: ["guitar", 0.46, 50, ["0.2.3.2.", "0..2.3.4", "0.3.2.3."]], bass: ["bass", 0.38, "r...5..."], lead: ["panflute", 0.24, 0], second: ["clarinet", 0.13, 0], beat: [["shaker", 0.15, "x.o.x.o."], ["conga", 0.26, "x..x..xo", 0.4]] },
    cargo: { level: 0.64, key: 58, scale: "major", pace: 78, chords: "0 0 3 3 5 5 4 4", tune: "-:1 4:1 2:1 4:1 | 5:1.5 4:0.5 2:2 | -:1 3:1 5:1 7:1 | 5:3 -:1 | -:1 5:1 7:1 5:1 | 4:1.5 2:0.5 0:2 | 1:1 2:1 4:1 2:1 | 1:3 -:1",
      pluck: ["marimba", 0.40, 53, ["0..2..3.", "0.2..3.2", "0..3.2.."]], bass: ["bass", 0.48, "r..r..5.", true], lead: ["steel", 0.36, 12], second: ["clarinet", 0.12, 0], beat: [["cajon", 0.22, "x..ox.o."], ["stick", 0.20, "..x...x.", 0.4]] },
    reactor: { level: 0.65, key: 57, scale: "major", pace: 72, chords: "5 3 0 4", tune: "7:2 4:2 | 5:3 3:1 | 4:2 2:2 | 1:3 -:1 | 4:2 7:2 | 8:3 7:1 | 4:1 2:1 0:2 | 1:3 -:1",
      pad: ["celli", 0.26, 55], pluck: ["vibes", 0.26, 57, ["0.2.3.2.", "0.3.2.3.", "0.2.4.2."]], bass: ["bass", 0.46, "r.r.r.r.", true], lead: ["viola", 0.22, 0], beat: [["frame", 0.32, "x...x.o."], ["kick", 0.36, "x...x...", 0.4], ["brush", 0.22, "..x...x.", 0.5]] },
    // a disco for one robot, heard from the room next door
    arcade: { level: 0.46, key: 51, scale: "major", pace: 92, chords: "5.0246 3.0246 0.0246 4", tune: "7:0.5 7:0.5 5:1 4:1 5:1 | 7:1.5 5:0.5 3:2 | 4:0.5 4:0.5 2:1 4:1 6:1 | 4:3 -:1 | 7:0.5 8:0.5 7:1 5:1 4:1 | 5:1.5 7:0.5 8:2 | 6:1 4:1 2:1 4:1 | 1:3 -:1",
      pluck: ["guitar", 0.36, 55, ["0.23.2.3", "02.3.23.", "0.3.23.2"]], bass: ["bass", 0.50, "r.8.r.85", true], lead: ["vibes", 0.28, 12], second: ["recorder", 0.10, 12], beat: [["kick", 0.30, "x.x.x.x.", 0], ["shaker", 0.12, ".x.x.x.x", 0], ["stick", 0.20, "..x...x.", 0.3], ["conga", 0.24, "x..xx.x.", 0.5]] },
    lagoon: { level: 0.97, key: 62, scale: "lydian", pace: 60, chords: "0.0246 4 1 0.0246", tune: "4:2 5:1 6:1 | 8:3 6:1 | 5:2 4:1 1:1 | 2:4 | 4:1 6:1 8:2 | 9:3 8:1 | 5:1 4:1 1:2 | 2:4",
      pad: ["choir", 0.20, 60], pluck: ["harp", 0.38, 50, ["0.2.3.4.", "0.3.4.5.", "0..2.3.4"]], bass: ["bass", 0.32, "r......."], lead: ["flute", 0.22, 0], second: ["bowed", 0.10, 0], beat: [["shaker", 0.13, "x...o..."], ["frame", 0.30, "x...o.x.", 0.4]] },
    ice: { level: 0.72, key: 52, scale: "major", beats: 3, pace: 76, chords: "0 5 3 4 0 5 1 4", tune: "4:2 7:1 | 5:2 4:1 | 3:1 5:1 7:1 | 4:3 | 7:2 9:1 | 7:2 5:1 | 3:1 1:1 3:1 | 4:3",
      pad: ["violins", 0.12, 64], pluck: ["harp", 0.38, 52, ["0.2.3.", "0.3.4.", "0.2.4."]], bass: ["pizz", 0.36, "r....."], lead: ["vibes", 0.26, 12], second: ["clarinet", 0.12, 12], beat: [["triangle", 0.09, "x....."], ["frame", 0.30, "x...o.", 0.4]] },
    candy: { level: 0.68, key: 53, scale: "major", pace: 86, swing: 0.08, chords: "0 5 3 4 0 3 4 0", tune: "4:0.5 2:0.5 4:1 7:1 4:1 | 5:1.5 4:0.5 2:2 | 3:0.5 5:0.5 7:1 5:1 3:1 | 4:3 -:1 | 4:0.5 2:0.5 4:1 9:1 7:1 | 8:1 7:1 5:2 | 4:1 1:1 4:1 1:1 | 0:3 -:1",
      pluck: ["kalimba", 0.40, 60, ["0.2.3.2.", "0.3.2.3.", "0.2.4.2."]], bass: ["pizz", 0.44, "r...5...", true], lead: ["clarinet", 0.26, 12], second: ["marimba", 0.24, 0], beat: [["block", 0.14, "x..x..x."], ["cajon", 0.26, "x...o.o.", 0.45]] },
    zen: { level: 1.15, key: 58, scale: "five", pace: 52, chords: "0.023 4.023 0.023 3.024", tune: "3:3 4:1 | 5:2 4:2 | 3:1 2:1 1:2 | -:4 | 3:2 5:2 | 6:3 5:1 | 4:1 3:1 1:2 | 0:4",
      pad: ["bowed", 0.12, 60], pluck: ["koto", 0.48, 50, ["0...2.3.", "0.2...4.", "..1.3...", "0......."]], lead: ["flute", 0.24, 0], beat: [["frame", 0.38, "x......o"], ["block", 0.16, "....x...", 0.5]] },
    music: { level: 0.84, key: 48, scale: "major", pace: 66, chords: "0 4 5 2 3 0 1 4", tune: "2:1 3:1 4:2 | 6:1 4:1 1:2 | 0:1 2:1 5:2 | 4:3 -:1 | 5:1 7:1 8:2 | 7:1 4:1 2:2 | 3:1 1:1 5:1 3:1 | 1:3 -:1",
      pad: ["celli", 0.24, 55], pluck: ["piano", 0.46, 48, ["0.2.3.4.", "0.3.2.4.", "0.2.4.3."]], bass: ["celli", 0.24, "r......."], lead: ["violins", 0.18, 12], second: ["horn", 0.18, 0], beat: [["timpani", 0.34, "x......."], ["frame", 0.28, "x...x.o.", 0.4]] },
    mine: { level: 0.77, key: 55, scale: "major", pace: 62, chords: "5 0 3 4", tune: "4:2 2:2 | 4:1 5:1 7:2 | 5:2 3:2 | 1:3 -:1 | 7:2 5:2 | 4:1 2:1 0:2 | 3:1 5:1 7:1 5:1 | 4:3 -:1",
      pad: ["harmonium", 0.13, 55], pluck: ["khim", 0.32, 55, ["0..2..3.", "0.2.3...", "0...3.2."]], bass: ["bass", 0.44, "r.....5."], lead: ["horn", 0.28, 0], second: ["vibes", 0.15, 12], beat: [["frame", 0.32, "x..x..x."], ["stick", 0.18, "....x...", 0.4]] },
  };
})();
