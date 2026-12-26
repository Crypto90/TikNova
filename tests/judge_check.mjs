// What the Windows program of the preview decides by numbers alone: which window is the phone preview, where a window can be seen, and whether a
// picture moves. It takes the class Judge out of windows/PreviewWindow.cs, turns exactly those lines into JavaScript and tries them. So a fault in
// them shows on every computer, although only Windows can run the program.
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
    .replace(/new int\[\] \{([^}]*)\}/g, "[$1]").replace(/new int\[([^\]]*)\]/g, "new Array($1).fill(0)")
    .replace(/\((?:double|long|int)\)/g, "").replace(/Math\.(Max|Min|Abs)/g, (_, name) => "Math." + name.toLowerCase()).replace(/\.Length\b/g, ".length")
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
const Judge = new Function(`"use strict";\n${code}\nreturn { Window, Choice, Verdict, Visible, Points, MainOf };`)();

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

console.log(failed ? `${failed} failed` : "all right");
process.exit(failed ? 1 : 0);
