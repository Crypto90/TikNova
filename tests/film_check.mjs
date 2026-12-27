/* Check of the films in the list of levels (static/js/dashboard/worlds.js), run by tests/test_play3d.py with Node: only the tile one is on
   shows its film, however late the film gets going, and a mouse that only passes loads nothing. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), source = fs.readFileSync(path.join(root, "static/js/dashboard/worlds.js"), "utf8");
const from = source.indexOf("  let moving = null"), to = source.indexOf('  $("#home-gallery").addEventListener("pointerover"');
let failed = 0; const check = (name, ok) => { if (!ok) { failed += 1; console.log("FAIL " + name); } };
check("the part of worlds.js that plays the films is found", from > 0 && to > from);

let clock = 0, timers = [], films = [];
const later = (run, ms) => { const one = { run, at: clock + ms }; timers.push(one); return one; }, never = (one) => { timers = timers.filter((k) => k !== one); };
const pass = (ms) => { const end = clock + ms; for (;;) { const next = timers.filter((k) => k.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) break; clock = next.at; never(next); next.run(); } clock = end; };
const video = () => { const names = new Set(), on = {}; const film = { classList: { add: (n) => names.add(n), remove: (n) => names.delete(n), contains: (n) => names.has(n) }, there: false, setAttribute() {}, removeAttribute() {}, load() {}, addEventListener: (n, run) => { on[n] = run; }, starts: () => on.playing && on.playing(), play: () => Promise.resolve(), remove() { film.there = false; } }; films.push(film); return film; };
const tile = (place) => ({ dataset: { place } }), move = new Function("$", "$$", "document", "window", "have", "setTimeout", "clearTimeout", source.slice(from, to) + "\nreturn move;")(
  () => ({ append: (film) => { film.there = true; } }), () => films.filter((film) => film.there), { createElement: video }, { matchMedia: () => ({ matches: false }) }, { media: "https://example.org/" }, later, never);
const shown = () => films.filter((film) => film.there && film.classList.contains("on")).length, one = tile("one"), two = tile("two");

move(one); pass(100); move(null); pass(400); check("a mouse that only passes loads nothing", films.length === 0);
move(one); pass(200); films[0].starts(); check("the tile one stays on shows its film", shown() === 1);
move(two); check("the film of the tile that was left goes at once", shown() === 0);
films[0].starts(); check("and does not come back when it gets going late", shown() === 0);
pass(200); films[1].starts(); check("the next tile shows its own", shown() === 1 && films[1].classList.contains("on"));
move(one); move(two); pass(200); films[1].starts(); check("back on the same tile, only the new film counts", films.length === 3 && !films[1].classList.contains("on")); films[2].starts(); check("which is shown", shown() === 1);
move(null); pass(400); check("nothing is left behind", films.every((film) => !film.there) && shown() === 0);
console.log(failed ? failed + " failed" : "all checks passed"); process.exit(failed ? 1 : 0);
