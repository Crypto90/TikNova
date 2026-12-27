// What the programs for Windows decide by numbers alone. The preview: which window is the phone preview, where a window can be seen, whether a picture
// moves, which part of a game is shown beside the control panel, whether a window is out of the recordings, and when somebody is back from LIVE Studio.
// The windows of the games: where the stream bar lies. It takes the class Judge, one method of Veil and one of Away out of windows/PreviewWindow.cs and
// two methods of the class Bar out of windows/GameWindow.cs, turns exactly those lines into JavaScript and tries them.
// So a fault in them shows on every computer, although only Windows can run the programs.
//
//   node tests/judge_check.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = fs.readFileSync(path.join(ROOT, "windows", "PreviewWindow.cs"), "utf8");

// ── From C# to JavaScript ──────────────────────────────────────────────────────

function block(text, head) {                                                    // what stands between the brackets behind head
  const from = text.indexOf("{", text.indexOf(head));
  if (text.indexOf(head) < 0) throw new Error(`${head} is not there`);
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    if (text[at] === "{") depth += 1;
    if (text[at] === "}" && !--depth) return { head: text.indexOf(head), from: from + 1, to: at };
  }
}

const KIND = "(?:Window|int|long|double|bool|string)(?:\\[\\])?";

function body(code) {                                                           // the inside of a method
  return code
    .replace(/\(int\)\(/g, "Math.trunc(")                                       // before the others go: this one cuts off what is behind the point
    .replace(/new int\[\] \{([^}]*)\}/g, "[$1]").replace(/new int\[([^\]]*)\]/g, "new Array($1).fill(0)")
    .replace(/\((?:double|long|int)\)/g, "").replace(/Math\.(Max|Min|Abs|Floor)/g, (_, name) => "Math." + name.toLowerCase()).replace(/\.Length\b/g, ".length")
    .replace(new RegExp(`(^|[(;{}\\s])${KIND} (?=\\w+ = )`, "gm"), "$1let ");
}

const names = (given) => given.split(",").map((one) => one.trim().split(" ").pop()).join(", ");

function classOf(name, code) {
  const HEAD = new RegExp(`public (?:${KIND}|void) (\\w+)\\(([^)]*)\\)`, "g"), fields = [], methods = [...code.matchAll(HEAD)].map((found) => found[1]);
  let out = "", at = 0;
  for (const found of code.matchAll(new RegExp(`public (?:readonly )?(?:List<long>|${KIND}) (\\w+ = [^;]+);`, "g"))) for (const one of found[1].split(",")) fields.push(one.trim().replace("List<long>", "List"));
  for (const found of code.matchAll(HEAD)) {
    if (found.index < at) continue;
    const inside = block(code.slice(found.index), found[0]);
    let text = body(code.slice(found.index + inside.from, found.index + inside.to));
    for (const own of [...fields.map((one) => one.split(" ")[0]), ...methods]) text = text.replace(new RegExp(`(?<![.\\w])${own}\\b`, "g"), "this." + own);
    out += `${found[1]}(${names(found[2])}) {${text}}\n`;
    at = found.index + inside.to;
  }
  return `class ${name} {\n${fields.map((one) => one + ";").join("\n")}\n${out}}\n`;
}

const plain = source.split("\n").map((line) => line.replace(/\s*\/\/.*$/, "")).join("\n");
const place = block(plain, "static class Judge");
let judge = plain.slice(place.from, place.to), code = "class List extends Array { Contains(one) { return this.includes(one); } Add(one) { this.push(one); } Clear() { this.length = 0; } }\n";
for (const name of ["Window", "Choice", "Verdict"]) {
  const one = block(judge, `public sealed class ${name}`);
  code += classOf(name, judge.slice(one.from, one.to));
  judge = judge.slice(0, one.head) + judge.slice(one.to + 1);
}
code += body(judge).replace(/public const let /g, "const ").replace(new RegExp(`(?:public )?static ${KIND} (\\w+)\\(([^)]*)\\)`, "g"), (_, name, given) => `function ${name}(${names(given)})`);
const Judge = new Function(`"use strict";\n${code}\nreturn { Window, Choice, Verdict, Visible, Points, MainOf, Cut };`)();

const game = fs.readFileSync(path.join(ROOT, "windows", "GameWindow.cs"), "utf8").split("\n").map((line) => line.replace(/\s*\/\/.*$/, "")).join("\n");
const lies = block(game, "sealed class Bar"), inBar = game.slice(lies.from, lies.to);
const method = (head, name, given) => { const one = block(inBar, head); return `function ${name}(${given}) {${body(inBar.slice(one.from, one.to))}}\n`; };
const Bar = new Function(`"use strict";\n${method("public static double Size(int wide, int high)", "Size", "wide, high")}${method("public static int[] Where(int wide, int high, bool chatting)", "Where", "wide, high, chatting")}return { Size, Where };`)();

const veil = block(plain, "static class Veil"), inVeil = plain.slice(veil.from, veil.to), hides = block(inVeil, "public static bool Hide(IntPtr window)");
const Hide = new Function("Native", "Computer", "Marshal", "Fault", `"use strict"; const ${inVeil.match(/const uint ([^;]+);/)[1]}; return function (window) {${body(inVeil.slice(hides.from, hides.to).replace(/#if TRIAL[^#]*#endif/, ""))
  .replace(/\buint (\w+);/g, "let $1;").replace(/Native\.GetWindowDisplayAffinity\(window, out (\w+)\)/g, "(($1 = Native.mark), true)")}};`);

const away = block(plain, "static class Away"), inAway = plain.slice(away.from, away.to), looks = block(inAway, "public static void Look()");
const Look = new Function("now", `"use strict"; let { Program, behind, target, process, elsewhere, registered, allowed, TikNova, Process, own } = now;
  const { Native, From, ProcessOf, Above, Way, Key, Return, Say } = now;
  ${body(inAway.slice(looks.from, looks.to).replace(/\b(?:IntPtr|uint) (?=\w+ = )/g, "let "))}`);

// ── Trying it ──────────────────────────────────────────────────────────────────

let failed = 0;
function check(what, is, wanted = true) {
  const good = JSON.stringify(is) === JSON.stringify(wanted);
  if (!good) failed += 1;
  console.log(good ? "ok  " : "FAIL", what, good ? "" : `: is ${JSON.stringify(is)}, should be ${JSON.stringify(wanted)}`);
}
const win = (Number, Wide, High, more = {}) => Object.assign(new Judge.Window(), { Number, Wide, High, Since: 60 }, more);

// Where a window can be seen. Of a maximised one Windows says that it reaches 8 dots over every side of its screen.
const SCREEN = [0, 0, 1920, 1080];
const corners = (points) => [Math.min(...points.filter((_, at) => at % 2 === 0)), Math.min(...points.filter((_, at) => at % 2)), Math.max(...points.filter((_, at) => at % 2 === 0)), Math.max(...points.filter((_, at) => at % 2))];
const full = Judge.Visible(-8, -8, 1928, 1088, 8, ...SCREEN);
check("a maximised window: where it can be seen", full, SCREEN);
check("a maximised window: all its points are on the screen", corners(Judge.Points(...full, true)), [3, 3, 1916, 1076]);
check("maximised on a screen on the left, enlarged by a half", Judge.Visible(-2572, -12, 12, 1452, 12, -2560, 0, 0, 1440), [-2560, 0, 0, 1440]);
check("a window in the middle: without its invisible edge", Judge.Visible(100, 100, 700, 500, 8, ...SCREEN), [108, 108, 692, 492]);
check("one that is half beside the screen", Judge.Visible(1500, 200, 2300, 800, 8, ...SCREEN), [1508, 208, 1920, 792]);
check("five points", Judge.Points(0, 0, 107, 207, true), [3, 3, 103, 3, 53, 103, 3, 203, 103, 203]);
check("nine points", Judge.Points(0, 0, 107, 207, false).length, 18);
check("the middle ones of nine", Judge.Points(0, 0, 107, 207, false).slice(6, 12), [3, 103, 53, 103, 103, 103]);

// The main window.
const STUDIO = win(1, 1280, 800), PHONE = win(2, 360, 670), CHAT = win(3, 400, 600);
check("main: the one that lies on its side", Judge.MainOf([PHONE, STUDIO, CHAT], 0), 1);
check("main: nothing there", Judge.MainOf([], 0), -1);
check("main: the phone preview is larger than LIVE Studio", Judge.MainOf([win(2, 1000, 1800), STUDIO], 0), 1);
check("main: and LIVE Studio is made upright afterwards", Judge.MainOf([win(2, 1000, 1800), win(1, 700, 800)], 1), 1);
check("main: a chat on its side does not take over", Judge.MainOf([win(1, 700, 800), win(3, 800, 500)], 1), 0);
check("main: a small one from before the program was ready is given up", Judge.MainOf([win(9, 420, 300), STUDIO], 9), 1);
check("main: a launcher in the same folder is given up", Judge.MainOf([win(9, 1200, 800, { Stranger: true }), STUDIO], 9), 1);
check("main: a launcher alone", Judge.MainOf([win(9, 1200, 800, { Stranger: true })], 0), 0);
check("main: an OBS in the notification area", Judge.MainOf([win(9, 1200, 800, { Unseen: true })], 0), 0);
check("main: a window that belongs to another one, a projector or a layer over everything are none", Judge.MainOf([win(4, 900, 700, { Aside: true }), win(5, 1900, 1000, { Through: true })], 0), -1);
check("main: on another desktop it is still the main one", Judge.MainOf([win(1, 1280, 800, { Cloaked: true }), PHONE], 1), 0);

// The phone preview.
const take = (choice, all, next = false, right = false) => { const at = choice.Take(all, Judge.MainOf(all, 1), next, right); return at < 0 ? 0 : all[at].Number; };
let choice = new Judge.Choice();
check("the phone preview, not the chat", take(choice, [STUDIO, CHAT, PHONE]), 2);
check("two may be it", [choice.Among, choice.Left, choice.Sure === choice.Chosen], [2, 0, false]);
choice = new Judge.Choice();
check("only the chat is open: it is shown, but nobody is sure", [take(choice, [STUDIO, CHAT]), choice.Among, choice.Sure === choice.Chosen], [3, 1, false]);
check("it is not the chat: none is left", [take(choice, [STUDIO, CHAT], true), choice.Among, choice.Left], [0, 0, 1]);
check("and it does not come back by itself", take(choice, [STUDIO, CHAT]), 0);
check("why it is not taken", CHAT.Why, "not the phone preview, says the streamer");
check("then the phone preview is opened", take(choice, [STUDIO, CHAT, win(2, 360, 670, { Since: 0 })]), 2);
check("it is the right one", [take(choice, [STUDIO, CHAT, PHONE], false, true), choice.Sure === choice.Chosen], [2, true]);
check("whatever else opens now", take(choice, [STUDIO, CHAT, PHONE, win(7, 900, 1600)]), 2);
check("closed, and it is no longer sure", [take(choice, [STUDIO, CHAT, win(8, 360, 640)]), choice.Sure === choice.Chosen], [8, false]);
choice = new Judge.Choice();
take(choice, [STUDIO, CHAT]);
check("a likelier window has just opened", take(choice, [STUDIO, CHAT, win(2, 360, 670, { Since: 1 })]), 3);
check("and is still there", take(choice, [STUDIO, CHAT, win(2, 360, 670, { Since: 4 })]), 2);
check("a list that drops down, without a title bar, is never likelier", take(choice, [STUDIO, CHAT, PHONE, win(6, 270, 480, { Bare: true })]), 2);
check("not even when it stays", take(choice, [STUDIO, PHONE, win(6, 270, 480, { Bare: true, Since: 500 })]), 2);
check("too small, on another desktop, a layer: none", take(new Judge.Choice(), [STUDIO, win(4, 140, 400), win(5, 300, 500, { Cloaked: true }), win(6, 300, 500, { Through: true })]), 0);
choice = new Judge.Choice();
take(choice, [STUDIO, CHAT, PHONE]);
check("not this one: the next", take(choice, [STUDIO, CHAT, PHONE], true), 3);
check("and it stays the next", take(choice, [STUDIO, CHAT, PHONE]), 3);
check("next without a picture refuses nothing", [take(new Judge.Choice(), [STUDIO], true)], [0]);
choice = new Judge.Choice();
take(choice, [STUDIO, PHONE]);
take(choice, [STUDIO, PHONE], false, true);
check("it was the wrong one after all", take(choice, [STUDIO, PHONE, CHAT], true), 3);
check("the preview made larger than LIVE Studio stays the preview", take(choice = new Judge.Choice(), [STUDIO, win(2, 1000, 1800)]), 2);

// Whether it moves: a look every other second.
function film(verdict, from, looks, studio = true) {                            // m moves, s stands still, b black and still, h hidden
  const heard = [];
  let now = from, last = verdict.Said;
  for (const look of looks) {
    if (look === "h") verdict.Rest(now);
    else verdict.Look(studio, look === "b", look === "m", now);
    if (verdict.Said !== last) heard.push(last = verdict.Said);
    now += 2;
  }
  return heard;
}
const seen = (looks, studio) => film(new Judge.Verdict(), 0, looks, studio);
check("nothing can be said after one look", seen("m"), []);
check("it moves", seen("mm"), ["moving"]);
check("it stands still after twenty seconds", [seen("mm" + "s".repeat(9)), seen("mm" + "s".repeat(10))], [["moving"], ["moving", "still"]]);
check("it is black after five seconds", [seen("mmbb"), seen("mmbbb")], [["moving"], ["moving", "black"]]);
check("on TikTok's page black is nothing in particular", seen("mmbbbb", false), ["moving"]);
check("a picture again", seen("mmbbbbs"), ["moving", "black", "moving"]);
check("it stands still and was hidden for a moment: nothing new", seen("mm" + "s".repeat(12) + "hs" + "s".repeat(12)), ["moving", "still"]);
check("hidden for long", seen("mm" + "s".repeat(12) + "h".repeat(30) + "sss"), ["moving", "still"]);
check("black and hidden for a moment: nothing new", seen("mmbbbbhbbbbb"), ["moving", "black"]);
check("it stood still, was hidden, and moves again", seen("mm" + "s".repeat(12) + "hmm"), ["moving", "still", "moving"]);
check("the time while it is hidden does not count", seen("mm" + "sssss" + "h".repeat(30) + "sssss"), ["moving"]);
const other = new Judge.Verdict();
film(other, 0, "mm" + "s".repeat(12));
other.Forget(100);
check("another picture: nothing is said yet", other.Said, "");
check("and it moves", film(other, 100, "mm"), ["moving"]);

// Which part of a game is shown beside the control panel: as high as the place, and of a wide game its middle.
check("a wide game in the tall place: its middle", Judge.Cut(1920, 1080, 720, 1080), [600, 1320, 0, 720]);
check("in a smaller place the same part of it", Judge.Cut(1920, 1080, 480, 720), [600, 1320, 0, 480]);
check("a very wide game", Judge.Cut(3440, 1440, 720, 1080), [1240, 2200, 0, 720]);
check("a tall game: all of it, in the middle", Judge.Cut(607, 1080, 720, 1080), [0, 607, 56, 663]);
check("exactly the shape of the place", Judge.Cut(1440, 2160, 720, 1080), [0, 1440, 0, 720]);
check("a very small one", Judge.Cut(1, 1, 720, 40), [0, 1, 340, 380]);
check("the part that is shown is never stretched, whatever the shapes", [[1280, 720], [607, 1080], [2560, 1440], [3440, 1440], [3840, 2160], [500, 501]].every(([wide, high]) => [[720, 1080], [400, 900], [1000, 200], [333, 777]].every(([across, down]) => {
  const [from, to, left, right] = Judge.Cut(wide, high, across, down);
  return from >= 0 && to <= wide && left >= 0 && right <= across && Math.abs((right - left) / (to - from) - down / high) < .02 && (left === 0 && right === across || from === 0 && to === wide);
})));

// Where the bar lies: the strip at the top in the middle, 600 by 220 at a size of 1, and the chat at the lower right, 336 by 200.
const inside = ([left, top, wide, high], [width, height]) => left >= 0 && top >= 0 && left + wide <= width && top + high <= height;
const SIZES = [[1920, 1080], [1280, 720], [2560, 1440], [3440, 1440], [3840, 2160], [607, 1080], [1280, 960], [1920, 1200], [2160, 1440]];
const near = (is, wanted) => is.length === wanted.length && is.every((one, at) => Math.abs(one - wanted[at]) <= 2);
check("a game of 1600 x 900: the pages have their own size, as in the pictures the owner has approved", [Bar.Size(1600, 900), near(Bar.Where(1600, 900, false), [500, 0, 600, 220]), near(Bar.Where(1600, 900, true), [1233, 642, 336, 200])], [1, true, true]);
check("a game of 1920 x 1080: a fifth larger, and the chat is as wide as the list of the gifts above it", [Math.abs(Bar.Size(1920, 1080) - 1.2) < 1e-9, near(Bar.Where(1920, 1080, true), [1480, 770, 403, 240])], [true, true]);
check("the strip is in the middle and inside, at every size and scaling", SIZES.every(([wide, high]) => [1, 1.25, 1.5, 1.75, 2].every((scale) => {
  const size = [Math.round(wide * scale), Math.round(high * scale)], strip = Bar.Where(...size, false);
  return inside(strip, size) && Math.abs(2 * strip[0] + strip[2] - size[0]) <= 2;
})));
check("so is the chat, and it never lies over the strip", SIZES.every(([wide, high]) => [1, 1.25, 1.5, 1.75, 2].every((scale) => {
  const size = [Math.round(wide * scale), Math.round(high * scale)], strip = Bar.Where(...size, false), chat = Bar.Where(...size, true);
  return !chat.length || inside(chat, size) && chat[1] >= strip[1] + strip[3];
})));
check("the chat has no room in a tall or a small game", [Bar.Where(607, 1080, true), Bar.Where(960, 400, true), Bar.Where(1280, 720, true).length], [[], [], 4]);
check("the bar grows with the game, and is never wider than it", [Bar.Size(3840, 2160) / Bar.Size(1920, 1080), Bar.Where(500, 900, false)[2] <= 500, Bar.Size(960, 540)], [2, true, .75]);
check("the match does not lie over the panel of the game at the left, which ends at 24.6 of its letters", SIZES.filter(([wide, high]) => wide > high).every(([wide, high]) => (wide - 560 * Bar.Size(wide, high)) / 2 > 24.6 * Math.min(high * .01667, wide * .02963)));

// Whether a window is out of the recordings. A Windows older than the mark takes it for another one, and the window would be a black box in the stream.
const hidden = function (build, holds) {
  const windows = { mark: 0, SetWindowDisplayAffinity(_window, mark) { this.mark = mark && holds !== undefined ? holds : mark; return true; } };
  return [Hide(windows, { Edition: () => ({ Build: build }) }, { GetLastWin32Error: () => 0 }, () => {})(815), windows.mark];
};
check("a window is taken out of the recordings, and it is known", hidden(22631), [true, 0x11]);
check("an older Windows would paint it black, so it has no mark there, whatever Windows says of it", [hidden(18363), hidden(18363, 1), hidden(0)], [[false, 0], [false, 0], [false, 0]]);
check("a mark that did not hold is taken off", hidden(22631, 1), [false, 0]);

// Where he is after F9. Windows did not let LIVE Studio to the front, so the window he came from has stepped behind it and still has the keyboard.
const [TIKNOVA, GAME, LIVE, OWN, FOREIGN] = [1, 2, 3, 4, 5];                     // every window has the number of its program here
const after = function (order, front, { from = GAME, behind = true } = {}) {     // order: the windows from the front to the back
  const seen = [], tell = (what) => () => { seen.push(what); };
  Look({ Program: "studio", behind, target: LIVE, process: LIVE, elsewhere: 0, registered: true, allowed: true, TikNova: TIKNOVA, Process: TIKNOVA, own: OWN, Native: { IsWindow: () => true, GetForegroundWindow: () => front },
    From: () => from, ProcessOf: (window) => window, Above: (one, other) => order.indexOf(one) < order.indexOf(other), Way: { Show: tell("sign"), Hide: tell("no sign") }, Key: () => {}, Return: tell("back"), Say: () => {} });
  return seen.join();
};
check("the game stepped behind LIVE Studio: the sign is there, although the game has the keyboard", [after([LIVE, GAME, TIKNOVA], GAME), after([LIVE, GAME, TIKNOVA], LIVE)], ["sign", "sign"]);
check("he clicks the game, or goes to TikNova: he is back, and the sign goes", [after([GAME, LIVE, TIKNOVA], GAME), after([TIKNOVA, LIVE, GAME], TIKNOVA)], ["back", "back"]);
check("from TikNova it is as it was", [after([LIVE, TIKNOVA], TIKNOVA, { from: TIKNOVA }), after([TIKNOVA, LIVE], TIKNOVA, { from: TIKNOVA }), after([OWN, LIVE, TIKNOVA], OWN, { from: TIKNOVA }), after([TIKNOVA, LIVE], TIKNOVA, { from: TIKNOVA, behind: false })], ["sign", "back", "sign", "back"]);
check("a moment in another program takes nothing away yet", after([FOREIGN, LIVE, GAME], FOREIGN), "");

console.log(failed ? `${failed} failed` : "all right");
process.exit(failed ? 1 : 0);
