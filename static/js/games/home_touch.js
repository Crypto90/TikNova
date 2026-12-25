/* What everything in VacuumAdventure is made of, for the hands of whoever steers with a controller: the floors, what the robot runs into, every
   kind of dirt, the weather, and what is different in each place. home_feel.js makes something of it, static/js/pad.js shakes the controller.

   One rule goes before all others: what is fine is hardly felt (dust, sand, flour: next to nothing), so that every single thing that is not, a
   kernel of popcorn, a crisp, a coin, stands out. Nothing drones.

   HOME.FEEL.floors[name]   a floor: joints between its planks and tiles, its grain (see runs in static/js/pad.js)
   HOME.FEEL.bumps[name]    what it is like to run into it: { hit, kick: [force, times a second, milliseconds] in the triggers, scrape: along it, as a ground }
   HOME.FEEL.bits[kind]     a piece of dirt as the brushes take it (HOME.BITS and the kinds of home_litter.js): what is felt once
   HOME.FEEL.jams[name]     what is caught in the brushes: [knocks a second, low, high, force and knocks a second in the triggers]
   HOME.FEEL.weather[name]  what takes the sight (HOME.MURK): { kind: "gusts" | "beats" | "drops", low, high, hz or every and hit }
   HOME.FEEL.engines[mode]  what the robot is there: { start, turn, hum: [low, high, times a second], back: it beeps when it drives backwards, steady: it does not feel steps }
   HOME.FEEL.hems[ground]   what is felt once where the hard floor turns into that ground (on), and where it ends again (off), in the hands only
   HOME.FEEL.cleaning[mode] what it is like when the machine takes something, as a ground: the difference between dirty and clean, in every place, in the hands and never in the triggers
   HOME.FEEL.places[name]   one entry for every place (HOME.ORDER):
     floor       the floor its "home-floor" is                       under    a floor that is there all the time, though nothing is heard of it
     wall, stuff, post   what it runs into: what stands around the place, what is square in it, what is round
     runs, near, hits    what a sound is here, where it is something else than everywhere
     slides      [low, high] it skids in bends                       beat     what a party sounds like: [milliseconds, slow motor, quick motor], x: a stroke, X: a hard one
     dark        what is felt while the lights are out: "heart", "breath", "clock" or "drip"
     whirl       how often a second a tornado goes round in the hands  cleaning  where the dirt is another than its machine is used to
   A level that is sold may bring its own: what its place returns as "feel" is laid over the entry. */
(function () {
  "use strict";
  const FEEL = window.HOME.FEEL, like = function (name, more) { return Object.assign({}, FEEL.runs[name], more); };

  // ── Floors ─────────────────────────────────────────────────────────────
  // A metre here is a metre of the game: the robot is two wide and drives four a second.
  const speck = [1.6, 0, 0.07, 8, "work"];      // dust in the brushes: now and then a grain, hardly there
  FEEL.floors = {
    railwood: { at: 0.24, joint: { x: 7, z: 7, hit: [[0.02, 0.17, 9], [0, 0.10, 9, 26]] }, grain: speck },      // polished mahogany: only the inlaid diamonds are felt
    parquet: { at: 0.24, joint: { x: 3.4, z: 0.86, skew: 0.5, hit: [0.02, 0.15, 11] }, grain: speck },
    herringbone: { at: 0.24, joint: { x: 1.05, z: 1.05, skew: 0.5, hit: [0.05, 0.13, 10] }, grain: speck },
    boards: { at: 0.24, joint: { x: 1.0, hit: [0.17, 0.10, 20] }, grain: speck },
    creaky: { at: 0.24, joint: { z: 1.15, hit: [[0.24, 0.08, 26], [0.05, 0.16, 16, 70]] }, grain: [[3.6, 0.20, 0.10, 90], speck] },
    planks: { at: 0.24, joint: { x: 1.5, hit: [[0.30, 0.14, 24], [0.16, 0.05, 20, 80]] }, grain: speck },
    ship: { at: 0.24, joint: { x: 0.92, hit: [0.22, 0.03, 30] }, wave: [9, 0.5], grain: speck },
    workshop: { at: 0.24, joint: { z: 1.35, hit: [0.20, 0.18, 18] }, grain: [[2.4, 0.04, 0.20, 12], speck] },
    lacquer: { at: 0.24, joint: { z: 1.9, hit: [0.03, 0.10, 10] }, grain: speck },
    saloon: { at: 0.24, joint: { x: 1.25, hit: [[0.26, 0.16, 22], [0, 0.10, 12, 55]] }, grain: [0.9, 0.05, 0.14, 12] },
    marble: { at: 0.24, joint: { x: 2.6, z: 2.6, hit: [0.05, 0.24, 11] }, grain: speck },
    granite: { at: 0.24, joint: { x: 4.2, z: 4.2, hit: [[0.07, 0.24, 11], [0.04, 0.14, 11, 95]] }, grain: speck },
    terrazzo: { at: 0.24, joint: { x: 3.2, z: 3.2, hit: [0.02, 0.18, 10] }, grain: speck },
    checker: { at: 0.24, joint: { x: 0.98, z: 0.98, hit: [0.01, 0.17, 9] }, grain: speck },
    terracotta: { at: 0.24, joint: { x: 1.4, z: 1.4, skew: 0.5, hit: [0.13, 0.14, 15] }, grain: speck },
    baked: { at: 0.24, joint: { x: 1.15, z: 1.15, hit: [0.11, 0.20, 13] }, grain: [1.7, 0.05, 0.12, 12] },      // tiles with lions and lilies pressed into them
    slabs: { at: 0.24, joint: { x: 2.3, z: 1.8, skew: 0.4, hit: [0.30, 0.16, 26] }, grain: [1.2, 0.08, 0.08, 16] },
    carved: { at: 0.24, joint: { x: 2.7, z: 2.1, skew: 0.3, hit: [0.32, 0.12, 30] }, grain: [0.75, 0.05, 0.16, 11] },
    hewn: { at: 0.24, joint: { x: 3.0, z: 3.0, hit: [0.34, 0.10, 34] }, grain: [0.5, 0.10, 0.10, 14] },
    court: { at: 0.24, joint: { x: 3.4, z: 3.4, hit: [0.20, 0.14, 20] }, grain: [2.0, 0.03, 0.06, 12] },
    gravepath: { at: 0.24, joint: { x: 2.0, z: 2.6, skew: 0.5, hit: [0.28, 0.08, 34] }, grain: [0.6, 0.12, 0.06, 26] },
    paving: { at: 0.24, joint: { x: 1.7, z: 1.7, skew: 0.5, hit: [0.24, 0.14, 24], covered: 0.95 }, grain: speck },
    cobbles: { at: 0.24, grain: [0.52, 0.24, 0.128, 30], tremble: [0.16, 2.0], weight: 0.02 },
    setts: { at: 0.24, grain: [0.34, 0.136, 0.16, 20], tremble: [0.12, 3.0], weight: 0.02 },
    regolith: { at: 0.24, moves: [0.03, 0], wave: [3.4, 0.9], grain: [2.55, 0.143, 0.013, 90] },
    chocolate: { at: 0.20, joint: { x: 1.8, z: 1.2, skew: 0.5, hit: [0.16, 0.02, 40] } },
    pooltile: { at: 0.24, joint: { x: 0.9, z: 0.9, hit: [0.10, 0.03, 26] }, grain: [2.2, 0.06, 0, 60] },
    beach: { at: 0.16, moves: [0.018, 0.006], wave: [1.5, 0.8], grain: [1.2, 0.033, 0.046, 18] },
    lawn: { at: 0.5, moves: [0.03, 0.02], wave: [0.9, 0.8], grain: [1.4, 0.07, 0.03, 30] },
    turf: { at: 0.5, moves: [0.012, 0.012], joint: { z: 5.5, hit: [0.05, 0.10, 60] }, grain: [0.63, 0.019, 0.065, 14] },      // short, thick, and lane by lane it leans the other way
    ramps: { at: 0.5, moves: [0.024, 0.012], wave: [7, 0.9], grain: [0.9, 0.091, 0.019, 34] },
    stubble: { at: 0.5, moves: [0.024, 0.006], joint: { x: 0.62, hit: [0.17, 0.08, 20], covered: 0.3 }, grain: [0.45, 0.033, 0.13, 12] },
    leafy: { at: 0.5, moves: [0.024, 0.006], wave: [1.3, 0.8], grain: [0.68, 0.039, 0.104, 22] },
    frozen: { at: 0.5, moves: [0.012, 0.006], joint: { z: 5, hit: [0.14, 0.06, 60] }, grain: [0.54, 0.072, 0.058, 16] },      // a pitch in winter: hard, and line by line
    matting: { at: 0.24, moves: [0.01, 0], joint: { x: 3, z: 3, hit: [0.16, 0.01, 50] }, grain: [4, 0, 0.05, 10, "work"] },
    toyboards: { at: 0.24, joint: { z: 1.3, hit: [[0.12, 0.15, 16], [0.02, 0.08, 12, 60]] }, grain: speck },
    rink: { at: 0.24, moves: [0, 0.015], wave: [3.8, 0.8], grain: [2.2, 0.01, 0.14, 9] },
    swell: { at: 0.24, moves: [0.05, 0], wave: [5.5, 1] },
    air: { at: 0.24, moves: [0.01, 0.02], wave: [4.2, 1] },
    aisle: { at: 0.24, moves: [0.03, 0], wave: [0.8, 0.8], grain: [2.6, 0.05, 0.02, 40, "work"] },
    earth: { at: 0.5, moves: [0.036, 0], wave: [2.1, 0.8], grain: [1.05, 0.13, 0.013, 40] },
  };

  // ── What it runs into ──────────────────────────────────────────────────
  FEEL.bumps = {
    plaster: { hit: [[0.95, 0.40, 110], [0.10, 0.18, 30, 120]], kick: [0.55, 34, 90], scrape: { at: 1, moves: [0.02, 0.06], grain: [0.30, 0.02, 0.18, 12] } },
    wood: { hit: [[0.90, 0.65, 90], [0.24, 0.32, 26, 110]], kick: [0.60, 40, 80], scrape: { at: 1, moves: [0.05, 0.04], grain: [0.42, 0.14, 0.14, 18] } },
    oak: { hit: [[1, 0.35, 140], [0.30, 0.10, 60, 150]], kick: [0.65, 28, 110], scrape: { at: 1, moves: [0.08, 0.03], grain: [0.5, 0.20, 0.08, 24] } },
    stone: { hit: [[1, 0.80, 70], [0.35, 0.05, 60, 80]], kick: [0.75, 50, 70], scrape: { at: 1, moves: [0.05, 0.10], grain: [0.16, 0.10, 0.36, 11] } },
    rough: { hit: [[1, 0.70, 80], [0.20, 0.45, 14, 90], [0.10, 0.30, 12, 150]], kick: [0.70, 46, 80], scrape: { at: 1, moves: [0.08, 0.12], grain: [0.12, 0.22, 0.40, 14] } },      // and a little of it crumbles off
    concrete: { hit: [[1, 0.60, 90]], kick: [0.80, 44, 90], scrape: { at: 1, moves: [0.04, 0.16], grain: [0.10, 0.04, 0.28, 9] } },
    tile: { hit: [[0.75, 0.90, 60], [0, 0.30, 14, 70]], kick: [0.60, 60, 60], scrape: { at: 1, moves: [0, 0.03], grain: [0.55, 0.02, 0.26, 9] } },
    glass: { hit: [[0.55, 0.95, 40], [0.05, 0.40, 160, 40]], kick: [0.45, 80, 60], scrape: { at: 1, moves: [0, 0.10], wave: [0.7, 0.6] } },      // it rings on
    metal: { hit: [[0.80, 1, 50], [0.10, 0.45, 220, 50]], kick: [0.65, 90, 90], scrape: { at: 1, moves: [0.03, 0.14], grain: [0.24, 0.05, 0.40, 10] } },
    sheet: { hit: [[0.85, 0.75, 90], [0.45, 0.35, 80, 90], [0.22, 0.20, 80, 190]], kick: [0.55, 24, 160], scrape: { at: 1, moves: [0.08, 0.10], grain: [0.34, 0.24, 0.24, 26] } },      // corrugated iron, a car door: it booms
    soft: { hit: [[0.75, 0.02, 190]], kick: [0.30, 14, 120], scrape: { at: 1, moves: [0.05, 0], wave: [0.9, 0.5] } },
    velvet: { hit: [[0.60, 0, 230]], kick: [0.22, 10, 130], scrape: { at: 1, moves: [0.03, 0.02], wave: [0.5, 0.7] } },
    cushion: { hit: [[0.58, 0.03, 70], [0.34, 0, 90, 130], [0.16, 0, 90, 260]], kick: [0.34, 15, 220], scrape: { at: 1, moves: [0.05, 0], wave: [1.6, 0.6] } },      // rubber under cloth: it throws one back
    foam: { hit: [[0.65, 0.05, 120], [0.32, 0, 120, 170]], kick: [0.30, 12, 200], scrape: { at: 1, moves: [0.06, 0], wave: [0.7, 0.6] } },      // it springs back
    hedge: { hit: [[0.45, 0.40, 130], [0.05, 0.30, 20, 90], [0.05, 0.24, 20, 150]], kick: [0.35, 60, 140], scrape: { at: 1, moves: [0.02, 0.10], grain: [0.13, 0.06, 0.34, 18] } },
    straw: { hit: [[0.55, 0.22, 140], [0, 0.20, 24, 110]], kick: [0.28, 50, 140], scrape: { at: 1, moves: [0.02, 0.08], grain: [0.16, 0.02, 0.24, 16] } },
    tree: { hit: [[1, 0.45, 120], [0.06, 0.24, 24, 170], [0.03, 0.18, 24, 250], [0.03, 0.14, 24, 360]], kick: [0.70, 32, 100], scrape: { at: 1, moves: [0.06, 0.06], grain: [0.22, 0.24, 0.24, 20] } },      // and something comes down from its crown
    paper: { hit: [[0.40, 0.50, 60], [0.10, 0.35, 90, 40]], kick: [0.35, 70, 80], scrape: { at: 1, moves: [0, 0.09], grain: [0.5, 0.06, 0.26, 16] } },      // a wall of paper on a thin frame
    snowbank: { hit: [[0.85, 0.02, 260]], kick: [0.45, 12, 160], scrape: { at: 1, moves: [0.12, 0.02], grain: [0.5, 0.24, 0.03, 60] } },
    boards: { hit: [[1, 0.55, 80], [0.60, 0.15, 150, 90]], kick: [0.65, 30, 130], scrape: { at: 1, moves: [0.05, 0.08], joint: { x: 2.4, z: 2.4, hit: [0.26, 0.20, 24] } } },      // the boards round a rink: hollow, and one after the other
    hull: { hit: [[1, 0.25, 160], [0.45, 0.10, 220, 180]], kick: [0.65, 22, 140], scrape: { at: 1, moves: [0.10, 0.04], grain: [0.9, 0.30, 0.10, 60] } },
    water: { hit: [[0.45, 0.10, 280]], kick: [0.20, 8, 200], scrape: { at: 1, moves: [0.08, 0.02], wave: [1.1, 0.8] } },
    cream: { hit: [[0.55, 0, 320]], kick: [0.22, 8, 220], scrape: { at: 1, moves: [0.05, 0], wave: [1.3, 0.8] } },
    sugar: { hit: [[0.70, 0.95, 34], [0.05, 0.50, 12, 50], [0, 0.35, 12, 95]], kick: [0.60, 70, 60], scrape: { at: 1, moves: [0, 0.08], grain: [0.10, 0.02, 0.34, 8] } },
    bone: { hit: [[0.60, 0.85, 40], [0.16, 0.40, 16, 60], [0.10, 0.30, 14, 130]], kick: [0.50, 46, 80], scrape: { at: 1, moves: [0.02, 0.06], grain: [0.26, 0.08, 0.36, 13] } },
    cloud: { hit: [[0.35, 0.02, 420]], kick: [0.12, 6, 240], scrape: { at: 1, moves: [0.03, 0.01], wave: [1.8, 0.9] } },
    books: { hit: [[0.80, 0.35, 90], [0.20, 0.20, 22, 120], [0.14, 0.16, 22, 170], [0.10, 0.12, 22, 230]], kick: [0.45, 30, 130], scrape: { at: 1, moves: [0.01, 0.05], grain: [0.20, 0.10, 0.20, 13] } },
    loose: { hit: [[0.45, 0.25, 50]], kick: [0.25, 40, 45] },      // a thing with weight that gives way; what it is made of is felt with its own sound
  };

  // ── Every kind of dirt ─────────────────────────────────────────────────
  FEEL.bits = {
    // fine: hardly there
    crumb: [0, 0.16, 9], grit: [0, 0.18, 8], rice: [0, 0.17, 8], hair: [0.05, 0, 26], ash: [0.05, 0, 40], sequin: [0, 0.15, 7], needle: [[0, 0.16, 7], [0, 0.10, 7, 28]], confetti: [0, 0.09, 12], pearl: [0, 0.20, 8], powder: [0.09, 0, 60], hay: [0.01, 0.14, 26], sprig: [0.02, 0.18, 20],
    // soft and light: a brush of something
    fluff: [0.13, 0, 70], feather: [0, 0.10, 60], petal: [0, 0.10, 24], sakura: [0, 0.08, 30], leaf: [0.02, 0.26, 24], momiji: [0, 0.22, 20], dead: [[0.02, 0.32, 14], [0, 0.18, 12, 40]], green: [0.06, 0.12, 30], foam: [[0.02, 0.16, 16], [0, 0.10, 14, 50]], puff: [0.16, 0, 90], wad: [0.17, 0.02, 80],
    mallow: [0.24, 0, 90], lettuce: [0.08, 0.20, 36], ribbon: [[0, 0.14, 20], [0, 0.12, 20, 60], [0, 0.10, 20, 120]], tinsel: [[0, 0.20, 10], [0, 0.18, 10, 35], [0, 0.14, 10, 70]], slip: [0, 0.18, 26], shaving: [[0.02, 0.24, 14], [0.02, 0.14, 14, 60]],
    // paper and card
    paper: [[0.10, 0.34, 28], [0.04, 0.20, 26, 60]], card: [0.03, 0.42, 14], ticket: [0, 0.32, 14], tag: [[0, 0.26, 12], [0, 0.16, 10, 45]], plaster: [0.06, 0.16, 34], wrap: [[0, 0.34, 10], [0, 0.26, 10, 35], [0, 0.18, 10, 75]], giftwrap: [[0.08, 0.40, 26], [0.04, 0.30, 24, 55], [0, 0.20, 22, 115]], straw: [0, 0.28, 16],
    // it cracks
    corn: [[0.10, 0.62, 18], [0.02, 0.22, 12, 75]], chip: [[0.14, 0.72, 16], [0.06, 0.52, 12, 32], [0, 0.34, 10, 62]], cookie: [[0.34, 0.58, 24], [0.14, 0.34, 18, 45]], ginger: [[0.44, 0.52, 28], [0.18, 0.30, 20, 50]], senbei: [[0.20, 0.78, 16], [0.10, 0.50, 14, 36]], peanut: [[0.12, 0.60, 14], [0.08, 0.44, 12, 40]], nut: [[0.26, 0.60, 18], [0.06, 0.28, 12, 40]],
    egg: [[0.05, 0.66, 10], [0, 0.40, 9, 22], [0.10, 0.10, 40, 40]], coral: [[0.12, 0.66, 12], [0.04, 0.40, 10, 28]], ember: [[0.10, 0.50, 14], [0, 0.26, 10, 50]], fishbone: [[0.02, 0.54, 9], [0, 0.44, 9, 26], [0, 0.34, 9, 52]], twig: [[0.16, 0.70, 14], [0.04, 0.26, 12, 50]], flake: [0, 0.40, 10],
    // hard and small
    maize: [0.03, 0.46, 11], bean: [0.08, 0.40, 12], sweet: [0.05, 0.56, 13], pill: [0.02, 0.50, 11], bead: [0, 0.60, 9], konpeito: [[0, 0.52, 8], [0, 0.26, 8, 30]], button: [[0.03, 0.62, 10], [0, 0.30, 9, 34]], carrot: [0.18, 0.40, 18], loop: [0.02, 0.46, 13], gem: [[0, 0.80, 9], [0, 0.40, 9, 45]], marble: [[0.10, 0.76, 11], [0.04, 0.40, 10, 60], [0, 0.20, 9, 105]],
    star: [[0, 0.44, 10], [0, 0.44, 10, 60], [0, 0.44, 10, 120]], sliver: [0.04, 0.44, 13], shell: [[0.05, 0.56, 12], [0, 0.24, 12, 40]], fang: [0.12, 0.62, 14], chalk: [0.18, 0.44, 16],
    // hard and heavy
    stone: [0.46, 0.50, 24], brick: [[0.34, 0.84, 18], [0.10, 0.44, 14, 48]], crayon: [0.22, 0.52, 18], screw: [[0.14, 0.86, 12], [0.04, 0.58, 10, 38], [0, 0.32, 10, 80]], bone: [[0.40, 0.60, 22], [0.12, 0.34, 16, 55]], dice: [[0.16, 0.66, 12], [0.10, 0.52, 12, 60], [0.05, 0.36, 12, 130]], die: [[0.12, 0.60, 11], [0.06, 0.44, 11, 65]], cork: [0.24, 0.24, 24], pinecone: [[0.24, 0.46, 18], [0.10, 0.32, 14, 40], [0.05, 0.24, 12, 85]], stub: [0.42, 0.26, 34], stick: [0.26, 0.40, 26], flask: [[0.36, 0.72, 22], [0, 0.36, 150, 25]], drum: [0.60, 0.16, 60],
    // metal rings on
    crown: [[0.05, 0.80, 12], [0, 0.48, 10, 36], [0, 0.26, 9, 64], [0, 0.15, 9, 92]], token: [[0.12, 0.90, 16], [0, 0.44, 60, 30]], chalkbit: [0.10, 0.30, 14], pretz: [[0.16, 0.66, 13], [0.05, 0.38, 10, 34]], twist: [[0.30, 0.70, 18], [0.10, 0.48, 14, 40], [0.04, 0.30, 12, 78]], saltbit: [0, 0.14, 7],
    coin: [[0.07, 0.95, 14], [0, 0.36, 12, 42], [0, 0.18, 10, 86]], cap: [[0.03, 0.76, 11], [0, 0.44, 10, 40], [0, 0.24, 9, 72], [0, 0.12, 9, 98]], cog: [[0.12, 0.82, 13], [0, 0.30, 90, 20]], cartridge: [[0.06, 0.88, 12], [0, 0.34, 120, 18]], lost: [[0.20, 0.90, 18], [0.05, 0.60, 16, 60], [0, 0.34, 120, 90]],
    // glass is sharp
    glass: [[0, 0.92, 8], [0, 0.60, 7, 18], [0, 0.40, 7, 40]], shard: [[0.05, 0.86, 9], [0, 0.54, 8, 24]], bauble: [[0.02, 0.74, 9], [0, 0.50, 60, 14]], splinter: [[0, 0.80, 7], [0, 0.42, 7, 26]],
    // wet and sticky
    gum: [[0.26, 0.04, 90], [0.04, 0.30, 12, 110]], banana: [[0.28, 0.06, 80], [0.10, 0.02, 60, 110]], peel: [0.14, 0.22, 34], skin: [0.05, 0.18, 24], tomato: [0.30, 0.10, 50], noodle: [0.20, 0.06, 60], blob: [0.32, 0, 60], clod: [0.24, 0.04, 40], starfish: [0.30, 0.12, 44], ear: [[0, 0.24, 14], [0, 0.18, 14, 40], [0, 0.12, 14, 80]],
  };

  // ── What gets caught, what takes the sight, what it is that drives ─────
  FEEL.jams = {
    lanyard: [5.2, 0.18, 0.14, 0.36, 12],
    sock: [6.5, 0.22, 0.12, 0.45, 9], hose: [3.2, 0.42, 0.06, 0.55, 5], cord: [9, 0.16, 0.22, 0.45, 14], paper: [11, 0.08, 0.30, 0.35, 18], yarn: [4.5, 0.24, 0.06, 0.40, 7], rope: [4, 0.36, 0.14, 0.55, 7], weed: [2.6, 0.34, 0.04, 0.45, 5], lights: [13, 0.10, 0.36, 0.40, 22], scarf: [3.6, 0.26, 0.04, 0.40, 6], bandage: [5, 0.20, 0.10, 0.40, 8],
    foil: [15, 0.05, 0.36, 0.35, 26], net: [5.5, 0.30, 0.16, 0.50, 10], kite: [8, 0.12, 0.28, 0.40, 16], gum: [2.2, 0.40, 0.02, 0.55, 4], vine: [4.2, 0.30, 0.20, 0.50, 8], web: [7, 0.12, 0.08, 0.25, 12], streamer: [12, 0.05, 0.26, 0.30, 20], chain: [7.5, 0.46, 0.50, 0.60, 15], tinsel: [16, 0.03, 0.32, 0.30, 28], veil: [5, 0.14, 0.08, 0.28, 9],
    hay: [10, 0.14, 0.24, 0.40, 17], cable: [5.8, 0.40, 0.26, 0.60, 11], fan: [6, 0.18, 0.14, 0.40, 10], film: [18, 0.06, 0.28, 0.35, 32], bubblewrap: [14, 0.06, 0.44, 0.35, 24], zipper: [22, 0.03, 0.34, 0.35, 40], bandana: [4.8, 0.22, 0.08, 0.38, 8], spaghetti: [3, 0.36, 0.05, 0.45, 5], tape: [9.5, 0.20, 0.34, 0.45, 16], roger: [3.8, 0.34, 0.10, 0.50, 6],
    lei: [6.2, 0.10, 0.18, 0.30, 11], snake: [2.8, 0.44, 0.18, 0.60, 13], pennon: [4.4, 0.26, 0.12, 0.42, 7], goo: [1.8, 0.48, 0.02, 0.60, 3],
  };
  FEEL.weather = {
    sand: { kind: "gusts", low: 0.10, high: 0.22, every: 90, hit: [0, 0.16, 8] }, snow: { kind: "gusts", low: 0.20, high: 0.05 }, fog: { kind: "beats", low: 0.10, high: 0, hz: 0.22 }, ink: { kind: "beats", low: 0.20, high: 0.02, hz: 0.45 }, dust: { kind: "gusts", low: 0.16, high: 0.10, every: 170, hit: [0.05, 0.12, 10] },
    cocoa: { kind: "gusts", low: 0.18, high: 0.02 }, thunder: { kind: "drops", low: 0.05, high: 0.03, every: 62, hit: [0.02, 0.20, 9] }, monsoon: { kind: "drops", low: 0.10, high: 0.06, every: 44, hit: [0.05, 0.26, 10] }, leaves: { kind: "drops", low: 0.06, high: 0.05, every: 130, hit: [0.03, 0.24, 20] }, ears: { kind: "drops", low: 0.05, high: 0.05, every: 85, hit: [0, 0.22, 13] },
    hex: { kind: "beats", low: 0.06, high: 0.22, hz: 1.3, every: 260, hit: [0, 0.40, 10] }, bats: { kind: "beats", low: 0.04, high: 0.24, hz: 11, every: 520, hit: [0.16, 0.24, 40] }, smoke: { kind: "beats", low: 0.16, high: 0.02, hz: 0.6, every: 300, hit: [0.03, 0.24, 10] }, sawdust: { kind: "gusts", low: 0.05, high: 0.14 }, miasma: { kind: "beats", low: 0.24, high: 0.02, hz: 0.7 },
    flour: { kind: "gusts", low: 0.13, high: 0.01 }, powder: { kind: "beats", low: 0.18, high: 0.05, hz: 0.5, every: 700, hit: [0.42, 0.10, 120] }, swarm: { kind: "beats", low: 0.03, high: 0.30, hz: 19 }, soot: { kind: "gusts", low: 0.16, high: 0.04, every: 380, hit: [0.02, 0.20, 10] }, flare: { kind: "beats", low: 0.03, high: 0.16, hz: 6, every: 420, hit: [0, 0.34, 12] },
  };
  FEEL.darks = { heart: [1050, [[0.42, 0.03, 70], [0.28, 0.02, 60, 210]]], breath: [3600, [[0.16, 0.02, 1500, 0, "swells"]]], clock: [1000, [[0.02, 0.26, 10], [0, 0.10, 10, 500]]], drip: [1700, [[0.14, 0.20, 14], [0.03, 0.10, 40, 90]]] };
  // Over the hem of a carpet: onto it the wheels sink in, soft and dull; down from it they tick onto the hard floor, one after the other.
  FEEL.hems = { "home-rug": { on: [[0.46, 0.46, 60], [0.24, 0.24, 130, 70]], off: [[0.50, 0.50, 20], [0.36, 0.36, 18, 85]] } };

  FEEL.engines = {
    vacuum: { start: [0.10, 0.10, 60], turn: [0.08, 0.12, 24] }, mower: { start: [[0.30, 0.10, 60], [0.20, 0.06, 60, 110]], turn: [0.24, 0.12, 40], hum: [0.035, 0.015, 9] }, diver: { start: [0.18, 0, 260], turn: [0.12, 0, 120], hum: [0.018, 0.004, 0.4], steady: true }, snow: { start: [[0.34, 0.08, 80], [0.22, 0.05, 80, 130]], turn: [0.30, 0.10, 60], hum: [0.024, 0.008, 3.2] }, icer: { start: [0.20, 0.08, 160], turn: [0.16, 0.06, 80], hum: [0.010, 0.016, 1.1], back: [1100, [0, 0.16, 110]] },
    sand: { start: [0.18, 0.02, 160], turn: [0.14, 0.02, 90], hum: [0.02, 0, 3] }, rover: { start: [0.05, 0.22, 220], turn: [0.06, 0.18, 60], hum: [0, 0.02, 16] }, boat: { start: [0.24, 0.04, 380], turn: [0.22, 0.02, 260], hum: [0.040, 0.014, 0.28], steady: true }, flyer: { start: [0.10, 0.18, 320], turn: [0.10, 0.10, 140], hum: [0.008, 0.022, 0.45], steady: true }, candy: { start: [0.22, 0, 260], turn: [0.18, 0, 160], hum: [0.020, 0, 0.7] },
    sweeper: { start: [[0.24, 0.16, 70], [0.10, 0.10, 60, 120]], turn: [0.20, 0.16, 50], hum: [0.018, 0.018, 8], back: [900, [0, 0.20, 130]] }, harvester: { start: [[0.44, 0.10, 90], [0.34, 0.08, 90, 150], [0.26, 0.06, 90, 290]], turn: [0.40, 0.14, 80], hum: [0.022, 0.008, 2.6], back: [1000, [0.05, 0.18, 160]] }, leaves: { start: [0.12, 0.20, 160], turn: [0.12, 0.14, 50], hum: [0.01, 0.03, 12] },
    dozer: { start: [[0.55, 0.12, 90], [0.40, 0.10, 90, 160]], turn: [0.50, 0.20, 90], hum: [0.024, 0.008, 2.6], back: [820, [0, 0.24, 150]] },
  };

  // ── The places ─────────────────────────────────────────────────────────
  const flour = { at: 0.28, moves: [0.02, 0], work: [0.03, 0], wave: [1.2, 0.9], grain: [1.3, 0.12, 0, 70, "work"], weight: 0.04, shape: "early" }, still = { at: 0.3 };
  // What the machine does to the dirt of its place, on top of what lies there: felt as long as it takes something, gone where it is clean. Dust is only a
  // whisper, whatever is cut, scraped or shoved is strong, and begins and ends at once (edge: from how much on, and when it is all of it). In the hands only:
  // a trigger that shivers or gets heavy with every tuft is a nuisance.
  const edge = [0.06, 0.34], dust = { at: 1, work: [0.026, 0.034], wave: [0.42, 0.5], grain: [0.42, 0.03, 0.12, 9, "work"], weight: 0.06 };
  FEEL.cleaning = {
    vacuum: dust, flyer: { at: 1, work: [0.045, 0.08], wave: [3.3, 0.8], grain: [[1.2, 0.10, 0.22, 20, "work"], [0.17, 0, 0.20, 7, "work"]], edge: edge }, rover: { at: 1, work: [0.14, 0.12], wave: [0.5, 0.6], grain: [0.28, 0.12, 0.18, 16, "work"], edge: edge },
    mower: { at: 1, work: [0.23, 0.23], wave: [0.12, 0.5], grain: [0.12, 0.26, 0.38, 15, "work"], edge: edge },      // the blades: a fast flutter, and stalk after stalk
    harvester: { at: 1, work: [0.38, 0.20], wave: [1.55, 0.85], grain: [0.24, 0.22, 0.42, 15, "work"], edge: edge },      // the reel, beat by beat
    snow: { at: 1, work: [0.30, 0.09], wave: [1.35, 0.7], grain: [0.52, 0.38, 0.06, 64, "work"], edge: edge }, icer: { at: 1, work: [0.07, 0.19], wave: [4.6, 0.5], grain: [[0.95, 0.06, 0.44, 11, "work"], [0.15, 0.02, 0.28, 7, "work"]], edge: edge },
    sand: { at: 1, work: [0.18, 0.13], wave: [0.9, 0.6], grain: [0.20, 0.15, 0.24, 16, "work"], edge: edge }, sweeper: { at: 1, work: [0.12, 0.19], wave: [0.10, 0.55], grain: [0.14, 0.09, 0.32, 12, "work"], edge: edge },
    leaves: { at: 1, work: [0.09, 0.17], wave: [0.8, 0.65], grain: [0.16, 0.06, 0.34, 22, "work"], edge: edge }, diver: { at: 1, work: [0.18, 0.10], wave: [0.95, 0.75], grain: [0.20, 0.15, 0.18, 17, "work"], edge: edge },
    boat: { at: 1, work: [0.22, 0.06], wave: [5.2, 0.8], grain: [1.9, 0.34, 0.06, 210, "work"], edge: edge }, candy: { at: 1, work: [0.17, 0.03], wave: [2.7, 0.85], grain: [1.05, 0.38, 0.02, 180, "work"], edge: edge },
    dozer: { at: 1, work: [0.32, 0.13], wave: [1.9, 0.65], grain: [0.62, 0.50, 0.13, 70, "work"], edge: edge },
  };
  Object.keys(FEEL.bumps).forEach(function (name) { if (FEEL.bumps[name].scrape) FEEL.bumps[name].scrape.always = true; }); ["home-syrup", "home-goo", "home-slurp", "home-under", "home-water", "home-boat"].forEach(function (name) { FEEL.runs[name].always = true; });

  FEEL.places = {
    living: { floor: "parquet", wall: "plaster", stuff: "wood", post: "stone", dark: "clock", beat: [250, "X.x.X.x.", "..x...xx"], whirl: 1.5 },
    garden: { floor: "lawn", under: "lawn", wall: "wood", stuff: "wood", post: "tree", dark: "breath", beat: [300, "X..x..X.", "..x..x.x"], whirl: 1.2 },
    japan: { floor: "lacquer", wall: "paper", stuff: "wood", post: "tree", dark: "drip", beat: [340, "X...X.X.", ".......x"], whirl: 0.9,      // taiko
      cleaning: { at: 1, work: [0.10, 0.07], wave: [3.4, 1], grain: [2.4, 0, 0.12, 16, "work"] },      // petals: breath after breath, hardly a click
      runs: { "home-rug": { at: 0.24, joint: { x: 5.5, z: 5.6, hit: [0.18, 0.03, 50] }, grain: [0.50, 0.01, 0.12, 10, "work"] },      // straw mats: smooth, only the cloth hem between two of them
        "home-rake": { at: 0.5, moves: [0.07, 0.03], wave: [5.2, 1], grain: [0.42, 0.03, 0.18, 10, "work"], weight: 0.05 },      // the sand gives way in long swells; the teeth are only felt while it draws a new furrow
        "home-leaves": { at: 0.14, grain: [1.3, 0.18, 0.02, 95, "work"] } },      // a soft heap of petals goes under
      near: { "home-stream": { from: 0.06, full: 0.30, wave: [5200, 0.05, 0.02], every: 1500, hit: [0, 0.15, 14], chance: true } },      // water runs into the bamboo, drop by drop
      hits: { "home-tock": [[0.36, 0.36, 24], [0.14, 0.12, 80, 70]] } },      // the bamboo pipe tips over: hollow wood
    market: { floor: "terrazzo", wall: "glass", stuff: "metal", post: "metal", dark: "breath", beat: [260, "X...x.X.", "x.xx.x.x"], whirl: 1.8,
      cleaning: { at: 1, work: [0.03, 0.03], wave: [0.9, 0.6], grain: [1.4, 0.02, 0.10, 10, "work"], edge: [0.05, 0.45] },      // the machine itself keeps back: here it is the rings that crack
      runs: { "home-crunch": { at: 0.34, grain: [[0.21, 0.02, 0.44, 9, "work"], [0.60, 0.16, 0.60, 22, "work"], [2.6, 0.36, 0.46, 48, "work"]], weight: 0.05 },      // rings of cereal: crisp and dry, one breaks, and now and then a whole handful
        "home-rice": { at: 0.34, grain: [[0.15, 0, 0.19, 7, "work"], [2.2, 0.03, 0.17, 120, "work"]] } },      // rice trickles, and sometimes a heap of it slides after
      near: { "home-cooler": { from: 0.12, full: 0.30, wave: [3600, 0.05, 0.03] } } },      // the cold shelves breathe slowly, only close to them
    corner: { floor: "checker", wall: "tile", stuff: "oak", post: "metal", dark: "clock", beat: [310, "X.x.X.x.", ".x...x.x"], whirl: 1.3,
      cleaning: { at: 1, work: [0.05, 0.03], wave: [1.7, 1], grain: [1.9, 0.02, 0.10, 12, "work"], edge: [0.05, 0.5] },      // strokes of a broom
      runs: { "home-crunch": { at: 0.34, work: [0.13, 0.08], wave: [0.52, 0.9], grain: [[1.9, 0.44, 0.18, 46, "work"], [1.0, 0.24, 0.16, 26, "work"]] },      // coffee beans: round and dull, they roll away under the wheels in a quick wobble, and only now and then one is caught and gives a thud
        "home-snow": { at: 0.28, work: [0.08, 0.03], wave: [2.4, 1], grain: [1.9, 0.20, 0, 115, "work"] },      // flour: it sinks in, without a single click
        "home-floor": { at: 0.24, joint: { x: 2.05, z: 2.05, hit: [0.02, 0.14, 10] }, grain: [1.6, 0, 0.07, 8, "work"] } },      // worn linoleum: every second seam, not every square
      near: { "home-fire": { from: 0.06, full: 0.26, wave: [2400, 0.05, 0.02], every: 1200, turns: [[0.16, 0.06, 56], [0.07, 0.10, 26]] } } },      // the drum of the roaster goes round, slow and heavy
    play: { floor: "matting", wall: "foam", stuff: "wood", post: "tree", dark: "breath", beat: [230, "X.X.X.X.", ".x.x.xxx"], whirl: 2.2,
      cleaning: { at: 1, work: [0.07, 0.03], wave: [1.5, 1], grain: [1.7, 0.12, 0.03, 60, "work"], edge: [0.05, 0.5] },      // it hops a little on the rubber
      runs: { "home-rug": { at: 0.24, moves: [0.03, 0], wave: [1.1, 0.8], joint: { x: 3, z: 3, hit: [0.18, 0.02, 60] } },
        "home-beads": { at: 0.34, joint: { x: 4.3, z: 3.1, skew: 0.37, hit: [[0.04, 0.50, 10], [0.02, 0.36, 10, 95], [0, 0.26, 10, 165], [0, 0.18, 9, 215]], covered: 0 }, grain: [[0.32, 0.02, 0.36, 9, "work"], [1.2, 0.16, 0.50, 13, "work"]], weight: 0.05 },      // beads: one of them bounces away, tock, tock, tock-tock, quicker and softer
        "home-snow": { at: 0.22, work: [0.06, 0.02], wave: [3.0, 1], grain: [0.8, 0.11, 0.02, 75, "work"], weight: 0.04, shape: "early" } } },      // the filling of the beanbag: light and puffy
    pool: { floor: "pooltile", wall: "tile", stuff: "stone", post: "stone", dark: "breath", beat: [420, "X...x...", "....x.x."], whirl: 0.6,
      runs: { "home-under": { at: 0.34, moves: [0.038, 0.006], wave: [8.5, 1], weight: 0.06, shape: "late", always: true },      // the water carries it: a long, slow surge
        "home-floor": { at: 0.24, grain: [2.9, 0.16, 0.03, 60] },      // the mosaic through the water: here and there a stone, dull
        "home-bubbles": { at: 0.36, grain: [1.3, 0.02, 0.30, 14, "work"] } },      // air that comes loose with the algae
      near: { "home-bubbles": { from: 0.12, full: 0.36, every: 1700, hit: [[0, 0.18, 12], [0, 0.14, 12, 75], [0, 0.11, 12, 160]], chance: true } },      // a string of pearls rises
      hits: { "home-ball": [0.22, 0.02, 90],
        "home-brick": [[0.26, 0.18, 40], [0.10, 0.03, 90, 60]] } },      // under water every knock is dull
    snow: { floor: "paving", wall: "snowbank", stuff: "wood", post: "tree", slides: [0.05, 0.02], dark: "breath", beat: [280, "X..xX..x", ".x..x..x"], whirl: 1.1,
      runs: { "home-blower": { at: 0.3, moves: [0.02, 0.02], wave: [3.1, 0.9], joint: { x: 3.4, z: 2.55, skew: 0.5, hit: [0.15, 0.09, 24], covered: 0.95 } },      // the blower idles; where it has cleared, a paving stone now and then, not each of them: under the snow they are gone
        "home-snow": { at: 0.7, work: [0.05, 0], wave: [2.3, 0.9], grain: [[2.4, 0.02, 0.50, 9, "work"], [1.1, 0.48, 0.04, 95, "work"]], weight: 0.16, shape: "early" } } },      // knee-deep: a heavy soft lump every metre, now and then a grain of ice; at 0.7 it is all there only where snow lies
    ice: { floor: "rink", wall: "boards", stuff: "metal", post: "metal", slides: [0.01, 0.09], dark: "heart", beat: [235, "X.X.X.X.", "x.x.x.xx"], whirl: 2.4,
      runs: { "home-ice": { at: 0.6, moves: [0, 0.02], wave: [6.5, 1], grain: [[3.2, 0.02, 0.20, 10], [0.70, 0.03, 0.30, 9, "work"]] } },      // polished it glides, only here and there an old scratch, deep in the ice
      hits: { "home-brick": [[0.50, 0.40, 24], [0.12, 0.05, 260, 26]] } },      // a curling stone: granite, and off it slides
    egypt: { floor: "court", wall: "rough", stuff: "stone", post: "stone", slides: [0.06, 0.04], dark: "heart", beat: [270, "X..X..x.", ".x.x.x.x"], whirl: 1.4,
      cleaning: { at: 1, work: [0.03, 0.07], wave: [4.0, 0.75], grain: [0.26, 0, 0.19, 8, "work"], edge: [0.06, 0.34] },      // a broad broom in dry sand: it trickles as in an hourglass, dune after dune
      runs: { "home-sand": { at: 0.40, work: [0.03, 0.07], wave: [4.0, 0.75], grain: [[0.18, 0, 0.21, 8, "work"], [2.1, 0.24, 0.08, 60, "work"]], weight: 0.12, shape: "late" } },      // where a slope slides it trickles more, and here and there a heap of it slumps
      near: { "home-breeze": { from: 0.10, full: 0.62, wave: [5200, 0.05, 0.02] } } },      // the wind of the desert, hardly there until it rises
    moon: { floor: "regolith", wall: "rough", stuff: "metal", post: "stone", dark: "heart", beat: [500, "X...x...", "..x...x."], whirl: 0.5, slides: [0.03, 0],      // it hardly weighs anything and drifts in bends
      cleaning: { at: 1, work: [0.12, 0.01], wave: [6.2, 0.95], grain: [[2.6, 0.24, 0.02, 190, "work"], [6.5, 0, 0.44, 8, "work"]], edge: [0.06, 0.34] },      // everything is light: the dust rises and sinks in long breaths, soft hops in it, and seldom a splinter of crystal
      runs: { "home-sand": { at: 0.24, moves: [0.01, 0], work: [0.09, 0], wave: [6.2, 0.95], weight: 0.02 } },      // the same breath, as fine as flour
      near: { "home-hum": { full: 0.22, wave: [7600, 0.03, 0] } },      // the hum of the place, slower and softer than before
      hits: { "home-brick": [0.40, 0.05, 160],
        "home-ball": [0.34, 0, 200] } },
    lake: { floor: "swell", wall: "hedge", stuff: "wood", post: "wood", dark: "breath", beat: [360, "X...X...", ".x.x.x.x"], whirl: 0.7, slides: [0.04, 0.01],
      runs: { "home-water": { at: 0.46, moves: [0.045, 0.010], wave: [9, 1], weight: 0.05, shape: "late", always: true },      // the swell: one long wave every two seconds, down to nothing between them
        "home-boat": { at: 0.34, moves: [0.012, 0.004], work: [0.05, 0.01], wave: [1.9, 0.7], always: true } },      // the two propellers: only felt when they pull weed
      hits: { "home-petal": [0.12, 0.02, 110, 0, "swells"],
        "home-ball": [[0.24, 0.03, 60], [0.10, 0.01, 220, 90, "swells"]] } },      // lily pads give way, the swimming ring bobs
    clouds: { floor: "air", wall: "cloud", stuff: "stone", post: "tree", dark: "breath", beat: [330, "x...X...", "..x...x."], whirl: 1.7, slides: [0.02, 0.03],
      runs: { "home-rotor": { at: 0.3, moves: [0.006, 0.024], wave: [8, 1], always: true },      // it hangs in the air and rises and sinks
        "home-breeze": { at: 0.3, work: [0.06, 0.02], wave: [5.6, 0.95] } },      // the belly of the cloud, billow after billow
      hits: { "home-thunder": [[0.30, 0.10, 420, 0, "swells"], [0.36, 0.08, 1500, 260, "swells"]],
        "home-ball": [[0.10, 0.06, 60], [0.04, 0.02, 80, 110]] } },      // the thunder rolls far below it, no blow; a toy balloon weighs nothing
    candy: { floor: "chocolate", wall: "cream", stuff: "sugar", post: "sugar", dark: "breath", beat: [290, "X.x.X.xx", "x...x..."], whirl: 0.8,
      runs: { "home-syrup": { at: 0.5, moves: [0.03, 0], work: [0.06, 0], wave: [4.3, 0.9], grain: [0.90, 0.05, 0.36, 10, "work"], weight: 0.22, shape: "late", always: true },      // thick only where chocolate lies; it lets go with a smack
        "home-floor": { at: 0.20, joint: { x: 2, z: 2, hit: [0.09, 0.02, 44], covered: 0.95 } } },      // the bars of chocolate below, each two metres wide: soft edges
      near: { "home-stream": { from: 0.06, full: 0.50, wave: [5200, 0.05, 0.006] } },      // the fall of chocolate: slow and heavy, no water
      hits: { "home-bubble": [[0.16, 0.02, 50], [0.03, 0.18, 12, 55]] } },      // a fat bubble bulges and pops
    magic: { floor: "boards", wall: "books", stuff: "oak", post: "stone", dark: "clock", beat: [240, "X..x..x.", "x.xx.xx."], whirl: 2.0,
      cleaning: { at: 1, work: [0.05, 0.075], wave: [5.8, 1], grain: [1.0, 0, 0.10, 8, "work"] },      // a glow that comes and goes
      runs: { "home-sand": { at: 0.2, joint: { x: 4.1, z: 3.3, skew: 0.45, hit: [[0, 0.14, 8], [0, 0.22, 8, 60], [0, 0.32, 8, 115], [0, 0.46, 8, 165]], covered: 0 }, grain: [[0.60, 0, 0.16, 8, "work"], [2.8, 0, 0.34, 110, "work"]], weight: 0.02 },      // dust of the stars: a run of sparks that climbs, and now and then a long glitter
        "home-floor": { at: 0.24, joint: { x: 2.5, z: 1.5, skew: 0.5, hit: [0.06, 0.13, 13] }, grain: [1.6, 0, 0.07, 8, "work"] } },      // slabs of slate: the floor here is of stone, not of boards
      near: { "home-bubbles": { from: 0.04, full: 0.26, wave: [3800, 0.04, 0.01], every: 460, turns: [[0.16, 0.04, 44], [0.05, 0.16, 14]], chance: true } } },      // thick bubbles burst in the cauldron
    spooky: { floor: "gravepath", wall: "rough", stuff: "stone", post: "tree", dark: "heart", beat: [380, "X.....x.", "..x.x..x"], whirl: 0.9,
      cleaning: { at: 1, work: [0.082, 0.016], wave: [4.6, 0.95], grain: [6.5, 0.12, 0, 130, "work"] },      // long soft waves, and rarely a thicker wisp
      runs: { "home-breeze": { at: 0.38, work: [0.11, 0.02], wave: [10.5, 1] },      // the fog that is drawn in: it swells and is gone again, no grain in it
        "home-floor": { at: 0.24, joint: { x: 2.0, z: 2.6, skew: 0.5, hit: [0.11, 0.03, 28] }, grain: [4.6, 0.12, 0.04, 26] } },      // the path between the graves: worn slabs, and only now and then a pebble
      near: { "home-breeze": { from: 0.18, full: 0.38, wave: [3100, 0.18, 0.03] } },      // and it breathes by itself, every three seconds, only where there is fog
      hits: { "home-bell": [[0.05, 0.70, 12], [0.46, 0.12, 1100, 90, "swells"]] } },      // a grave is free: its candles light up, and somebody floats off
    street: { floor: "cobbles", under: "cobbles", wall: "stone", stuff: "wood", post: "metal", dark: "breath", beat: [300, "X..X..X.", "..x..x.x"], whirl: 1.3,
      cleaning: { at: 1, work: [0.04, 0.07], wave: [0.42, 0.5], grain: [0.70, 0.36, 0.24, 28, "work"], edge: [0.06, 0.34] },      // a hard crust comes off the cobbles, scab by scab
      runs: { "home-hose": { at: 0.3, work: [0.04, 0.14], wave: [0.42, 0.5], grain: [0.20, 0.05, 0.24, 11, "work"], weight: 0.04 },      // two jets of water: they beat fast and prickle
        "home-sweeper": { at: 0.34 } } },      // its motor is only heard: on clean stones there are the cobbles and nothing else
    carnival: { floor: "setts", under: "setts", wall: "oak", stuff: "wood", post: "straw", dark: "heart", beat: [180, "X.x.X.xx", "x.xXx.xX"], whirl: 2.1,      // the drums of the Guggenmusik
      cleaning: { at: 1, work: [0.07, 0.02], wave: [1.5, 0.8], grain: [0.34, 0.02, 0.16, 30, "work"], edge: [0.06, 0.34] },      // confetti as deep as leaves: soft, dry, muffled, in small drifts, so that every sweet clicks
      runs: { "home-rustle": { at: 0.24, work: [0.07, 0.02], wave: [1.5, 0.8], grain: [[0.40, 0, 0.18, 24, "work"], [2.2, 0.10, 0.30, 90, "work"]], weight: 0.03 },      // scraps of paper, and a streamer that is dragged along
        "home-sweeper": { at: 0.34 } } },      // its motor is only heard
    horror: { floor: "creaky", wall: "oak", stuff: "wood", post: "wood", dark: "heart", beat: [440, "X......x", "...x...."], whirl: 0.7,
      cleaning: { at: 1, work: [0.115, 0.018], wave: [2.7, 0.95], grain: [[1.7, 0.17, 0.02, 64, "work"], [5.2, 0.05, 0.30, 12, "work"]] },      // dust like felt: it rolls up, turn by turn, a tuft comes off, rarely a crumb of plaster in it
      runs: { "home-floor": { at: 0.24, joint: { z: 2.3, hit: [0.08, 0.04, 22] }, grain: [[9.5, 0.20, 0.06, 90], [1.6, 0, 0.07, 8, "work"]] } },      // old boards: every second gap, faintly, and once in a while one of them gives way
      hits: { "home-petal": [[0, 0.34, 9], [0, 0.26, 9, 40], [0, 0.18, 9, 85], [0, 0.12, 9, 140]],      // a cobweb tears, thread by thread
        "home-creak": [[0.90, 0.10, 44], [0.50, 0.20, 30, 120]] } },      // the steps of the one who cannot be seen (very quiet, so the numbers are large): only right beside the robot
    crypt: { floor: "carved", wall: "stone", stuff: "oak", post: "bone", dark: "drip", beat: [400, "X...X...", "......x."], whirl: 0.8,
      cleaning: { at: 1, work: [0.030, 0.008], wave: [1.9, 0.8], grain: [0.62, 0.065, 0.01, 50, "work"] },      // flakes, softer than anything else
      runs: { "home-sand": { at: 0.22, work: [0.045, 0], wave: [4.4, 1], grain: [2.1, 0.08, 0.01, 70, "work"], weight: 0.03 },      // the ash, knee-deep: it gives way and closes again
        "home-floor": { at: 0.24, joint: { x: 2.7, z: 2.1, skew: 0.3, hit: [0.17, 0.05, 30] }, grain: [2.6, 0.02, 0.12, 11] } },      // great slabs, and now and then the line of a carving
      near: { "home-sand": { from: 0.06, full: 0.20, every: 520, hit: [[0.03, 0.44, 10], [0, 0.20, 9, 48]], chance: true } } },      // embers in it crackle where it is stirred, never on the beat
    xmas: { floor: "herringbone", wall: "wood", stuff: "wood", post: "tree", dark: "clock", beat: [250, "X...x...", "x.x.x.xx"], whirl: 1.2,
      cleaning: { at: 1, work: [0.03, 0.04], wave: [1.1, 0.8], grain: [0.5, 0, 0.12, 8, "work"] },      // fine as fir needles: many tiny pricks
      runs: { "home-rustle": { at: 0.16, grain: [[0.27, 0, 0.13, 7, "work"], [1.7, 0.08, 0.28, 85, "work"], [0.9, 0.02, 0.24, 14, "work"]], weight: 0.04 } },      // needles prickle, and torn paper is drawn in with a long rustle
      near: { "home-fire": { from: 0.08, full: 0.34, wave: [3100, 0.025, 0.01], every: 560, hit: [0.04, 0.26, 11], chance: true } } },      // the fire flickers warm and spits now and then
    church: { floor: "marble", wall: "stone", stuff: "oak", post: "stone", dark: "breath", beat: [360, "X..", ".xx"], whirl: 0.9,      // a waltz
      cleaning: { at: 1, work: [0.085, 0.055], wave: [8.5, 1], grain: [2.6, 0.15, 0.03, 110, "work"] },      // petals, solemn and slow: it swells like an organ
      runs: { "home-rice": { at: 0.20, grain: [[0.34, 0, 0.20, 7, "work"], [2.6, 0, 0.40, 9, "work"]] },      // rice on stone: small pearls, and one that jumps
        "home-floor": { at: 0.24, joint: { x: 4.4, z: 4.4, hit: [[0.05, 0.22, 11], [0, 0.09, 110, 130]] }, grain: [1.6, 0, 0.07, 8, "work"] } } },      // large slabs, and each of them echoes in the nave
    field: { floor: "stubble", wall: "wood", stuff: "sheet", post: "straw", dark: "breath", beat: [320, "X.x.X.x.", "..x...x."], whirl: 1.0,
      runs: { "home-mow": { at: 0.32, moves: [0.02, 0.01], wave: [1.55, 0.9], joint: { x: 1.24, hit: [0.10, 0.07, 18], covered: 0.95 } },      // mown (always heard, so no under): the rows of stubble, felt across them and not along them
        "home-cut": { at: 0.7, work: [0.04, 0.03], grain: [0.75, 0.03, 0.52, 10, "work"], weight: 0.06, shape: "late" } } },      // ears that burst, one by one, between the beats of the reel
    barn: { floor: "planks", wall: "wood", stuff: "wood", post: "oak", dark: "breath", beat: [290, "X.xxX.xx", ".x...x.."], whirl: 1.2,
      cleaning: { at: 1, work: [0.08, 0.01], wave: [2.2, 0.8], grain: [3.0, 0.36, 0.02, 130, "work"], edge: [0.06, 0.34] },      // a small baler: straw is soft and thick, and now and then the press shoves, long and dull
      runs: { "home-rake": { at: 0.3, work: [0.02, 0.01], grain: [[0.44, 0.01, 0.28, 30, "work"], [1.4, 0.06, 0.46, 9, "work"]], weight: 0.05 },      // stalks that bend, and one that breaks
        "home-floor": { at: 0.24, joint: { x: 4.2, hit: [[0.22, 0.10, 24], [0.10, 0.03, 20, 90]], covered: 0.9 }, grain: [1.6, 0, 0.07, 8, "work"] } } },      // wide old boards, muffled as long as straw lies on them
    build: { floor: "earth", under: "earth", wall: "concrete", stuff: "sheet", post: "metal", dark: "breath", beat: [270, "X.X.x.X.", "x..xx..x"], whirl: 1.0,
      runs: { "home-dozer": { at: 0.34, moves: [0.024, 0.004], wave: [1.2, 0.8], grain: [5.5, 0.32, 0.18, 30] },      // on the bare slab the tracks run quietly, once in a while a link clacks
        "home-grit": { at: 0.40, work: [0.05, 0.04], grain: [[2.3, 0.74, 0.40, 60, "work"], [0.26, 0.07, 0.44, 11, "work"]], weight: 0.12, shape: "late" } } },      // rubble in the mud: gravel crunches, and every few metres a boulder under the blade
    autumn: { floor: "leafy", under: "leafy", wall: "rough", stuff: "wood", post: "tree", dark: "breath", beat: [350, "X..x..", "..x..x"], whirl: 1.3, slides: [0.02, 0.05],      // on leaves it skids a little in bends
      cleaning: { at: 1, work: [0.02, 0.07], wave: [3.4, 0.9], grain: [0.30, 0, 0.24, 22, "work"], edge: [0.06, 0.34] },      // air, not blades: it comes in gusts, dry leaves rustle in them
      runs: { "home-rake": { at: 0.5, work: [0.01, 0.04], wave: [3.4, 0.9], grain: [[0.26, 0.01, 0.28, 18, "work"], [2.8, 0.24, 0.72, 11, "work"]] } } },      // crisp leaves, and every few metres a twig that snaps
    stadium: { floor: "turf", under: "turf", wall: "boards", stuff: "metal", post: "metal", dark: "heart", beat: [220, "X.X.XXX.", "....XXX."], whirl: 1.6,      // the stand claps
      cleaning: { at: 1, work: [0.10, 0.10], wave: [0.95, 0.6], grain: [0.21, 0, 0.16, 9, "work"], edge: [0.06, 0.34] },      // a reel mower on short, thick turf: it rolls and purrs, fine as a comb
      runs: { "home-mow": still,
        "home-cut": { at: 0.7, work: [0.05, 0.07], wave: [5.5, 0.85], grain: [0.24, 0, 0.15, 9, "work"] } },      // stripe by stripe the blades lean towards it or away: once firmer, once softer
      near: { "home-crowd": { from: 0.24, full: 0.6, wave: [2600, 0.10, 0.06], every: 90, hit: [0, 0.12, 10], chance: true } },      // the stands: one long swell with clapping in it, only while they are excited
      hits: { "home-cheer": [[0.18, 0.26, 2400, 0, "swells"], [0.16, 0.30, 16, 2500], [0.16, 0.30, 16, 2720], [0.22, 0.40, 18, 2940]] } },      // a roar, and then three claps of the whole ground
    football: { floor: "frozen", wall: "soft", stuff: "metal", post: "metal", slides: [0.06, 0.02], dark: "heart", beat: [260, "X..X..X.", "...x..xx"], whirl: 1.5,
      cleaning: { at: 1, work: [0.06, 0.05], wave: [0.9, 0.6], grain: [0.60, 0.04, 0.22, 13, "work"], edge: [0.06, 0.34] },      // thin, dry snow: a light flurry; the rest is in home-snow
      runs: { "home-snow": { at: 0.66, work: [0.18, 0.12], wave: [3.4, 0.85], grain: [[1.6, 0.50, 0.26, 52, "work"], [0.80, 0.06, 0.56, 12, "work"]], weight: 0.08, shape: "early" },      // the frozen crust: it breaks sheet by sheet, crisp, with single plates in it; lighter than the knee-deep snow of the garden in winter
        "home-blower": { at: 0.28, moves: [0.02, 0.02], wave: [2.25, 0.9], grain: [1.7, 0.05, 0.16, 10], joint: { x: 4.5, hit: [[0.20, 0.10, 30], [0.14, 0.06, 26, 150]], covered: 0.6 } } },      // the frozen pitch, felt as long as the blower runs: a stiff blade of grass, and every ten yards the line, front wheels, back wheels
      near: { "home-crowd": { from: 0.17, full: 0.50, wave: [1700, 0.07, 0.05], every: 240, hit: [[0.05, 0.12, 12], [0.02, 0.10, 12, 70]], chance: true } },      // the stands murmur and clap when something happens
      hits: { "home-cheer": [[0.14, 0.18, 2200, 0, "swells"], [0.28, 0.10, 44, 500], [0.28, 0.10, 44, 860], [0.36, 0.12, 50, 1220]] } },      // they stamp their feet: one, two, three
    cinema: { floor: "aisle", wall: "velvet", stuff: "velvet", post: "metal", dark: "heart", beat: [330, "X...x...", "...x...x"], whirl: 1.0,
      cleaning: { at: 1, work: [0.06, 0.03], wave: [1.3, 1], grain: [2.2, 0.05, 0.36, 12, "work"], edge: [0.05, 0.5] },      // the brush in the thick carpet, with a stray kernel in it
      runs: { "home-rug": { at: 0.24, moves: [0.05, 0], wave: [0.8, 0.8], grain: [1.4, 0.10, 0, 60], weight: 0.05 },
        "home-crunch": { at: 0.28, grain: [[0.36, 0.12, 0.20, 30, "work"], [1.1, 0.14, 0.76, 11, "work"]], weight: 0.04 } } },      // popcorn: airy, it gives way, and then one kernel pops
    drivein: { floor: "ramps", under: "ramps", wall: "wood", stuff: "sheet", post: "metal", dark: "heart", beat: [270, "X.x.X.xx", "..x...x."], whirl: 1.4,
      cleaning: { at: 1, work: [0.12, 0.02], wave: [2.7, 0.9], grain: [0.95, 0.44, 0.10, 46, "work"], edge: [0.06, 0.34] },      // a wild meadow up to the bumpers: it goes in surges, tussock after tussock
      runs: { "home-cut": { at: 0.6, work: [0.17, 0.05], wave: [2.7, 0.9], grain: [[0.26, 0.08, 0.30, 14, "work"], [1.4, 0.64, 0.16, 74, "work"]], weight: 0.08, shape: "late" } } },      // dry stalks between them, and now and then a thick tuft that has to be bitten through
    museum: { floor: "granite", wall: "glass", stuff: "glass", post: "bone", dark: "heart", beat: [390, "X....x..", "..x....x"], whirl: 0.9,
      cleaning: { at: 1, work: [0.026, 0.036], wave: [0.6, 1], grain: [1.4, 0, 0.12, 18, "work"] },      // a fine rustle that keeps breaking off
      runs: { "home-snow": { at: 0.36, grain: [0.46, 0.01, 0.17, 14, "work"], weight: 0.02 },      // little pieces of foam, light as nothing
        "home-crunch": { at: 0.15, joint: { x: 3.7, z: 3.7, skew: 0.5, covered: 0, hit: [[0, 0.10, 12], [0, 0.18, 12, 36], [0, 0.28, 12, 72], [0, 0.16, 12, 108]] } } } },      // one of them squeaks on the granite: it rises, and slips away
    toyshop: { floor: "toyboards", wall: "glass", stuff: "wood", post: "wood", dark: "clock", beat: [210, "X.x.x.x.", "x.x.X.x."], whirl: 1.9,
      cleaning: { at: 1, work: [0.05, 0.03], wave: [4.2, 1], grain: [3.0, 0, 0.16, 9, "work"] },      // all soft, so that every button and cog stands out
      runs: { "home-snow": { at: 0.3, work: [0.14, 0.07], wave: [4.2, 1], grain: [2.3, 0.20, 0.03, 150, "work"], weight: 0.08, shape: "late" },      // wool: a long thread pulls, holds on and lets go
        "home-breeze": still } },
    saloon: { floor: "saloon", wall: "wood", stuff: "oak", post: "wood", dark: "heart", beat: [200, "X.x.X.x.", ".x.x.x.x"], whirl: 1.6,
      cleaning: { at: 1, work: [0.045, 0.035], wave: [0.95, 0.9], grain: [2.2, 0.03, 0.14, 10, "work"] },      // chaff that is swept up in short strokes
      runs: { "home-crunch": { at: 0.34, joint: { x: 4.7, z: 3.9, skew: 0.4, covered: 0, hit: [[0.24, 0.06, 110], [0.08, 0.72, 13, 118]] }, grain: [[1.2, 0.14, 0.64, 14, "work"], [0.75, 0.18, 0.06, 48, "work"]] },      // a peanut shell: first it is pressed, slowly, then it cracks; the others lie loose, one here, one there, and never in step
        "home-floor": { at: 0.24, joint: { x: 1.25, hit: [[0.12, 0.07, 22], [0, 0.05, 12, 55]] }, grain: [3.4, 0.04, 0.11, 12] },      // hollow boards of a dance floor, only a hint of them
        "home-sand": { at: 0.28, work: [0.11, 0.05], wave: [3.1, 0.95], grain: [2.6, 0.02, 0.14, 14, "work"] } },      // red dust on the porch: long soft drifts, and without a crack
      near: { "home-wind": { from: 0.08, full: 0.40, wave: [2700, 0.08, 0.03] } } },      // the wind of the street, only out there
    restaurant: { floor: "terracotta", wall: "plaster", stuff: "wood", post: "stone", dark: "breath", beat: [230, "X..x..", "x.xx.x"], whirl: 1.1,      // a tarantella
      cleaning: { at: 1, work: [0.044, 0.010], wave: [2.9, 0.9], grain: [2.6, 0.10, 0.02, 66, "work"] },      // slippery, in long draughts
      runs: { "home-sand": flour,
        "home-floor": { at: 0.24, joint: { x: 1.4, z: 1.4, skew: 0.5, hit: [0.08, 0.09, 15] }, grain: [1.6, 0, 0.07, 8, "work"] },      // warm clay tiles, laid like bricks, hardly there
        "home-noodles": { at: 0.42, work: [0.075, 0.01], wave: [4.2, 1], joint: { x: 3.6, z: 3.6, skew: 0.5, covered: 0, hit: [[0.10, 0.01, 70], [0.18, 0.02, 70, 70], [0.28, 0.03, 70, 140], [0.06, 0.50, 12, 214]] }, grain: [2.1, 0.15, 0.02, 68, "work"], weight: 0.12, shape: "late" } },      // a spaghetto: it is pulled, gets longer and stronger, and flicks off
      near: { "home-water": { from: 0.12, full: 0.28, wave: [6400, 0.10, 0.02] } } },
    joinery: { floor: "workshop", wall: "wood", stuff: "oak", post: "oak", dark: "clock", beat: [280, "X..xX..x", "x.x.x.x."], whirl: 1.7,
      cleaning: { at: 1, work: [0.07, 0.06], wave: [2.2, 1], grain: [1.3, 0.03, 0.16, 18, "work"], edge: [0.05, 0.5] },      // long strokes, like a plane on a board
      runs: { "home-sand": { at: 0.26, work: [0.05, 0.04], wave: [0.46, 0.7], grain: [1.4, 0.02, 0.12, 14, "work"], weight: 0.03 },      // sawdust: a soft purr by the saws
        "home-shavings": { at: 0.28, grain: [[0.50, 0.05, 0.25, 34, "work"], [1.4, 0.12, 0.40, 62, "work"]], weight: 0.03, shape: "late" } },      // curls of wood: springy, pressed flat one after the other
      near: { "home-stream": { from: 0.12, full: 0.32, every: 760, hit: [[0.18, 0.02, 90], [0.05, 0.10, 60, 200]] },
        "home-clock": { full: 0.16, every: 430, turns: [[0, 0.15, 9], [0.05, 0.07, 11], [0, 0.09, 9]], chance: true } } },      // a wall full of cuckoo clocks, and no two of them agree
    pirate: { floor: "ship", wall: "hull", stuff: "metal", post: "oak", dark: "drip", beat: [340, "X..X..", "..x.xx"], whirl: 1.3,
      cleaning: { at: 1, work: [0.045, 0.065], wave: [2.0, 0.9], grain: [0.75, 0.03, 0.28, 10, "work"] },      // metal along the brushes
      runs: { "home-sand": like("home-sand", { moves: [0.05, 0.01], grain: [0.6, 0.12, 0.08, 26, "work"], weight: 0.10 }),
        "home-floor": { at: 0.24, joint: { x: 0.92, hit: [0.13, 0.02, 30] }, wave: [9, 0.5], grain: [1.6, 0, 0.07, 8, "work"] },      // planks with tar between them, softer than before: the sway of the ship goes before them
        "home-coins": { at: 0.5, joint: { x: 3.3, z: 3.3, skew: 0.5, covered: 0, hit: [[0.44, 0.20, 60], [0.05, 0.74, 13, 64], [0.02, 0.56, 12, 118], [0, 0.40, 12, 180], [0, 0.26, 11, 255]] }, grain: [[0.31, 0.05, 0.72, 12, "work"], [1.6, 0.14, 0.90, 18, "work"]], weight: 0.12, shape: "early" } },      // the heap slides, and coins jingle after it, slower and slower; single doubloons in between, no rattling
      near: { "home-ship": { from: 0.12, full: 0.36, wave: [6400, 0.11, 0.01] } } },      // she leans over and back, slowly
    island: { floor: "beach", under: "beach", wall: "water", stuff: "wood", post: "tree", dark: "breath", beat: [320, "X...x.x.", "x.x..x.x"], whirl: 1.0,
      cleaning: { at: 1, work: [0.05, 0], wave: [2.4, 0.9], grain: [1.9, 0.30, 0.02, 130, "work"], edge: [0.04, 0.30] },      // wet weed that stretches and lets go: long, soft tugs
      runs: { "home-weed": { at: 0.36, work: [0.07, 0], wave: [2.4, 0.9], grain: [[0.85, 0.24, 0.04, 70, "work"], [2.6, 0.02, 0.42, 12, "work"]], weight: 0.16, shape: "late" },      // knee-deep and slippery, and now and then one of its bladders pops
        "home-leaves": { at: 0.3 } } },      // the palms overhead are only heard: they do not lie under the wheels
    jungle: { floor: "hewn", wall: "rough", stuff: "stone", post: "tree", dark: "heart", beat: [240, "X..X.X..", ".x.x.x.x"], whirl: 1.2,
      cleaning: { at: 1, work: [0.040, 0.010], wave: [2.6, 0.8], joint: { x: 4.6, z: 5.2, skew: 0.5, covered: 0, hit: [[0.12, 0.44, 13], [0.07, 0.32, 11, 42], [0.04, 0.22, 10, 78]] }, grain: [1.5, 0.13, 0.01, 70, "work"] },      // under it a root tears: three quick fibres
      runs: { "home-leaves": { at: 0.2, grain: [2.6, 0.04, 0.24, 40, "work"] },      // a leaf as large as a hand
        "home-floor": { at: 0.24, joint: { x: 3.0, z: 3.0, hit: [0.24, 0.07, 34] }, grain: [2.4, 0.03, 0.13, 12] },      // hewn slabs, far apart, and a small stone of the border
        "home-moss": { at: 0.6, work: [0.05, 0], wave: [4.1, 1], grain: [1.15, 0.23, 0.02, 96, "work"], weight: 0.08, shape: "late" } } },      // cushion after cushion comes off, thick and soft
    castle: { floor: "baked", wall: "stone", stuff: "oak", post: "stone", dark: "heart", beat: [340, "X...X.x.", "..x....x"], whirl: 0.9,
      cleaning: { at: 1, work: [0.030, 0.030], wave: [1.6, 0.9], joint: { x: 4.4, z: 3.7, skew: 0.5, covered: 0, hit: [[0.06, 0.46, 11], [0.04, 0.36, 11, 46], [0.03, 0.27, 10, 92], [0.02, 0.19, 10, 138], [0, 0.12, 10, 184]] }, grain: [1.3, 0.02, 0.14, 10, "work"] },      // rarely a dry handful breaks in a row, each crack weaker than the one before, like a stick along a fence
      runs: { "home-floor": { at: 0.24, joint: { x: 1.15, z: 1.15, hit: [0.07, 0.09, 13] }, grain: [5.6, 0.06, 0.16, 14] },      // small baked tiles, hardly there, and here and there a lion under a wheel
        "home-rush": { at: 0.6, work: [0.04, 0.03], wave: [1.6, 0.9], grain: [[0.55, 0.06, 0.16, 42, "work"], [2.3, 0.36, 0.14, 90, "work"]], weight: 0.08 } } },      // a thick litter of rushes: springy stalks that bend, and now and then a whole bundle
    dungeon: { floor: "slabs", wall: "rough", stuff: "oak", post: "stone", dark: "drip", beat: [360, "X.....X.", "x...x..."], whirl: 0.8,
      cleaning: { at: 1, work: [0.10, 0.02], wave: [2.3, 1], grain: [0.95, 0.24, 0.03, 78, "work"] },      // long, tough gulps
      runs: { "home-under": still,
        "home-floor": { at: 0.24, joint: { x: 2.3, z: 1.8, skew: 0.4, hit: [0.20, 0.10, 26] }, grain: [3.2, 0.07, 0.07, 16] },      // rough slabs, calm once they lie bare
        "home-goo": { at: 0.62, work: [0.08, 0.01], wave: [1.3, 1], grain: [1.05, 0.34, 0.05, 86, "work"], weight: 0.22, shape: "late" } },      // slime holds on and lets go, only where it still stands (until now also on the clean floor)
      near: { "home-goo": { from: 0.30, full: 0.66, every: 900, hit: [[0.22, 0.03, 190, 0, "swells"], [0.02, 0.44, 11, 185]], chance: true } } },      // a bubble rises, and bursts
    billiard: { floor: "railwood", wall: "cushion", stuff: "wood", post: "glass", dark: "clock", beat: [245, "X..xX.x.", ".xx..x.x"], whirl: 1.5,
      cleaning: { at: 1, work: [0.075, 0.030], wave: [5.4, 1], grain: [3.0, 0.02, 0.16, 26, "work"] },      // long, even strokes with a rest between them, like a cue that is chalked
      runs: { "home-rug": { at: 0.24, moves: [0.03, 0], wave: [2.4, 0.7], weight: 0.04 },
        "home-sand": { at: 0.34, work: [0.020, 0.012], wave: [1.1, 1], grain: [[0.9, 0.02, 0.12, 10, "work"], [7.0, 0.20, 0.34, 20, "work"]], weight: 0.03 },      // chalk on the cloth: powder, and rarely a lump that breaks
        "home-crunch": { at: 0.34, grain: [[0.14, 0.05, 0.48, 12, "work"], [0.5, 0.10, 0.34, 14, "work"]], weight: 0.05 } } },
  };
})();
