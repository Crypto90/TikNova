// The window of a 3D game while a won round is celebrated and the next place is built: the real page (templates/overlays/_world.html)
// with a made-up server, a made-up game and a clock that only moves when a check says so. Run by tests/test_shine.py, or by hand:
// node tests/world_check.mjs <Station Shine's page as a file> <{ "won": the state of a won round with a vote, "next": the round after it }>
// With the page of VacuumAdventure and the state of its game as two more files (tests/test_cockpit_page.py), its workshop is looked at, too.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const JS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "static/js/"), HTML = fs.readFileSync(process.argv[2], "utf8"), STATES = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const OWN = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((code) => code.includes("const WORLD"));
const PLACES = ["observatory", "lagoon", "cargo", "candy"];
const PICTURES_SET = { tall: { on: false, cam: "top", at: [0, 0, 0.4, 0.2], shows: "all", look: "broad", whole: false }, wide: { on: false, cam: "none", at: [0, 0, 0.4, 0.2], shows: "plain", look: "broad", whole: false } };
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };

const BROWSER = `
  location.search = ""; location.href = "http://127.0.0.1/overlay/shine"; innerWidth = 1280; innerHeight = 720; sessionStorage = localStorage;
  requestAnimationFrame = function (run) { return setTimeout(function () { run(performance.now()); }, 16); };
  document.createRange = function () { return { selectNodeContents() {}, getBoundingClientRect() { return { width: 10 }; } }; };`;
const AROUND = `
  const any = function () { return new Proxy(function () {}, { get: function (_it, key) { return key === Symbol.toPrimitive ? function () { return 0; } : key === "then" ? undefined : any(); }, apply: function () { return any(); } }); };
  SFX = any(); FX = any(); PLAY = any(); ART.medal = function () { return "<svg></svg>"; };
  MENU = []; FROM = ""; LEFT = 0; PAD = { open: function () { return PAD.one = { used: false, pad: null, pressed: {}, changed: function () {}, name: String, menu: function (box, how) { MENU.push(box ? box.id : ""); if (box && !box.contains(document.activeElement)) box.querySelector("button").focus(); FROM = document.activeElement.dataset.deck || document.activeElement.id; }, leave: function () { LEFT += 1; } }; },
    beside: function (box, now, x, y) { const all = Array.from(box.querySelectorAll("button")); return all[all.indexOf(now) + x + 3 * y] || null; } };      // three in a row`;
/** A game that takes three seconds to build a place, notes in which round something happened, and says every two seconds that it is here. */
const GAME = `
  P3.load = P3.extras = P3.physics = P3.shapes = function () { return Promise.resolve({}); };
  HAPPENED = []; BUILT = []; ON = []; WHEEL = [];      // WHEEL: whether the automatic mode drives, as every state says it that the game is told, and whether it is only lent
  const wheel = function (how, next) { WHEEL.push(how + (next.autopilot ? " drives" : " waits") + (next.lent ? ", lent" : "")); };
  const look = { classic: { paint: "#fff", light: "#0ff" } }, make = document.createElement;
  document.createElement = function (tag) { const node = make.call(document, tag); if (tag === "canvas") node.getContext = function () { return any(); }; return node; };
  HOME = SHINE = { FEEL: {}, SKINS: new Proxy(look, { get: function (all) { return all.classic; } }), PAINTS: ["#111"], LIGHTS: ["#222"], start: function* (_three, given) {
    let state;
    const place = function* (next) { yield [0.5, "dust"]; yield new Promise(function (done) { setTimeout(done, 3000); }); state = next; BUILT.push(next.round); wheel("built", next); };
    yield* place(given.state);
    setInterval(function () { given.session.post("report", {}); }, 2000);
    CLEAN = function () { given.session.post("won", { seconds: 5 }).then(function (answer) { if (!answer.success) setTimeout(CLEAN, 2500); }); };      // the last dirt is gone: said again until the server has heard it
    return { garage: function () {}, wear: function () {}, round: place, open: function () {}, won: function () {}, state: function (next) { state = next; ON.push(next.enabled); wheel("told", next); return false; }, event: function (data) { HAPPENED.push([state.round, data.effect]); } };
  } };`;

/** The window of the game itself on Windows, which has words of its own for its page (static/js/drive.js, windows/GameWindow.cs). */
const WINDOW = "SAID = []; PLAY = null; chrome = { webview: { addEventListener: function (_what, run) { TELL = function (words) { run({ data: words }); }; }, postMessage: function (word) { SAID.push(word); } } };";
/** The window, opened while `left` seconds of the celebration remain. The server knows one seat, and forgets it when it is started again. */
function celebrate(left, held = false, from = STATES.won, own = false, [html, script, key] = [HTML, OWN, "shine"]) {
  const it = { seat: "", round: structuredClone(from), said: [], ends: left * 1000, held, asked: [], lines: new Set() };
  it.state = () => ({ ...structuredClone(it.round), held: it.held, left: it.round.phase === "won" ? Math.max(0, it.ends - it.page.time) / 1000 : 0 });
  it.begin = () => { it.round = { ...structuredClone(STATES.next), round: it.round.round + 1, seed: it.round.seed + 1 }; };
  it.page = open(html, [{ code: BROWSER }, JS + "overlay.js", { code: AROUND }, ...(own ? [{ code: WINDOW }, JS + "play.js"] : []), JS + "play3d.js", JS + "pictures.js", JS + "drive.js", { code: GAME }, { code: script }], (url, body) => {
    const what = url.split("/").pop();
    if (url === "/api/play/pictures") return { pictures: structuredClone(PICTURES_SET) };
    if (!url.startsWith("/api/" + key + "/")) return {};
    it.asked.push([what, it.page.time]); it.said.push([what, body]);
    if (what === "places") return { places: PLACES.map((deck) => ({ deck, picture: "/static/img/decks/" + deck + ".webp" })), records: {} };
    if (what === "seat") { it.seat = body.page; return { granted: true, state: it.state() }; }
    if (it.seat !== body.page) return { success: false, error: "This window does not play the game." };
    if (what === "won") { it.round = { ...structuredClone(STATES.won), round: it.round.round, seed: it.round.seed }; it.ends = it.page.time + 30000; setTimeout(() => it.page.news(key + "_updated", { event: "won", state: it.state() })); return {}; }
    if (what === "then") { it.round.next = body.deck === "tour" ? "" : body.deck; if (body.deck === "tour") it.round.after = "vote"; return { state: it.state() }; }
    if (what === "play") { it.begin(); Object.assign(it.round, { deck: body.deck, next: "", voted: false }); return { state: it.state() }; }
    if (what !== "begin") return {};
    if (it.held || it.state().left > 0 || it.round.phase !== "won") return { success: false };
    it.begin();
    return { state: it.state() };
  });
  it.text = (id) => it.page.$("#" + id).textContent;
  it.pass = async (seconds) => { for (let i = 0; i < seconds * 4; i++) { await it.page.pass(250); if (it.text("line")) it.lines.add(it.text("line")); } };
  it.news = async (event) => { it.page.news(key + "_updated", { event, state: it.state() }); await it.pass(0.5); };
  it.event = (data) => it.page.news(key + "_event", { id: 1, ...data });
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
  const those = (n) => it.page.window.document.querySelectorAll(".choice .voters")[n], faces = (n) => those(n).children.map((node) => node.dataset.who || node.textContent).join(), them = (...names) => names.map((name) => ({ username: name, nickname: name, avatar_url: "" }));
  it.event({ effect: "vote", votes: [0, 2, 1], faces: [[], them("tom", "mia"), them("zoe")] }); check("whoever voted is seen beside their place, the last one first", [0, 1, 2].map(faces).join("|") === "|tom,mia|zoe", [0, 1, 2].map(faces));
  const mia = those(1).children[1]; it.event({ effect: "vote", votes: [0, 1204, 0], faces: [[], them("eva", "tom", "mia", "ben", "lea"), []] });
  check("with very many the newest ones are, and how many more there are: the row never grows", faces(1).startsWith("eva,tom,mia,ben,+1") && those(1).children.length === 5 && faces(2) === "", faces(1)); check("and who was there stays there", those(1).children[2] === mia);
  it.event({ effect: "vote", votes: [0, 2, 1] });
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

{ // a tall window: the gifts stand under the panel above, one that helps and one that makes trouble at a time, and the next ones follow
  const it = celebrate(0, false, { ...STATES.next }), $ = it.page.$, own = it.page.window; await it.pass(8);
  const now = () => ["help", "trouble"].map((side) => $("#" + side + "-list").children.filter((row) => row.classList.contains("now"))), names = () => now().map((rows) => rows.map((row) => row.textContent).join()).join("|");
  check("in a wide window the gifts are a list of their own on the right", $("#legend").parentNode.id !== "side" && $("#map").parentNode.id === "field", [$("#legend").parentNode.id, $("#map").parentNode.id]);
  own.innerWidth = 540; own.innerHeight = 960; own.dispatchEvent(new own.Event("resize"));
  check("in a tall one they follow the panel above, and the map follows them: nothing is under the chat", $("#side").children.map((node) => node.id).filter((id) => ["hud", "legend", "map"].includes(id)).join() === "hud,legend,map", $("#side").children.map((node) => node.id));
  const first = names(); check("one of each kind is shown", now().every((rows) => rows.length === 1), first);
  await it.pass(4.5); check("and after a moment the next ones", now().every((rows) => rows.length === 1) && names() !== first, names());
  check("the buttons for auto mode and music are not in the picture", !$("#stage").classList.contains("hands"));
  const move = new own.Event("pointermove"); move.movementX = 5; own.dispatchEvent(move); check("they come when the streamer moves the mouse", $("#stage").classList.contains("hands"));
  await it.pass(4); check("and go again", !$("#stage").classList.contains("hands"));
}

// ── The list of levels in the game's window ──
{
  const it = celebrate(0, false, { ...STATES.next, deck: "lagoon", next: "", after: "vote" }), page = it.page, own = page.window, $ = page.$;
  const press = async (code, key = code) => { own.dispatchEvent(new own.Event("keydown", { code, key })); await it.pass(0.25); }, enter = async () => { page.key("Enter"); await it.pass(0.25); };
  const open = () => !$("#choice").hidden, at = () => page.document.activeElement.dataset.deck || page.document.activeElement.id, marks = () => $("#choice-list").children.map((one) => one.dataset.deck + (/ (now|next)/.exec(one.className) || [""])[0].replace(" ", ":")).join(" "), last = (what) => (it.said.filter(([name]) => name === what).at(-1) || [])[1];
  await press("KeyL"); check("there is no list while the game is still being built", !open());
  await it.pass(8); await press("KeyL");
  check("L opens the list, on the level that is being played, with the tour first", open() && at() === "lagoon" && marks() === "tour:next observatory lagoon:now cargo candy", [open(), at(), marks()]);
  check("the game stands still meanwhile", own.ON.at(-1) === false && own.MENU.at(-1) === "choice", own.ON);
  it.event({ effect: "drone", who: { username: "mia", nickname: "Mia" }, times: 1 }); await it.news("config");
  check("a gift waits until the list is closed", own.HAPPENED.length === 0 && own.ON.at(-1) === false);
  check("the controller begins on that level, not on the button that closes the list", own.FROM === "lagoon", own.FROM);
  const drawn = $("#choice-list").children[2], menus = own.MENU.length; await it.news("beat"); await it.news("beat");
  check("a report changes nothing in it: it does not jump under the hand", $("#choice-list").children[2] === drawn && own.MENU.length === menus);
  $("#choice-close").focus(); it.round.next = "candy"; await it.news("config"); check("something new is shown, and the focus stays where it is", marks() === "tour observatory lagoon:now cargo candy:next" && at() === "choice-close", [marks(), at()]);
  it.round.next = ""; await it.news("config"); $("#choice-list").children[2].focus();
  await press("ArrowRight"); check("the arrows go from level to level", at() === "cargo", at()); check("and the controller's mark is gone", own.LEFT > 0);
  await enter(); check("a level asks: now or next", !$("#choice-ask").hidden && at() === "choice-now" && own.FROM === "choice-now" && $("#choice-now").textContent === "Play here now" && $("#choice-next").textContent === "Play it next", at());
  if (own.dispatchEvent(new own.Event("keydown", { code: "Enter", key: "Enter", repeat: true }))) page.key("Enter"); await it.pass(0.25); check("Enter held down answers nothing", open() && !$("#choice-ask").hidden && !last("play"));
  await press("Escape"); check("Esc goes back one step, to the same level", open() && $("#choice-ask").hidden && at() === "cargo" && own.FROM === "cargo", at());
  await enter(); $("#choice-next").focus(); await enter();
  check("next: the server is told, the list closes, and the line says it", !open() && last("then").deck === "cargo" && [...it.lines].some((said) => said.startsWith("Next: ")) && own.ON.at(-1) !== false, [...it.lines]);
  check("and the gift happens now", own.HAPPENED.length === 1 && own.BUILT.length === 1, own.HAPPENED);
  await it.news("config"); await press("KeyL"); check("the list marks it", marks() === "tour observatory lagoon:now cargo:next candy", marks());
  it.round.after = "same"; await it.news("config"); it.lines.clear(); $("#choice-list").children[0].focus(); await enter(); await it.pass(1); check("the tile of the tour switches the tour on, and says who chooses from now on", !open() && last("then").deck === "tour" && it.lines.has("The tour goes on, and the chat votes"), [...it.lines]);
  await it.news("config"); page.window.PAD.one.pressed.start(); await it.pass(0.25); check("Start on the controller opens it", open()); page.window.PAD.one.pressed.start(); await it.pass(0.25); check("and closes it", !open() && own.MENU.at(-1) === "");
  await press("KeyL"); it.event({ effect: "drone", who: { username: "tom", nickname: "Tom" }, times: 1 }); $("#choice-list").children[4].focus(); await enter(); await enter(); await it.pass(8);
  check("now: that level is built, and what was given meanwhile happens there", last("play").deck === "candy" && own.BUILT.length === 2 && !open() && own.HAPPENED.at(-1)[0] === it.round.round && own.HAPPENED.length === 2 && !it.away(), [own.BUILT, own.HAPPENED, page.errors]);
}
{ // TikNova is started again while the list is open
  const it = celebrate(0, false, { ...STATES.next, deck: "lagoon", next: "", after: "vote" }), own = it.page.window; await it.pass(8);
  own.dispatchEvent(new own.Event("keydown", { code: "KeyL", key: "l" })); await it.pass(1); it.restart(); await it.pass(5);
  check("the window takes its seat again, and the list stays open", it.seat !== "" && !it.page.$("#choice").hidden && own.BUILT.length === 1 && !it.away(), [it.seat, own.BUILT]);
}
{ // the list is open when the celebration ends
  const it = celebrate(12), own = it.page.window; await it.pass(8);
  own.dispatchEvent(new own.Event("keydown", { code: "KeyL", key: "l" })); await it.pass(12);
  check("no round begins while the streamer is choosing", !it.page.$("#choice").hidden && !it.since("begin", 0).length && own.BUILT.length === 1, own.BUILT);
  own.dispatchEvent(new own.Event("keydown", { code: "Escape", key: "Escape" })); await it.pass(8);
  check("and it does as soon as the list is closed", it.since("begin", 0).length === 1 && own.BUILT.length === 2 && !it.away(), [own.BUILT, it.page.errors]);
}

// ── The control panel is open beside the game: the automatic mode has the wheel until it closes (tiknova/cockpit.py) ──
{
  const it = celebrate(0, false, { ...STATES.next, autopilot: false }, true), own = it.page.window, $ = it.page.$, body = own.document.body, last = () => own.WHEEL.at(-1);
  check("the page says that it can listen, and nothing changes before the window answers", own.SAID.join() === "here" && $("#play-panel") === null && !body.classList.contains("sb-low"), own.SAID);
  own.TELL("with 1 1 0 1"); await it.pass(8);
  check("the bar lies over the picture: the line of the game goes down, and there is a button for the panel", body.classList.contains("sb-low") && !$("#play-panel").hidden && $("#play-panel").title === "Control panel (F8)" && $("#play-panel").getAttribute("aria-label") === "Control panel (F8)");
  check("the streamer drives herself", own.WHEEL.join() === "built waits", own.WHEEL);
  $("#play-panel").click(); check("the button says so to the window, which does the rest", own.SAID.join() === "here,panel", own.SAID);
  own.TELL("with 1 1 1 1"); check("the panel opens: the automatic mode drives at once", last() === "told drives, lent", own.WHEEL);
  const told = own.WHEEL.length; own.TELL("with 1 1 1 1"); check("said twice it is told once", own.WHEEL.length === told);
  await it.news("config"); check("news of the server does not take the wheel away again", last() === "told drives, lent", own.WHEEL);
  check("what viewers may see says nothing of it: the switch in the game stands as it is stored", $("#auto").getAttribute("aria-pressed") !== "true" && !/lent/i.test($("#stage").textContent), $("#auto").textContent);
  it.begin(); it.round.autopilot = false; await it.news("round"); await it.pass(8);
  check("the next level is built, and still it is lent", own.BUILT.length === 2 && own.WHEEL.filter((one) => one.startsWith("built")).at(-1) === "built drives, lent" && last().endsWith("lent"), own.WHEEL);
  own.TELL("with 1 1 0 1"); check("the panel closes: the streamer has the wheel, exactly as before", last() === "told waits", own.WHEEL);
  check("nothing of it was ever stored", !it.said.some(([what]) => what === "config"), it.said.map(([what]) => what));
  own.TELL("with 1 0 0 0"); check("F8 is one of her own keys: the button does not promise it, and without a bar the line goes back up", $("#play-panel").title === "Control panel" && !body.classList.contains("sb-low"));
  own.TELL("with 0 0 0 0"); check("switched off: no button", $("#play-panel").hidden && !it.away(), it.page.errors);
}
{ // the own switch of the streamer
  const it = celebrate(0, false, { ...STATES.next, autopilot: true }, true), own = it.page.window; await it.pass(8);
  own.TELL("with 1 1 1 1"); own.TELL("with 1 1 0 1"); check("whoever drives with the automatic mode anyway has it afterwards, too", own.WHEEL.join() === "built drives,told drives, lent,told drives", own.WHEEL);
  own.TELL("with 1 1 1 1"); it.round.autopilot = false; await it.news("config"); own.TELL("with 1 1 0 1"); check("switched off meanwhile it is off when the wheel comes back", own.WHEEL.at(-1) === "told waits", own.WHEEL);
}
{ // the key is pressed while a place is being built
  const it = celebrate(0, false, { ...STATES.next, autopilot: false }, true), own = it.page.window; await it.pass(1);
  own.TELL("with 1 1 1 1"); check("the game is not there yet, so nobody tells it anything", own.WHEEL.length === 0 && it.page.errors.length === 0, [own.WHEEL, it.page.errors]);
  await it.pass(8); check("but it knows when the place opens", own.WHEEL.join() === "built waits,told drives, lent" || own.WHEEL.join() === "built drives, lent,told drives, lent", own.WHEEL);
  it.begin(); it.round.autopilot = false; await it.news("round"); await it.pass(1.5);
  const told = own.WHEEL.length; own.TELL("with 1 1 0 1"); check("given back while the next one is being built: not told before it is there", own.WHEEL.length === told && it.page.errors.length === 0);
  await it.pass(8); check("and then the streamer drives", own.BUILT.length === 2 && own.WHEEL.at(-1) === "told waits", own.WHEEL);
}
{ // the list of levels
  const it = celebrate(0, false, { ...STATES.next, autopilot: false }, true), own = it.page.window, $ = it.page.$; await it.pass(1);
  own.TELL("levels"); check("the list is asked for while a place is being built: it waits", $("#choice").hidden);
  await it.pass(8); check("and opens with the place", !$("#choice").hidden && own.ON.at(-1) === false, own.ON);
  own.TELL("with 1 1 1 1"); check("the panel opens: the list closes, and the game goes on by itself", $("#choice").hidden && own.ON.at(-1) !== false && own.WHEEL.at(-1) === "told drives, lent", [own.ON, own.WHEEL]);
  own.TELL("with 1 1 0 1"); own.TELL("levels"); check("“Change level” in the panel: closed, and the list is open", !$("#choice").hidden && own.WHEEL.at(-1) === "told waits" && !it.away(), it.page.errors);
  const key = () => own.dispatchEvent(new own.Event("keydown", { code: "KeyL", key: "l" })); own.TELL("with 1 1 1 1"); key(); await it.pass(0.25); const byKey = $("#choice").hidden; own.PAD.one.pressed.start(); await it.pass(0.25);
  check("L or Start get to the game while the panel is open: no list, and the automatic mode drives on", byKey && $("#choice").hidden && own.ON.at(-1) !== false && own.WHEEL.at(-1) === "told drives, lent", [byKey, $("#choice").hidden, own.ON.at(-1)]);
  own.TELL("with 1 1 0 1"); key(); await it.pass(0.25); check("and with the wheel L opens it again", !$("#choice").hidden && !it.away(), it.page.errors);
}
{ // another window: a browser, OBS, or the window of an older version
  const it = celebrate(0, false, { ...STATES.next }); await it.pass(8);
  check("nobody answers in any other window: no button, no room for a bar, and the state goes to the game as it came", it.page.$("#play-panel") === null && !it.page.window.document.body.classList.contains("sb-low") && !it.page.window.WHEEL.join().includes("lent"));
}
{ // the pictures for TikTok and Twitch: whatever they are told of the game, once without all of this and once with the bar, the panel and a lent wheel
  const told = [];
  for (const own of [false, true]) {
    const it = celebrate(6, false, STATES.won, own), pictures = it.page.window.PICTURES, tell = pictures.tell, all = [];
    pictures.tell = function (...what) { all.push(JSON.stringify(what)); return tell.apply(this, what); }; await it.pass(4);
    if (own) it.page.window.TELL("with 1 1 1 1");
    await it.pass(12); it.event({ effect: "drone", who: { username: "mia", nickname: "Mia" }, times: 1, gift: "Rose" }); await it.news("config"); if (own) it.page.window.TELL("with 1 1 0 1"); await it.pass(4); told.push(all);
  }
  check("the other pictures are told exactly the same with the bar and the panel as without", told[0].length > 5 && told[0].join() === told[1].join() && !told[1].join().includes("lent"), told.map((all) => all.length));
}
if (process.argv[4]) { // the workshop of VacuumAdventure, which opens by itself at the very start
  const html = fs.readFileSync(process.argv[4], "utf8"), state = JSON.parse(fs.readFileSync(process.argv[5], "utf8")), from = { ...state, enabled: true, phase: "play", elapsed: 0, autopilot: false, held: false };
  const home = [html, [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).filter((code) => /WORLD/.test(code)).join("\n"), "home"], shown = (it) => !it.page.$("#garage").hidden;
  const it = celebrate(0, false, from, true, home); await it.pass(8);
  check("the workshop opens before the first start", shown(it) && it.page.errors.length === 0, it.page.errors);
  it.page.window.TELL("with 1 1 1 1"); check("the panel opens: it closes, and the robot drives by itself", !shown(it) && it.page.window.WHEEL.at(-1) === "told drives, lent", it.page.window.WHEEL);
  const key = () => it.page.window.dispatchEvent(new it.page.window.Event("keydown", { code: "KeyG", key: "g" })); key(); const byKey = !shown(it); it.page.window.PAD.one.pressed.start(); check("neither G nor Start opens it while the panel is open", byKey && !shown(it) && it.page.window.WHEEL.at(-1) === "told drives, lent", [byKey, shown(it)]);
  it.page.window.TELL("with 1 1 0 1"); key(); check("afterwards G does, as ever", shown(it) && it.page.errors.length === 0, it.page.errors);
  const other = celebrate(0, false, from, true, home); await other.pass(1); other.page.window.TELL("with 1 1 1 1"); await other.pass(8);
  check("opened while the place is built, the workshop does not come between", !shown(other) && other.page.window.WHEEL.at(-1) === "told drives, lent" && other.page.errors.length === 0, [other.page.window.WHEEL, other.page.errors]);
}

// ── Another picture of the same game (static/js/pictures.js): the same page, opened by the window that plays ──
{
  const it = celebrate(20, false, STATES.won, true), main = it.page.window; await it.pass(4); main.TELL("with 1 1 1 1");      // with the bar over it and the panel beside it
  const asked = [];
  const second = open(HTML, [{ code: BROWSER + 'location.search = "?view=tall"; innerWidth = 540; innerHeight = 960; devicePixelRatio = 1;' }, JS + "overlay.js", { code: AROUND + "\nHEARD = []; SFX = { hear: function (_sound, audible) { HEARD.push(audible); } }; CHEERS = 0; FX = { cannons: function () { CHEERS += 1; } };" },
    JS + "play3d.js", JS + "pictures.js", JS + "drive.js", { code: "opener = null; const go = PICTURES.join; PICTURES.join = function (show, gone) { JOIN = function (main) { window.opener = main; go(show, gone); }; };" }, { code: GAME }, { code: OWN }], (url) => { asked.push(url); return {}; }, {}), page = second.window, s = second.$, on = async (seconds) => { for (let i = 0; i < seconds * 4; i++) { await it.pass(0.25); await second.pass(250); } };
  page.JOIN(main); await on(4);
  check("it takes no seat, asks the server for nothing the game asks for, and makes no sound", !asked.some((url) => /seat|report|begin|leave|won/.test(url)) && page.HEARD.every((audible) => !audible) && page.BUILT.length === 0, [asked, page.HEARD]);
  check("it shows what the game shows: the round, the card with the winners and the vote", s("#podium").children.length === it.page.$("#podium").children.length && s("#podium").children.length > 0 && !s("#ballot").hidden && second.document.querySelectorAll(".choice").length === STATES.won.vote.length && s("#chip").textContent === it.page.$("#chip").textContent, second.errors);
  check("nothing of the bar and the panel is in it: no button, and its line stays where it is", s("#play-panel") === null && !second.document.body.classList.contains("sb-low") && s("#auto").textContent === it.page.$("#auto").textContent);
  it.event({ effect: "vote", votes: [3, 0, 1] }); await on(0.5); check("votes are counted in it, too", second.document.querySelectorAll(".choice u").map((node) => node.textContent).join() === "3,0,1");
  check("the game has what the webcam at the top leaves of its window", s("#stage").style.top === (540 * 9 / 16) + "px" && s("#stage").style.height === (960 - 540 * 9 / 16) + "px", s("#stage").style.top);
  main.PICTURES.tell("hud", { share: 0.25, elapsed: 61, jam: 0 }); await on(0.25); check("the bar and the time go along", s("#bar-fill").style.width === "25.0%" && s("#time").textContent === "1:01", [s("#bar-fill").style.width, s("#time").textContent]);
  await on(30); check("the next round is begun once, by the game, and both show it", it.since("begin", 0).length === 1 && !s("#stage").classList.contains("won") === !it.page.$("#stage").classList.contains("won") && s("#chip").textContent === it.page.$("#chip").textContent, [s("#chip").textContent, it.page.$("#chip").textContent]);
  check("and what is said on the line is said in both", second.errors.length === 0 && s("#line").textContent !== "" && s("#line").textContent === it.page.$("#line").textContent, [s("#line").textContent, second.errors]);
  const sets = main.PICTURES; it.page.news("play_pictures", { pictures: { ...PICTURES_SET, tall: { ...PICTURES_SET.tall, on: true, shows: "plain", cam: "none" } } }); await on(0.5);
  check("the streamer changes what it shows: at once, and the game's own window stays as it is", s("#stage").classList.contains("plain") && s("#stage").style.top === "0px" && !it.page.$("#stage").classList.contains("plain"), s("#stage").className);
  it.page.news("play_pictures", { pictures: { ...PICTURES_SET, tall: { ...PICTURES_SET.tall, on: true, shows: "none", cam: "none" } } }); await on(0.5);
  check("only the game: also without the winners, the votes and the thanks, which a display that is switched off still shows", ["plain", "bare"].every((one) => s("#stage").classList.contains(one)), s("#stage").className);
  main.closed = true; let shut = 0; page.close = () => { shut += 1; }; await second.pass(1000); check("the game is closed: this window closes, too", shut > 0);
}
console.log(failed ? `${failed} failed` : "all fine");
process.exit(failed ? 1 : 0);
