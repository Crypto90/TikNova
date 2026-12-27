/* Check of the music (static/js/music.js), run by tests/test_play3d.py with Node: the band can play every tune of every place, from the first bar to the end of a round, with
   every signal. Every instrument and drum was recorded, every note has a pitch and a time. One wrong name or sign once left three places without their music, and nobody saw a
   message: the clock of the band failed sixty times a minute, in silence. A tune with such mistakes is made up here as well: the band leaves out what it cannot play and goes on.

   node tests/tunes_check.mjs [folder with scripts of places, instead of paid/home/js] */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), paid = process.argv[2] || path.join(root, "paid/home/js"), read = (file) => fs.readFileSync(file, "utf8");
let failed = 0; const check = (name, ok) => { if (!ok) { failed += 1; console.log("FAIL " + name); } };

let clock = 0, wrong = [], notes = 0, loaded = []; const beats = [];
const fine = (...all) => all.every((one) => one === undefined || Number.isFinite(one));
const band = { on: () => true, awake: () => true, volume() {}, soft() {}, now: () => clock, load: (names) => { loaded = names; return { then: (go) => go() }; },
  play: (name, from, long, how) => { notes += 1; if (typeof from !== "number" || !fine(from, long, how.at, how.rate, how.gain, how.long, how.rise, how.fall, how.pan)) wrong.push(name + " is given a note without a pitch or a time"); } };
const window = { HOME: {}, SFX: { band: () => band } }, world = vm.createContext({ window, performance: { now: () => clock * 1000 }, setInterval: (go) => beats.push(go), clearInterval() {}, setTimeout() {}, console });
for (const file of ["music.js", "games/home_tunes.js", "games/shine_tunes.js"]) vm.runInContext(read(path.join(root, "static/js", file)), world);
const MUSIC = window.MUSIC, tunes = Object.entries(window.HOME.TUNES).concat(Object.entries(window.SHINE_TUNES).map(([name, tune]) => ["shine:" + name, tune]));

/** The tune out of the script of a place that came after the app: from its brace to the one that closes it, with the few names it uses from the lines above. */
function brought(text, start) {
  let end = start, depth = 0, quote = "";
  for (; end < text.length; end++) {
    const sign = text[end];
    if (quote) { if (sign === "\\") end += 1; else if (sign === quote) quote = ""; } else if (sign === '"' || sign === "'" || sign === "`") quote = sign; else if (sign === "/" && text[end + 1] === "/") end = text.indexOf("\n", end);
    else if (sign === "{" || sign === "[") depth += 1; else if ((sign === "}" || sign === "]") && --depth === 0) break;
  }
  let above = "";
  for (let tries = 0; tries < 9; tries++) try { return vm.runInContext("(function () { " + above + " return " + text.slice(start, end + 1) + "; })()", world); } catch (error) {
    const name = /^(\w+) is not defined/.exec(error.message), found = name && new RegExp("\\b" + name[1] + "\\s*=\\s*([^,;]+)").exec(text); if (!found) throw error; above = "const " + name[1] + " = " + found[1] + "; " + above; }
}
for (const file of fs.existsSync(paid) ? fs.readdirSync(paid).filter((name) => name.endsWith(".js")) : []) {
  const text = read(path.join(paid, file)); for (const at of text.matchAll(/HOME\.TUNES\.(\w+)\s*=\s*(?=\{)/g)) tunes.push([at[1], brought(text, at.index + at[0].length)]);
}

/** A round with this tune: quiet at first, everything at the end, with every signal in between. */
function round(tune) {
  wrong = []; const music = MUSIC(tune), tick = beats[beats.length - 1], before = notes;
  try {
    for (const [share, power] of [[0, 0], [0.3, 0], [0.6, 0.6], [1, 1]]) {
      for (let k = 0; k < 120; k++) { clock += 0.5; music.step({ share, power }); tick(); }
      for (const signal of ["helper", "turbo", "crew", "bubbles", "pulse", "party", "badge", "found", "free", "dark", "tornado", "open"]) music.sting(signal);
      for (let part = 0; part < 9; part++) music.part(part);
    }
    music.won(); music.stop();
  } catch (error) { wrong.push("the band stops: " + error.message); }
  return { notes: notes - before, wrong: [...new Set(wrong)] };
}
for (const [name, tune] of tunes) {
  const said = [];
  for (const part of ["pad", "pluck", "bass", "lead", "second"]) if (tune[part] && !MUSIC.RECORDED[tune[part][0]]) said.push(`${part}: nobody recorded "${tune[part][0]}"`);
  for (const [drum, , figure] of tune.beat || []) { if (!MUSIC.DRUMS[drum]) said.push(`beat: nobody recorded "${drum}"`); if (/[^xo.]/.test(figure)) said.push(`beat: a sign nobody knows in "${figure}"`); }
  for (const figure of tune.pluck ? tune.pluck[3] : []) if (/[^0-8.]/.test(figure)) said.push(`pluck: a sign nobody knows in "${figure}"`);
  for (const word of (tune.tune || "").split(/[\s|]+/).filter(Boolean)) if (!/^(-|-?\d+):\d*\.?\d+$/.test(word)) said.push(`tune: a word nobody knows, "${word}"`);
  const heard = round(tune); if (heard.notes < 300) said.push("hardly anything is heard: " + heard.notes + " notes");
  check(`${name}: ${said.concat(heard.wrong).join("; ")}`, !said.length && !heard.wrong.length);
}

const whole = window.HOME.TUNES.living, torn = Object.assign({}, whole, { pad: ["warm", 0.1, 57], second: ["nobody", 0.1, 0], pluck: [whole.pluck[0], 0.4, 57, [".xx.xx", "0.9.x"]], tune: "4:1 r:1 2:2 | r:4", beat: [["snaps", 0.2, "x...", 0], ["shaker", 0.2, "x.x.", 0]] });
const patched = round(torn); check("a tune with wrong names and signs is played without them: " + patched.wrong.join("; "), !patched.wrong.length && patched.notes > 300);
check("and nothing is asked for that was never recorded: " + loaded.join(" "), !loaded.includes("band-warm") && !loaded.includes("band-nobody") && loaded.includes("band-drums"));
console.log(failed ? failed + " failed" : `all checks passed: ${tunes.length} tunes, ${notes} notes`); process.exit(failed ? 1 : 0);
