/* The rules of the 3D games in static/js/played.js against the ones in tiknova/hosted.py, run by tests/test_played.py with Node: it has played long rounds
   with the server's rules and written down everything that went in and everything that came out. Here the same goes in, with the same clock and the same
   dice, and every answer, every message, every state, every coin and everything that is kept has to be the same.
       node tests/played_check.mjs rounds.json [another played.js] */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const told = JSON.parse(fs.readFileSync(process.argv[2], "utf8")), source = process.argv[3] || path.join(root, "static/js/played.js");
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed += 1; console.log((ok ? "ok   " : "FAIL ") + name + (ok || detail === undefined ? "" : "  " + detail)); };
const window = {};
new Function("window", fs.readFileSync(source, "utf8"))(window);      // nothing else is there: a rule that asks for a page, a clock or a server fails
const { PLAYED } = window;

/** The first place where two values differ, in words, or "". */
function differs(want, have, at = "") {
  if (want === have) return "";
  if (typeof want === "number" && typeof have === "number" && Math.abs(want - have) <= 1e-9 * Math.max(1, Math.abs(want))) return "";      // a sum of fractions may end in another last digit
  if (!want || !have || typeof want !== "object" || typeof have !== "object" || Array.isArray(want) !== Array.isArray(have)) return `${at || "it"}: ${JSON.stringify(want)} on the server, ${JSON.stringify(have)} here`;
  for (const key of new Set([...Object.keys(want), ...Object.keys(have)])) { const found = differs(want[key], have[key], at ? at + "." + key : key); if (found) return found; }
  return "";
}
const plain = (value) => JSON.parse(JSON.stringify(value === undefined ? null : value));
const MAPS = ["people", "guests", "taps", "votes"];

function replay(name, script) {
  const box = structuredClone(script.kept), said = [], earned = [], dice = [...script.dice];
  let now = 0, knobs = {}, threw = 0;
  const host = {
    clock: () => now, random: () => { if (!dice.length) threw += 1; return dice.length ? dice.shift() : 0.5; },
    store: { get: (key) => (key in box ? structuredClone(box[key]) : null), set: (key, value) => { box[key] = plain(value); } },
    emit: (event, data) => said.push([event, plain(data)]), decks: script.decks, skins: script.skins,
    known: () => script.known, playable: () => knobs.playable, about: (deck) => script.about[deck] || {}, face: (deck) => ({ picture: "/" + deck + ".webp" }),
    asks: () => !knobs.polling, connected: () => knobs.connected, avatar: (_name, link) => link || "", gift: (gift) => script.pictures[gift.toLowerCase()] || "", currency: () => script.currency,
    earn: (person, coins) => earned.push([person.username, coins, person.nickname, person.avatar]),
  };
  const open = () => PLAYED.open(PLAYED.GAMES[script.game], host);
  /** What is kept, as TikNova keeps it: viewers by name instead of in a list. */
  const kept = () => { const all = plain(box), game = all[script.game + "_game"]; if (game) MAPS.forEach((map) => { if (Array.isArray(game[map])) game[map] = Object.fromEntries(game[map]); }); return all; };
  let game = open();
  for (const [n, step] of script.steps.entries()) {
    now = step.now; knobs = step.knobs; said.length = earned.length = 0;
    const does = { post: () => game.post(step.with[0], step.with[1]), configure: () => game.configure(step.with[0]), now: () => game.now(), places: () => game.places(), restart: () => { game = open(); return null; } }[step.do]
      || (() => { const answer = game[step.do](...(step.with || [])); return step.do === "chat" ? answer : null; });
    const answer = plain(does()), seen = [plain(said), plain(earned)], state = plain(game.now().state);      // after a restart a look at the state loads the game, and that throws dice, as on the server
    const have = { answer, said: seen[0], earned: seen[1], state, dice: dice.length, kept: step.kept ? kept() : undefined };
    const want = { answer: step.answer, said: step.said, earned: step.earned, dice: step.dice, kept: step.kept, state: step.state };
    const wrong = differs(want, have) || (threw ? "it threw the dice more often than the server" : "");
    if (wrong) { check(`${name}: ${script.steps.length} steps`, false, `step ${n + 1}, ${step.do} ${JSON.stringify(step.with || []).slice(0, 300)}: ${wrong.slice(0, 700)}`); return; }
  }
  check(`${name}: ${script.steps.length} steps`, true);
}

for (const [name, script] of Object.entries(told.scripts)) replay(name, script);

// The two games are described in both places
for (const [key, want] of Object.entries(told.games)) {
  const have = PLAYED.GAMES[key], other = (coins) => { const found = have.others.find(([from]) => coins >= from); return found ? [found[1], 1] : [have.other, Math.max(1, coins)]; };
  const names = ["key", "name", "helps", "troubles", "names", "gifts", "most", "support", "peak"], wrong = differs(want.game, Object.fromEntries(names.map((one) => [one, have[one]]))) || want.others.map(([coins, does]) => differs(does, other(coins), coins + " coins")).find(Boolean);
  check(key + ": the same effects, gifts and names on both sides", !wrong, wrong);
}
check("both games of the server are here", !differs(Object.keys(told.games).sort(), Object.keys(PLAYED.GAMES).sort()));

// What a viewer can write as a number, in every script there is
{
  const box = {}, votes = [];
  const game = PLAYED.open(PLAYED.GAMES.home, { clock: () => 100, random: () => 0, store: { get: (key) => box[key] || null, set: (key, value) => { box[key] = plain(value); } }, emit: () => {}, decks: ["a", "b", "c", "d", "e"], asks: () => true, connected: () => true,
    avatar: () => "", gift: () => "", currency: () => "", earn: () => {} });
  game.configure({ enabled: true }); game.post("seat", { page: "one" }); game.post("won", { page: "one", seconds: 5 });
  told.numbers.forEach(([text, vote], n) => { const heard = game.chat({ username: "v" + n, nickname: "", message: text }); if (heard !== vote >= 0) votes.push(text); });
  const counted = told.numbers.reduce((all, [, vote]) => { if (vote >= 0) all[vote] += 1; return all; }, [0, 0, 0]);
  check(`${told.numbers.length} ways to write a number: the same ones are votes`, !votes.length, JSON.stringify(votes.slice(0, 20)));
  check("and they vote for the same place", !differs(counted, game.now().state.vote.map((one) => one.votes)), JSON.stringify(game.now().state.vote.map((one) => one.votes)) + " instead of " + JSON.stringify(counted));
}
console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
