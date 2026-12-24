// The window of a 3D game while a won round is celebrated and the next place is built: the real page (templates/overlays/_world.html)
// with a made-up server, a made-up game and a clock that only moves when a check says so. Run by tests/test_shine.py, or by hand:
// node tests/world_check.mjs <Station Shine's page as a file> <{ "won": the state of a won round with a vote, "next": the round after it }>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const JS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "static/js/"), HTML = fs.readFileSync(process.argv[2], "utf8"), STATES = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const OWN = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((code) => code.includes("const WORLD"));
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };

const BROWSER = `
  location.search = ""; location.href = "http://127.0.0.1/overlay/shine"; innerWidth = 1280; innerHeight = 720; sessionStorage = localStorage;
  requestAnimationFrame = function (run) { return setTimeout(function () { run(performance.now()); }, 16); };
  document.createRange = function () { return { selectNodeContents() {}, getBoundingClientRect() { return { width: 10 }; } }; };`;
const AROUND = `
  const any = function () { return new Proxy(function () {}, { get: function (_it, key) { return key === Symbol.toPrimitive ? function () { return 0; } : key === "then" ? undefined : any(); }, apply: function () { return any(); } }); };
  SFX = any(); FX = any(); PLAY = any(); ART.medal = function () { return "<svg></svg>"; };
  PAD = { open: function () { return { used: false, pad: null, changed: function () {}, name: String }; } };`;
/** A game that takes three seconds to build a place, notes in which round something happened, and says every two seconds that it is here. */
const GAME = `
  P3.load = P3.extras = P3.physics = P3.shapes = function () { return Promise.resolve({}); };
  HAPPENED = []; BUILT = [];
  SHINE = { FEEL: {}, start: function* (_three, given) {
    let state;
    const place = function* (next) { yield [0.5, "dust"]; yield new Promise(function (done) { setTimeout(done, 3000); }); state = next; BUILT.push(next.round); };
    yield* place(given.state);
    setInterval(function () { given.session.post("report", {}); }, 2000);
    CLEAN = function () { given.session.post("won", { seconds: 5 }).then(function (answer) { if (!answer.success) setTimeout(CLEAN, 2500); }); };      // the last dirt is gone: said again until the server has heard it
    return { round: place, open: function () {}, won: function () {}, state: function (next) { state = next; return false; }, event: function (data) { HAPPENED.push([state.round, data.effect]); } };
  } };`;

/** The window, opened while `left` seconds of the celebration remain. The server knows one seat, and forgets it when it is started again. */
function celebrate(left, held = false) {
  const it = { seat: "", round: structuredClone(STATES.won), ends: left * 1000, held, asked: [], lines: new Set() };
  it.state = () => ({ ...structuredClone(it.round), held: it.held, left: it.round.phase === "won" ? Math.max(0, it.ends - it.page.time) / 1000 : 0 });
  it.begin = () => { it.round = { ...structuredClone(STATES.next), round: it.round.round + 1, seed: it.round.seed + 1 }; };
  it.page = open(HTML, [{ code: BROWSER }, JS + "overlay.js", { code: AROUND }, JS + "play3d.js", { code: GAME }, { code: OWN }], (url, body) => {
    const what = url.split("/").pop();
    if (!url.startsWith("/api/shine/")) return {};
    it.asked.push([what, it.page.time]);
    if (what === "seat") { it.seat = body.page; return { granted: true, state: it.state() }; }
    if (it.seat !== body.page) return { success: false, error: "This window does not play the game." };
    if (what === "won") { it.round = { ...structuredClone(STATES.won), round: it.round.round, seed: it.round.seed }; it.ends = it.page.time + 30000; setTimeout(() => it.page.news("shine_updated", { event: "won", state: it.state() })); return {}; }
    if (what !== "begin") return {};
    if (it.held || it.state().left > 0 || it.round.phase !== "won") return { success: false };
    it.begin();
    return { state: it.state() };
  });
  it.text = (id) => it.page.$("#" + id).textContent;
  it.pass = async (seconds) => { for (let i = 0; i < seconds * 4; i++) { await it.page.pass(250); if (it.text("line")) it.lines.add(it.text("line")); } };
  it.news = async (event) => { it.page.news("shine_updated", { event, state: it.state() }); await it.pass(0.5); };
  it.event = (data) => it.page.news("shine_event", { id: 1, ...data });
  it.restart = () => { it.seat = ""; };
  it.since = (what, from) => it.asked.filter(([name, at]) => name === what && at >= from).map(([, at]) => (at - from) / 1000);
  it.away = () => it.page.$("#stage").classList.contains("away") || it.page.errors.length > 0;
  return it;
}

{ // opened in the middle of the celebration
  const it = celebrate(30);
  await it.pass(10);
  check("a window opened in the celebration asks for votes", !it.page.$("#ballot").hidden && it.page.window.document.querySelectorAll(".choice").length === STATES.won.vote.length && /\d/.test(it.text("next")), it.text("next"));
  check("it does not announce a place that is already clean", it.lines.size === 0, [...it.lines]);
  const row = it.page.$("#podium").children[0];
  await it.news("clock");
  await it.pass(4);
  check("the podium is built once, and not again with every piece of news", row && it.page.$("#podium").children[0] === row);
  it.event({ effect: "vote", votes: [0, 2, 1] });
  check("votes are counted on the card", it.page.window.document.querySelectorAll(".choice u").map((node) => node.textContent).join() === "0,2,1");
  await it.pass(24);
  check("then the next place is built and announced as the chat's choice", it.page.window.BUILT.length === 2 && !it.away() && [...it.lines].some((said) => said.startsWith("The chat has chosen")), [it.page.window.BUILT, [...it.lines], it.page.errors]);
}
{ // opened when the celebration is just over
  const it = celebrate(0);
  await it.pass(20);
  check("a window opened when the celebration is over opens first and then goes on", !it.away() && it.page.window.BUILT.length === 2 && it.since("begin", 0).length === 1, [it.page.window.BUILT, it.page.errors]);
}
{ // TikTok is not connected
  const it = celebrate(30);
  await it.pass(10);
  it.held = true;
  await it.news("clock");
  await it.pass(60);
  check("while the chat is away the card says so and no round begins", it.text("next") === "The chat is not connected right now. The clock waits." && !it.since("begin", 0).length, it.text("next"));
  it.held = false; it.ends = it.page.time + 5000;
  await it.news("clock");
  check("then the clock goes on", /\d/.test(it.text("next")), it.text("next"));
  await it.pass(12);
  check("and the next round begins", it.page.window.BUILT.length === 2 && !it.away());
}
{ // TikNova is started again during the vote
  const it = celebrate(40);
  await it.pass(10);
  const at = it.page.time;
  it.restart();
  await it.pass(5);
  const again = it.since("seat", at);
  check("after a restart in the vote the window sits down again at once, once, with time left to vote", again.length === 1 && again[0] <= 2.5 && it.state().left > 20 && !it.since("begin", 0).length, again);
  await it.pass(35);
  check("and the next round begins when the time is up", it.page.window.BUILT.length === 2 && !it.away(), it.page.window.BUILT);
}
{ // the same while the clock waits, and the news that it goes on is missed
  const it = celebrate(30, true);
  await it.pass(10);
  it.restart();
  it.held = false; it.ends = it.page.time + 20000;
  await it.pass(5);
  check("a restart while the clock waits does not leave the card waiting", /\d/.test(it.text("next")), it.text("next"));
  await it.pass(25);
  check("and the game goes on", it.page.window.BUILT.length === 2 && !it.away(), it.page.window.BUILT);
}
{ // the last dirt goes while TikNova is away
  const it = celebrate(0);
  await it.pass(20);
  it.restart();
  it.page.window.CLEAN();
  await it.pass(8);
  check("a round that is finished while TikNova is away is won when it is back", it.round.phase === "won" && /\d/.test(it.text("next")), [it.round.phase, it.text("next")]);
  await it.pass(40);
  check("and the next one follows", it.page.window.BUILT.length === 3 && !it.away(), it.page.window.BUILT);
}
{ // the streamer wants another round while a place is being built, and a gift comes after that
  const it = celebrate(6);
  for (let i = 0; i < 80 && it.round.phase === "won"; i++) await it.pass(0.25);
  await it.pass(1);
  it.begin();
  const last = it.round.round;
  await it.news("round");
  it.event({ effect: "drone", who: { username: "mia", nickname: "Mia" }, times: 1 });
  await it.pass(20);
  check("a gift for the new round happens in the new round", JSON.stringify(it.page.window.HAPPENED) === JSON.stringify([[last, "drone"]]) && !it.away(), [last, it.page.window.HAPPENED, it.page.window.BUILT, it.page.errors]);
}
console.log(failed ? `${failed} failed` : "all fine");
process.exit(failed ? 1 : 0);
