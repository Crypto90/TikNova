/* Checks of single parts VacuumAdventure's places are made of (static/js/games/home_*.js), run by tests/test_play3d.py with Node. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), window = globalThis.window = { P3: {}, HOME: {}, addEventListener() {} };
for (const part of ["spare", "stalks"]) new Function("window", "document", fs.readFileSync(path.join(root, "static/js/games/home_" + part + ".js"), "utf8"))(window, {});
const HOME = window.HOME; let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; if (!ok || process.argv.includes("-v")) console.log((ok ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };

/* Loose pieces lie in lists, one for every square of the floor. Where a piece lies is kept with 32 bits, and that may round it over the edge of a square: up to version 2.3.1 it then
   got into a list twice, the list had no end, and the page stood still in the middle of a round. Here a push is timed so that a piece comes to lie exactly there. */
{
  const far = { rider: { x: 90, z: 90, heading: 0, vx: 0, vz: 0 }, work: 0, up: 0 }, make = () => {
    let seed = 7, asked = 0; const went = [], pieces = HOME.stalks(THREE, { count: 600, random: () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; }, holds: (x0, z0, x1, z1) => { went.push([x0, z0, x1, z1]); return false; },
      floor: { cols: 16, rows: 16, cell: 1, texture: null, at: () => { if (++asked > 5000) throw new Error("a list without an end"); return 1; } } });
    pieces.blow(0, 0, 12, -9); return { pieces, went, calm: () => { asked = 0; } };
  };
  const cell = (v) => Math.floor(v + 8), first = make(); first.pieces.step(0.05, 0, far); let hits = 0, ended = 0;
  first.went.forEach(([x0, z0, , z1], n) => {
    if (hits > 7 || cell(z0) === cell(z1) || z1 > z0 || cell(z0) === 8) return; const edge = cell(z0) - 8; let low = 0, high = 0.05, one, z = 0;
    for (let k = 0; k < 60; k++) { const dt = (low + high) / 2; one = make(); one.pieces.step(dt, 0, far); z = one.went[n][3]; if (z < edge && Math.fround(z) === edge) break; if (z >= edge) low = dt; else high = dt; }
    if (!(z < edge && Math.fround(z) === edge)) return; hits += 1;
    try { for (let k = 0; k < 20; k++) { one.calm(); one.pieces.step(0.0001, 0, far); one.pieces.blow(0, 0, 12, 0); } } catch (error) { ended += 1; }
  });
  check("a piece can be brought to lie exactly on an edge", hits > 0, hits + " times"); check("and the lists of loose pieces still have an end", ended === 0, ended + " of " + hits + " do not");
}
console.log(failed ? failed + " checks failed" : "all checks passed");
process.exit(failed ? 1 : 0);
