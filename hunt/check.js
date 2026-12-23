/* Opens the app's pages in a real browser, uses them, and fails on any error a page reports. tests/test_browser.py starts the
   app and runs this:  node tests/browser_check.js <address of the app> <dashboard|overlays|games|play>
   Nothing outside this computer is asked: YouTube is a stand-in, everything else is refused. */
"use strict";
const V = process.env.VARIANT, { execSync } = require("child_process"); const sh = function (c) { try { return execSync(c, { encoding: "utf-8", timeout: 20000, maxBuffer: 1e8 }); } catch (e) { return String(e.stdout || e.message); } };
const { chromium } = require("playwright");
const [base, part] = process.argv.slice(2);
const wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
const problems = new Set(), begun = Date.now();
const note = function (text) { console.error(((Date.now() - begun) / 1000).toFixed(1) + " s: " + text); };

const YOUTUBE = `if (location.pathname === "/widget" || location.pathname === "/") { window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2 }, Player: function (id, options) {
  let state = -1; const none = function () {};
  this.loadVideoById = this.playVideo = function () { state = 1; }; this.pauseVideo = this.stopVideo = function () { state = 2; };
  this.seekTo = this.setVolume = none; this.getCurrentTime = function () { return 1; }; this.getDuration = function () { return 200; };
  this.getPlayerState = function () { return state; }; setTimeout(function () { options.events.onReady(); }, 50); } };
  const ready = setInterval(function () { if (window.onYouTubeIframeAPIReady) { clearInterval(ready); window.onYouTubeIframeAPIReady(); } }, 20); }`;

async function call(path, body) {
  const answer = await fetch(base + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  if (answer.status >= 500) problems.add("the app answered " + answer.status + " to " + path);
  return answer.json();
}

/** One of every kind of event, and the short words games listen for. */
const EVENTS = [
  { type: "join" }, { type: "chat", message: "hello there" }, { type: "follow" }, { type: "like", count: 60 }, { type: "share" }, { type: "subscribe" }, { type: "emote" },
  { type: "gift", gift: "Rose", diamonds: 1, count: 5 }, { type: "gift", gift: "Lion", diamonds: 29999, count: 1 }, { type: "viewer_count", count: 420 },
  { type: "chat", message: "1" }, { type: "chat", message: "2" }, { type: "chat", message: "a" }, { type: "chat", message: "b5" }, { type: "chat", message: "left" }, { type: "chat", message: "1234" },
  { type: "chat", message: "red" }, { type: "chat", message: "<b>bold</b> & \u0645\u0631\u062d\u0628\u0627 \u2068x\u2069" },
];
async function everyEvent() { for (const event of EVENTS) await call("/api/simulate", event); }

async function open(context, path, width, height) {
  const page = await context.newPage();
  let leaving = false;                                                             // a page that is closed gives up what it was loading
  const say = function (text) { if (!leaving) problems.add(path + ": " + text); };
  page.on("pageerror", function (error) { say(String(error.stack || error).split("\n").slice(0, 3).join(" | ")); });
  page.on("console", function (message) {
    const from = message.location().url || "";
    if (message.type() !== "error" || (message.text().startsWith("Failed to load resource") && !from.startsWith(base))) return;      // what was refused above
    if (message.text().includes("Failed to fetch")) return;                        // a preview was taken away while it loaded; a wrong answer looks different
    say(message.text() + " " + from);
  });
  await page.setViewportSize({ width: Math.min(width || 1280, 1280), height: Math.min(height || 800, 960) });
  const pending = new Map();                                                       // what the page has asked for and not got yet
  page.on("request", function (request) { pending.set(request, Date.now()); });
  ["requestfinished", "requestfailed"].forEach(function (name) { page.on(name, function (request) { pending.delete(request); }); });
  const go = async function () {
    try { await page.goto(base + path); return; } catch (error) { if (error.name !== "TimeoutError") throw error; }
    // It did not load in half a minute. Is it the app or the browser? The app is asked for the same page from here, and says what its threads do.
    const began = Date.now(), answer = await fetch(base + path, { signal: AbortSignal.timeout(20000) }).then(function (got) { return got.text(); }).catch(function () { return ""; });
    note(path + " did not load. The app " + (answer ? "answered in " + (Date.now() - began) + " ms" : "did not answer either") + ". Still open: "
      + ([...pending].map(function (one) { return one[0].resourceType() + " " + one[0].url().slice(0, 100) + " since " + ((Date.now() - one[1]) / 1000).toFixed(1) + " s"; }).join("; ") || "nothing"));
    if (process.env.TIKNOVA_APP_PID && process.platform !== "win32") process.kill(Number(process.env.TIKNOVA_APP_PID), "SIGUSR1");
    note("variant " + V);
    console.error(sh("top -b -n1 -w 200 | head -25"));
    for (const other of context.pages()) { const t0 = Date.now(); const said = await Promise.race([other.evaluate(function () { return document.readyState + " " + performance.getEntriesByType("resource").length; }).catch(function (e) { return "ERR " + e.message.slice(0, 80); }), wait(4000).then(function () { return "NO ANSWER"; })]); note("   page " + other.url() + ": " + said + " after " + (Date.now() - t0) + " ms"); }
    const t1 = Date.now(); note("   a new page: " + await Promise.race([context.newPage().then(function (fresh) { return fresh.goto(base + "/api/app", { timeout: 6000 }); }).then(function (r) { return r.status(); }, function (e) { return e.message.split("\n")[0]; }), wait(9000).then(function () { return "NOT EVEN OPENED"; })]) + " after " + (Date.now() - t1) + " ms");
    console.error(sh("bash hunt/look.sh"));
    process.exit(3);
    const problem = new Error(answer ? "the browser hangs" : path + ": the app does not answer");
    problem.browser = Boolean(answer);
    throw problem;
  };
  await go();
  page.again = async function () { leaving = true; await page.goto("about:blank"); await wait(100); leaving = false; await go(); };
  page.leave = async function () { leaving = true; await page.close(); };
  return page;
}

/** Work through a list a few at a time. */
async function inGroups(list, size, work) { for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(work)); }

/** A game the streamer plays: every gift effect once, in the name of a viewer, then twelve seconds with the mouse on the picture. */
async function played(context, id) {
  const config = (await call("/api/" + id + "/config", { enabled: true, autopilot: true, size: "small", quality: "low" })).config;
  const effects = Object.keys(config).filter(function (key) { return key.startsWith("gift_"); }).map(function (key) { return key.slice(5); });
  if (effects.length < 4) problems.add(id + ": its effects were not found");
  const page = await open(context, "/overlay/" + id, 160, 270);                    // small, because the machine that tests has no graphics card
  await page.evaluate(function () { window.pictures = 0; (function count() { window.pictures += 1; requestAnimationFrame(count); })(); });
  await page.waitForFunction(function () { const cover = document.getElementById("loading"); return !cover || cover.classList.contains("gone"); }, null, { timeout: 150000 });
  note(id + " runs");
  for (const effect of effects) {
    const answer = await call("/api/" + id + "/try", { effect: effect, username: "luna", nickname: "Luna" });
    if (!answer.success) problems.add(id + ": the effect " + effect + " was refused: " + answer.error);
    await wait(300);
  }
  await everyEvent();
  // A name tag is taken down after five seconds, and that once stopped the picture for good. The games never go further than a
  // twentieth of a second from one picture to the next, so on a slow machine it is the pictures that count, not the seconds.
  const from = await page.evaluate(function () { return window.pictures; }), end = Date.now() + 120000;
  let drawn = 0;
  for (let i = 0; drawn < 150 && Date.now() < end; i++) {
    await page.mouse.move(80, 120); await page.mouse.down(); await page.mouse.move(80 + 20 * Math.sin(i), 130); await page.mouse.up();
    await wait(500);
    drawn = await page.evaluate(function () { return window.pictures; }) - from;
  }
  note(drawn + " pictures after the effects");
  if (drawn < 110) problems.add(id + " drew only " + drawn + " pictures in two minutes");
  await page.leave();
}

const PARTS = {
  async dashboard(context) {
    const page = await open(context, "/", 1280, 800);
    await page.waitForSelector("[data-tab]");
    await page.evaluate(function () { localStorage.setItem("tiknova_welcome_seen", "1"); });
    const tabs = await page.$$eval("[data-tab]", function (buttons) { return buttons.map(function (button) { return button.dataset.tab; }); });
    if (tabs.length < 20) problems.add("only " + tabs.length + " tabs were found");
    for (const tab of tabs) {
      await page.evaluate(function (name) { window.TN.show(name); }, tab);
      await wait(300);
      if (!(await page.isVisible("#section-" + tab))) problems.add("the tab " + tab + " does not show");
      await call("/api/simulate", EVENTS[tabs.indexOf(tab) % EVENTS.length]);
    }
    await page.evaluate(function () { window.TN.show("live"); });
    await everyEvent();
    await wait(1500);
    const docks = (await call("/api/docks")).docks;
    if (V !== "nodocks") await Promise.all(docks.map(function (dock) { return open(context, dock.path, 420, 700); }));
    await wait(800);
    await everyEvent();
    await wait(1200);
    await page.again();
    await wait(1200);
  },
  async overlays(context) {
    const all = (await call("/api/overlays")).overlays.filter(function (overlay) { return !/games$/.test(overlay.group) || overlay.group === "Games"; });
    if (all.length < 30) problems.add("only " + all.length + " overlays were found");
    await inGroups(all, 6, async function (overlay) {
      const page = await open(context, overlay.path, overlay.width, overlay.height);
      await wait(600);
      for (const test of overlay.tests) await call(test.post || "/api/simulate", test.post ? test.payload : test.simulate);      // what its test buttons do
      await everyEvent();
      await wait(1500);
      await page.leave();
    });
  },
  async games(context) {
    const games = (await call("/api/overlays")).overlays.filter(function (overlay) { return overlay.group === "Full-page games"; });
    if (games.length < 15) problems.add("only " + games.length + " games were found");
    for (const game of games) {
      const page = await open(context, game.path, game.width, game.height);
      await wait(300);
      await call("/api/" + game.id + "/config", { enabled: true });                // it starts under the eyes of the page
      for (const test of game.tests) await call(test.post || "/api/simulate", test.post ? test.payload : test.simulate);
      await everyEvent();
      await wait(1000);
      await page.again();                                                          // and a page comes to a game that runs
      await everyEvent();
      await wait(1000);
      await page.leave();
    }
  },
  lamp: function (context) { return played(context, "lamp"); },
  shine: function (context) { return played(context, "shine"); },
};

async function run() {
  // No address but this computer's is known to the browser. It is told so itself, because a test tool that stands between the
  // browser and every request got stuck now and then.
  const browser = await chromium.launch({ ...(V === "newheadless" ? { channel: "chromium" } : {}), args: [...(V === "noautoplay" ? [] : ["--autoplay-policy=no-user-gesture-required"]), ...(V === "nogl" ? ["--disable-gpu", "--disable-3d-apis"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]), ...(V === "nosound" ? ["--disable-audio-output"] : []), "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  await context.addInitScript(YOUTUBE);
  try { await PARTS[part](context); } finally { await browser.close(); }
}

(async function () {
  try { await run(); } catch (error) {
    if (!error.browser) throw error;
    note("a new browser tries it again");                                          // the app answered at once, so it is not to blame
    problems.clear();
    await run();
  }
  console.log([...problems].join("\n") || "no errors");
  process.exit(problems.size ? 1 : 0);
})().catch(function (error) { console.log([...problems].join("\n")); console.error(error); process.exit(2); });
