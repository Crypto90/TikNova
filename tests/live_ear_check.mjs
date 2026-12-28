// The script that listens in TikTok's page (static/js/live_ear.js): that every message leaves the page whole, in order and once, and that the page
// notices nothing of it. Run by tests/test_livepage.py, or by hand:
//
//     node tests/live_ear_check.mjs                       in a made-up window, where the order in which things happen can be chosen
//     node tests/live_ear_check.mjs browser <python>      in a real Chrome, Chromium or Edge (CHROME=<its place>) with the pages of tests/made_up_live.py
//     node tests/live_ear_check.mjs reader <origin>       that browser as the program of tiknova/livepage.py: it speaks the same lines
//
// The browser is started without a window and asked over two pipes, as any tool that tests pages does. It finds no way out of this computer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import vm from "node:vm";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fs.readFileSync(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "static", "js", "live_ear.js"), "utf8").trim();
const ROOM = "7300000000000000001", STRANGER = "7399999999999999999";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let failed = 0;
const alike = (one, two) => JSON.stringify(one) === JSON.stringify(two);
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more).slice(0, 600))); };
const is = (what, got, want) => check(what, alike(got, want), { got, want });

// ── A made-up window ─────────────────────────────────────────────────────────

function made(more = {}) {
  const said = [], clocks = [], now = { at: 1e12 };
  class Heard extends EventTarget { constructor(url) { super(); this.url = url; if (String(url).includes("wrong")) throw new SyntaxError("wrong"); } }
  class Request extends EventTarget {}
  const window = { location: { pathname: "/@name/live", href: "https://www.tiktok.com/@name/live" }, document: { hidden: false, seen: [], querySelector(what) { return this.seen.some((one) => what.includes(one)) || null; } },
    WebSocket: Heard, XMLHttpRequest: Request, Worker: class {}, Request: globalThis.Request, URL, Uint8Array, String, Promise, Proxy, Reflect, Math,
    btoa, setTimeout, setInterval: (run) => clocks.push(run), Date: { now: () => now.at },
    fetch: async (to) => { if (String(to.url || to).includes("bad")) throw new TypeError("no"); return new Response(new Uint8Array([1, 2, 3])); }, ...more };
  window.window = window; window.top = more.top || window;
  window.said = (text) => said.push(text);
  const context = vm.createContext(window), run = (code) => vm.runInContext(code, context);
  run(`(${SCRIPT})(said);`);
  return { window, said, run, now, tick(ms) { now.at += ms; clocks.forEach((one) => one()); },
    socket(room = ROOM, host = "webcast-ws.tiktok.com") {
      const one = new window.WebSocket(`wss://${host}/webcast/im/ws_proxy/ws_reuse/?X-Bogus=SIGNATURE&room_id=${room}`);
      return Object.assign(one, { opens: () => one.dispatchEvent(new Event("open")), hears: (data) => one.dispatchEvent(Object.assign(new Event("message"), { data })), shuts: (code) => one.dispatchEvent(Object.assign(new Event("close"), { code })) });
    } };
}
const bytes = (...numbers) => new Uint8Array(numbers).buffer;
const isWord = (line) => line !== "new" && !line.startsWith("place");
const late = (ms, ...numbers) => ({ arrayBuffer: () => wait(ms).then(() => bytes(...numbers)) });      // a Blob that takes its time

async function alone() {
  let page = made(), one = page.socket();
  is("that a page begins, and where it is, at once", page.said, ["new", "place /@name/live"]);
  one.opens(); one.hears(late(60, 1)); one.hears(bytes(2)); one.hears(late(5, 3)); one.shuts(1006);
  await wait(120);
  is("in the order it came, however long a Blob takes", page.said.slice(2), ["place /@name/live", `open 1 ${ROOM} webcast-ws.tiktok.com`, "data 1 AQ==", "data 1 Ag==", "data 1 Aw==", "shut 1 1006"]);
  check("nothing of the signature leaves the page", !page.said.join().includes("SIGNATURE"));

  page = made(); one = page.socket(); const two = page.socket(STRANGER);
  one.opens(); two.opens(); two.hears(bytes(9)); one.hears(bytes(1)); two.shuts(1000);
  await wait(5);
  is("every socket has its number", page.said.filter(isWord), [`open 1 ${ROOM} webcast-ws.tiktok.com`, `open 2 ${STRANGER} webcast-ws.tiktok.com`, "data 2 CQ==", "data 1 AQ==", "shut 2 1000"]);

  page = made(); one = page.socket(); one.opens(); one.hears(bytes(1));
  await wait(5); page.window.location.pathname = "/@other/live"; one.hears(bytes(2)); await wait(5);
  is("it says where the page went before what it heard there", page.said.slice(-2), ["place /@other/live", "data 1 Ag=="]);
  page.window.location.pathname = "/live"; page.tick(1000); check("a page that hears nothing says it with the next word", !page.said.includes("place /live"));
  page.tick(30000); is("and then says how it is", page.said.slice(-2), ["place /live", "here 0 29000 0 0 0"]);

  page = made(); one = page.socket(); one.opens();
  const large = new ArrayBuffer(3), taken = new Uint8Array(large); taken.set([5, 6, 7]); one.hears(large); taken.fill(0);
  one.hears("words"); one.hears(null); one.hears(bytes()); one.hears(new ArrayBuffer(1048577)); one.hears({ arrayBuffer: () => Promise.reject(new Error("no")) }); one.hears({ arrayBuffer() { throw new Error("no"); } }); one.hears(bytes(8));
  await wait(10);
  is("a buffer is read before the page has it back; words, nothing and what cannot be read are left out", page.said.filter(isWord), ["big 1048577", `open 1 ${ROOM} webcast-ws.tiktok.com`, "data 1 BQYH", "lost 1", "data 1 CA=="]);

  page = made(); one = page.socket(); const other = page.socket(); other.opens(); other.hears(bytes(1)); one.opens(); other.hears(bytes(2)); one.shuts(1006); other.hears(bytes(3));
  await wait(5);
  is("the socket that was made first may open last", page.said.filter(isWord).map((line) => line.slice(0, 11)), ["open 2 " + ROOM.slice(0, 4), "data 2 AQ==", "open 1 " + ROOM.slice(0, 4), "data 2 Ag==", "shut 1 1006", "data 2 Aw=="]);

  page = made(); new page.window.WebSocket("wss://im.tiktok.com/chat/?room_id=" + ROOM).dispatchEvent(new Event("open"));
  let wrong = ""; try { new page.window.WebSocket("wrong"); } catch (error) { wrong = error.name; }
  await wait(5);
  is("a socket for something else is none of ours, and a wrong address fails as it always did", [page.said.length, wrong], [2, "SyntaxError"]);
  for (const [room, said] of [["", "-"], ["12", "-"], ["7300 1", "-"], ["7".repeat(30), "-"], [ROOM, ROOM]]) { page.said.length = 0; page.socket(room).opens(); await wait(2); check(`the number "${room.slice(0, 20)}" is told as ${said}`, page.said[1]?.split(" ")[2] === said, page.said); }

  page = made(); const { fetch, XMLHttpRequest } = page.window;
  const got = await fetch(`https://webcast.tiktok.com/webcast/im/fetch/?room_id=${ROOM}&X-Bogus=SIGNATURE`).then((answer) => answer.arrayBuffer());
  await page.run(`fetch(new Request("https://webcast.tiktok.com/webcast/im/fetch/")).then((answer) => answer.arrayBuffer())`);
  await fetch("https://webcast.tiktok.com/webcast/room/info/"); let bad = ""; await fetch("/webcast/im/fetch/?bad").catch((error) => { bad = error.constructor.name; });
  const ask = new XMLHttpRequest(); Object.assign(ask, { responseURL: `https://webcast.tiktok.com/webcast/im/fetch/?room_id=${ROOM}`, response: bytes(4) }); ask.dispatchEvent(new Event("load"));
  Object.assign(ask, { response: "text" }); ask.dispatchEvent(new Event("load")); Object.assign(ask, { response: null }); ask.dispatchEvent(new Event("load")); Object.assign(ask, { responseURL: "" }); ask.dispatchEvent(new Event("load"));
  await wait(10);
  is("the first messages come over fetch or XMLHttpRequest, and nothing else that was asked for", page.said.slice(2), [`first ${ROOM} AQID`, "first - AQID", `first ${ROOM} BA==`]);
  is("the page has its answer whole, and its own failure", [got.byteLength, bad], [3, "TypeError"]);
  const slowly = (breaks) => new ReadableStream({ async start(body) { body.enqueue(new Uint8Array([1, 2])); await wait(3600); breaks ? body.error(new Error("the line is gone")) : (body.enqueue(new Uint8Array([3])), body.close()); } });
  page = made({ fetch: async (to) => new Response(slowly(to.includes("breaks"))) }); one = page.socket();
  const slow = page.window.fetch(`https://webcast.tiktok.com/webcast/im/fetch/?room_id=${ROOM}`).then((answer) => answer.arrayBuffer()), gone = page.window.fetch(`https://webcast.tiktok.com/webcast/im/fetch/?breaks&room_id=${ROOM}`).then((answer) => answer.arrayBuffer()).catch((error) => error.message);
  await wait(20); one.opens(); one.hears(bytes(4)); await wait(20); const early = page.said.filter(isWord);
  is("an answer that comes slowly holds nobody up", early, [`open 1 ${ROOM} webcast-ws.tiktok.com`, "data 1 BA=="]);
  const both = [(await slow).byteLength, await gone]; await wait(20);
  is("and is said when it is there, however long that takes; one that breaks off is the page's own matter", [page.said.filter(isWord).slice(2), ...both], [[`first ${ROOM} AQID`], 3, "the line is gone"]);

  page = made(); page.window.document.seen = ["captcha", "dialog"]; page.window.document.hidden = true; new page.window.Worker(); new page.window.Worker();
  for (let n = 0; n < 5; n++) page.tick(1000);
  is("the first word after five seconds, with what lies over the page and how many workers it has", page.said.slice(2), ["here 1 0 1 1 2"]);
  for (let n = 0; n < 29; n++) page.tick(1000);
  check("then one each half minute", page.said.length === 3); page.tick(4000); is("and by how much a second was late", page.said.slice(3), ["here 1 3000 1 1 2"]);

  is("a frame inside of the page says nothing", made({ top: {} }).said, []);
  page = made(); page.run("said = null"); one = page.socket(); one.opens(); one.hears(bytes(1)); await wait(5);
  const broken = made(); broken.run(`(${SCRIPT})(function () { throw new Error("the program is gone"); });`); one = broken.socket(); one.opens(); one.hears(bytes(1)); broken.tick(31000); await wait(5);
  check("a program that is gone is nothing the page notices", broken.said.some((line) => line.startsWith("data 1")));
}

// ── A real browser ───────────────────────────────────────────────────────────

const PLACES = { darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  win32: [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].flatMap((folder) => ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"].map((file) => path.join(folder || "C:\\", file))),
  linux: ["/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"] };

class Browser {
  static place() { return [process.env.CHROME, ...(PLACES[process.platform] || PLACES.linux)].find((file) => file && fs.existsSync(file)); }

  constructor() {
    this.folder = fs.mkdtempSync(path.join(os.tmpdir(), "live-ear-")); this.next = 0; this.waiting = new Map(); this.told = () => {}; this.ended = false;
    this.process = spawn(Browser.place(), ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + this.folder, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--mute-audio", "--disable-extensions", "--disable-sync",
      "--disable-background-networking", "--disable-component-update", "--no-proxy-server", "--disk-cache-size=1000000", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
    let rest = [];
    this.process.stdio[4].on("data", (piece) => {
      for (let end; (end = piece.indexOf(0)) >= 0; piece = piece.subarray(end + 1)) { const text = Buffer.concat([...rest, piece.subarray(0, end)]).toString(); rest = []; this.hear(JSON.parse(text)); }
      if (piece.length) rest.push(piece);
    });
    this.over = new Promise((done) => this.process.on("exit", () => { this.ended = true; for (const [, refuse] of this.waiting.values()) refuse(new Error("the browser has ended")); done(); }));
    for (const pipe of this.process.stdio.slice(3)) pipe.on("error", () => {});
  }

  hear(said) {
    const asked = this.waiting.get(said.id);
    if (!asked) return this.told(said);
    this.waiting.delete(said.id); said.error ? asked[1](new Error(said.error.message)) : asked[0](said.result);
  }

  ask(method, params = {}, sessionId) {
    const id = ++this.next;
    return new Promise((done, refuse) => { this.waiting.set(id, [done, refuse]); this.process.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0"); });
  }

  async close() {
    const kill = setTimeout(() => this.process.kill("SIGKILL"), 4000);
    this.ask("Browser.close").catch(() => {}); await this.over; clearTimeout(kill);
    for (let n = 0; n < 20; n++) try { fs.rmSync(this.folder, { recursive: true, force: true }); return; } catch { await wait(100); }
  }
}

/** A page in a profile of its own, with the script in it. What the script says goes into `said`, together with when it came. */
async function open(browser, script, heard) {
  const { browserContextId } = await browser.ask("Target.createBrowserContext"), { targetId } = await browser.ask("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await browser.ask("Target.attachToTarget", { targetId, flatten: true }), ask = (method, params) => browser.ask(method, params, sessionId);
  const page = { errors: [], windows: 0, boxes: 0, loaded: 0, ask, sessionId, close: () => browser.ask("Target.disposeBrowserContext", { browserContextId }).catch(() => {}) };
  const before = browser.told;
  browser.told = (said) => {
    if (said.method === "Target.targetCreated" && said.params.targetInfo.browserContextId === browserContextId && said.params.targetInfo.type === "page" && said.params.targetInfo.targetId !== targetId) page.windows++;
    if (said.sessionId !== sessionId) return before(said);
    if (said.method === "Runtime.bindingCalled") heard(said.params.payload, said.params.executionContextId);
    else if (said.method === "Runtime.exceptionThrown") page.errors.push(said.params.exceptionDetails.exception?.description || said.params.exceptionDetails.text);
    else if (said.method === "Page.javascriptDialogOpening") { page.boxes++; ask("Page.handleJavaScriptDialog", { accept: false }).catch(() => {}); }
    else if (said.method === "Page.loadEventFired") page.loaded++;
    else if (said.method === "Runtime.executionContextCreated" && said.params.context.auxData?.isDefault) page.context ??= said.params.context.id;
  };
  await browser.ask("Target.setDiscoverTargets", { discover: true });
  await ask("Page.enable"); await ask("Runtime.enable"); await ask("Runtime.addBinding", { name: "tn" });
  await ask("Page.addScriptToEvaluateOnNewDocument", { source: script });
  return page;
}
const EAR = `(${SCRIPT})(function (t) { window.tn(t); });`;

async function browser(python) {
  if (!Browser.place()) { console.log("no browser here"); process.exit(77); }
  const live = spawn(python, [path.join(path.dirname(fileURLToPath(import.meta.url)), "made_up_live.py")], { stdio: ["pipe", "pipe", "inherit"] });
  const lines = readline.createInterface({ input: live.stdout })[Symbol.asyncIterator](), ask = async (line) => { live.stdin.write(line + "\n"); return JSON.parse((await lines.next()).value); };
  const origin = (await lines.next()).value.split(" ")[1], chrome = new Browser();
  try {
    console.log((await chrome.ask("Browser.getVersion")).product);
    /** Look at one page until `ready` says that it is enough. */
    const look = async (name, ready, script = EAR, seconds = 20) => {
      const said = [], at = [], page = await open(chrome, script, (line) => { said.push(line); at.push(Date.now()); });
      await page.ask("Page.navigate", { url: `${origin}/@${name}/live` });
      const until = Date.now() + seconds * 1000, value = async (code) => (await page.ask("Runtime.evaluate", { expression: code, returnByValue: true })).result.value;
      while (Date.now() < until && !await ready(said, page, value)) await wait(30);
      const state = { said, at, page, got: await value("window.got").catch(() => null), sent: await ask("sent " + name) };
      state.data = said.filter((line) => line.startsWith("data ")).map((line) => line.split(" ").slice(1)); state.first = said.filter((line) => line.startsWith("first ")).map((line) => line.split(" ").slice(1));
      return state;
    };
    const many = (count) => (said) => said.filter((line) => line.startsWith("data ")).length >= count, quiet = (ms) => { const end = Date.now() + ms; return () => Date.now() > end; };
    const whole = (what, seen, sent = seen.sent.filter(([number, code]) => number !== "first" && code)) => is(what, seen.data.map((one) => one[1]), sent.map((one) => one[1]));

    let seen = await look("arraybuffer", many(5));
    is("where the page is and which socket opened", seen.said.slice(0, 4), ["new", "place /@arraybuffer/live", "place /@arraybuffer/live", `open 1 ${ROOM} ${origin.slice(7)}`]);
    whole("ArrayBuffer: every frame whole and in order", seen); check("nothing of the signature leaves the page", !seen.said.join().includes("SIGNATURE")); await seen.page.close();
    seen = await look("blob", many(5)); whole("Blob: every frame whole and in order", seen); is("and the page got the same", seen.got, seen.sent.map((one) => Buffer.from(one[1], "base64").length)); await seen.page.close();
    seen = await look("sizes", many(14)); whole("from 1 byte to 1 MB, in order", seen); await seen.page.close();
    seen = await look("large", (said) => many(4)(said) && said.some((line) => line.startsWith("big ")));
    whole("a frame over 1 MB is left out, the others come", seen, seen.sent.filter((one) => one[1].length < 1400000)); check("and it is told", seen.said.filter((line) => /^big 11\d{5}$/.test(line)).length === 1, seen.said.filter((line) => line.startsWith("big"))); await seen.page.close();
    seen = await look("given", many(5)); whole("a page that gives every buffer away", seen); await seen.page.close();

    for (const way of ["fetch", "xhr"]) {
      seen = await look(way, (said) => many(2)(said) && said.some((line) => line.startsWith("first")));
      is(`the first messages over ${way}, before what the socket says`, [seen.first, seen.said.findIndex((line) => line.startsWith("first")) < seen.said.findIndex((line) => line.startsWith("open"))], [[[ROOM, seen.sent.find((one) => one[0] === "first")[1]]], true]);
      check("and the page has them too", seen.got[0] === Buffer.from(seen.first[0][1], "base64").length, seen.got); await seen.page.close();
    }

    seen = await look("two", many(10)); const rooms = Object.fromEntries(seen.said.filter((line) => line.startsWith("open")).map((line) => line.split(" ").slice(1, 3)));
    is("two sockets, each with the number of its LIVE", Object.values(rooms).sort(), [ROOM, STRANGER]);
    for (const [number] of Object.entries(rooms)) check(`socket ${number}: only its own frames, in order`, ["1", "2"].some((sent) => alike(seen.data.filter((one) => one[0] === number).map((one) => one[1]), seen.sent.filter((one) => String(one[0]) === sent).map((one) => one[1])))); await seen.page.close();

    seen = await look("switch", many(6)); whole("another LIVE on the same socket: what comes is told all the same", seen);
    is("and where the page went before it", [seen.said.filter((line) => line.startsWith("open")).length, seen.said.at(-2)], [1, "place /@stranger/live"]); await seen.page.close();
    seen = await look("moves", (said) => said.some((line) => line.startsWith("open 2")) && many(8)(said));
    check("another LIVE on another socket", seen.said.includes("place /@stranger/live") && seen.said.some((line) => line.startsWith("shut 1 ")) && seen.said.some((line) => line.startsWith("open 2 " + STRANGER)), seen.said.map((line) => line.slice(0, 40))); await seen.page.close();

    seen = await look("back", many(10)); const order = seen.said.map((line) => line.split(" ").slice(0, 2).join(" ")).filter(isWord);
    is("a socket that closes and comes again", order.filter((line, n) => line !== order[n - 1]), ["open 1", "data 1", "shut 1", "open 2", "data 2"]); whole("with everything both brought", seen); await seen.page.close();

    seen = await look("gone", (said) => said.lastIndexOf("new") > 0 && said.some((line) => line.startsWith("here"))); const again = seen.said.lastIndexOf("new");
    is("a page that loads itself again says that it is a new one, and nobody says that the socket is gone", [seen.said.slice(again, again + 2), seen.said.filter((line) => line.startsWith("shut")).length, seen.data.length], [["new", "place /@gone/live"], 0, 5]); await seen.page.close();

    seen = await look("junk", many(50)); whole("rubbish is told as it came; text and frames with nothing in them are not", seen); await seen.page.close();
    seen = await look("nosocket", (said) => said.some((line) => line.startsWith("here"))); is("a page that says nothing: only that it lives", [seen.said[1], /^here 0 \d+ 0 0 0$/.test(seen.said[2]), seen.said.length], ["place /@nosocket/live", true, 3]); await seen.page.close();
    seen = await look("captcha", (said) => said.some((line) => line.startsWith("here"))); check("a captcha is seen", /^here 0 \d+ 1 1 0$/.test(seen.said[2]), seen.said); await seen.page.close();
    seen = await look("worker", (said) => said.some((line) => line.startsWith("here"))); check("a socket in a worker is not heard, but the worker is counted", /^here 0 \d+ 0 0 1$/.test(seen.said[2]) && !seen.data.length, seen.said); await seen.page.close();

    seen = await look("stuck", many(3)); const frames = seen.sent.map((one) => one[1]);
    is("what cannot be read is left out, the others come in order", [seen.data.map((one) => one[1]), seen.said.filter((line) => line === "lost 1").length], [[frames[0], frames[2], frames[4]], 2]);
    const waited = seen.at[seen.said.findIndex((line) => line.endsWith(frames[2]))] - seen.at[seen.said.findIndex((line) => line.endsWith(frames[0]))]; check("and nobody waits longer than three seconds for it", waited > 2500 && waited < 4500, waited); await seen.page.close();

    seen = await look("replaced", (said) => many(5)(said) && said.some((line) => line.startsWith("first"))); whole("a page that replaces WebSocket, fetch and more after the script", seen); check("its own class and its own answer included", seen.first.length === 1 && !seen.page.errors.length, seen.page.errors); await seen.page.close();
    seen = await look("own", async (_said, _page, value) => (await value("got.length")) >= 9);
    check("the page's own mistakes stay its own", seen.got.length === 9 && seen.got.every((one) => one.endsWith(" ok")) && !seen.page.errors.length, [seen.got, seen.page.errors]); await seen.page.close();
    const without = await look("own", async (_said, _page, value) => (await value("got.length")) >= 9, "0"); is("exactly as without the script", [...without.got].sort(), [...seen.got].sort()); await without.page.close();

    seen = await look("elsewhere", (said) => many(5)(said) && said.some((line) => line.startsWith("place /@elsewhere"))); check("a frame inside of the page brings no message", !seen.said.some((line) => line.startsWith("open 1") && line.includes("localhost")), seen.said.map((line) => line.slice(0, 60))); await seen.page.close();

    const start = Date.now(); seen = await look("flood", quiet(4000)); const flood = seen.data.length, lag = seen.data.length && Date.now() - start;
    check("a flood: thousands of lines, none broken", flood > 2000 && new Set(seen.data.slice(2).map((one) => one[1])).size === 1, flood); console.log("     " + flood + " frames in " + lag + " ms"); await seen.page.close();

    const said = await ask("asked"); check("neither the script nor a page sent anything over a socket", !said.said, said);
  } finally {
    await chrome.close(); live.stdin.end();
  }
}

/** As windows/LivePage.cs and tiknova/livepage_mac.py: the same lines, the same bounds, another browser. */
async function reader(origin) {
  const say = (line) => process.stdout.write(line + "\n"), chrome = new Browser();
  let page = null, script = "", ending = false;
  const end = async (code = 0) => { if (ending) return; ending = true; await chrome.close(); process.exit(code); };
  chrome.over.then(() => { if (!ending) { say("failed crashed"); end(3); } });
  let turn = Promise.resolve();
  readline.createInterface({ input: process.stdin }).on("line", (line) => { turn = turn.then(async () => {
    const [word, rest] = [line.split(" ")[0], line.slice(line.indexOf(" ") + 1)];
    if (word === "script") {
      script = Buffer.from(rest, "base64").toString();
      page = await open(chrome, script, (text, context) => { if (context === page.context && /^[\x20-\x7e]*$/.test(text)) say("note " + text); });
      await page.ask("Fetch.enable", { patterns: [{ resourceType: "Image" }, { resourceType: "Media" }, { urlPattern: "*/pull-*" }, { resourceType: "Document" }] });
      const told = chrome.told;
      chrome.told = (said) => {
        if (said.sessionId === page.sessionId && said.method === "Fetch.requestPaused") {
          const { requestId, resourceType, request, frameId } = said.params, fine = resourceType === "Document" && !request.url.includes("/pull-") && (request.url.startsWith(origin + "/") || frameId !== page.frame);
          page.ask(fine ? "Fetch.continueRequest" : "Fetch.failRequest", fine ? { requestId } : { requestId, errorReason: "BlockedByClient" }).catch(() => {});
        } else if (said.sessionId === page.sessionId && said.method === "Runtime.executionContextCreated" && said.params.context.auxData?.isDefault && said.params.context.auxData.frameId === page.frame) page.context = said.params.context.id;
        else if (said.sessionId === page.sessionId && said.method === "Page.loadEventFired") say("page on");
        else told(said);
      };
      page.frame = (await page.ask("Page.getFrameTree")).frameTree.frame.id;
      say("ready " + (await chrome.ask("Browser.getVersion")).product);
    } else if (word === "go") {
      const answer = await page.ask("Page.navigate", { url: rest });
      if (answer.errorText) say("page failed " + answer.errorText);
    } else if (word === "ping") say("pong " + rest);
    else if (word === "crash") chrome.process.kill("SIGKILL");
    else if (word === "close") await end();
  }).catch((error) => { if (!ending) { say("failed " + error.message); end(3); } }); }).on("close", () => end());
}

const [how, more] = process.argv.slice(2);
if (how === "reader") await reader(more);
else {
  await (how === "browser" ? browser(more) : alone());
  console.log(failed ? failed + " failed" : "all fine");
  process.exit(failed ? 1 : 0);
}
