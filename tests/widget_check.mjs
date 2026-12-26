// The player in OBS (templates/widget.html) in Node, with a made-up YouTube: which titles come up, when, and in which look. Run by tests/test_spotify.py.
import fs from "node:fs";
import path from "node:path";
import { open } from "./mini_dom.mjs";

const html = fs.readFileSync(process.argv[2], "utf8").replace("{{ version|tojson }}", '"1"'), code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
const own = (id, title) => ({ id, own: true, title, requester: "", artist: "Band", thumbnail_url: "/x.png" }), asked = (id, title) => ({ ...own(id, title), own: false, requester: "mia" });

/** One life of the page. `youtube`: "none" (out of reach), "half" (its script came, but the player never gets ready) or "ready". `kept` is what the browser remembers of the life before. */
const LOOKS = path.join(path.dirname(process.argv[2]), "../static/js/songlooks.js");
function start(youtube, show, kept = {}, search = "") {
  const say = { success: true, version: "1", language: "en", playback_state: "playing", command: "stop", show };
  const before = `Date.now = () => performance.now(); document.head = document.querySelector("head"); location.search = ${JSON.stringify(search)}; var kept = ${JSON.stringify(kept)};
    var sessionStorage = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = String(value); }, removeItem: (key) => { delete kept[key]; } };
    var made = { PlayerState: { ENDED: 0 }, Player: class { constructor(_id, how) { if (${youtube === "ready"}) setTimeout(() => how.events.onReady(), 300); } getCurrentTime() { return 5; } getDuration() { return 200; }
      getPlayerState() { return 1; } setVolume() {} loadVideoById() {} playVideo() {} pauseVideo() {} stopVideo() {} seekTo() {} } };`;
  const page = open(html, [{ code: before }, LOOKS, { code }, ...(youtube === "none" ? [] : [{ code: "globalThis.YT = made;" + (youtube === "ready" ? " onYouTubeIframeAPIReady();" : "") }])], async () => ({ ...say }));
  const box = page.$("#np-box");
  let up = false;
  /** Let time pass, and tell what came up meanwhile. */
  const watch = async (seconds) => {
    const came = [];
    for (let i = 0; i < seconds * 2; i++) {
      await page.pass(500);
      const now = String(box.style.opacity) === "1", text = page.$("#np-title").textContent + " / " + page.$("#np-requester").textContent;
      if (now && (!up || text !== page.text)) came.push(text);
      up = now; page.text = text;
    }
    return came.join(", ");
  };
  return { page, say, watch };
}

for (const youtube of ["ready", "none"]) {
  const { say, watch } = start(youtube, own(7, "First")), came = [await watch(5)];
  say.show = own(8, "Second"); came.push(await watch(20));
  say.show = null; came.push(await watch(3));
  say.show = own(8, "Second"); came.push(await watch(3));
  say.show = asked(9, "Wish"); came.push(await watch(3));
  check("every change comes up once, YouTube " + youtube, came.join("|") === "First / Band|Second / Band|||Wish / Requested by @mia", came);
}
{
  const one = start("half", own(7, "First")), first = await one.watch(40);
  check("without a player the page loads itself again", first === "First / Band" && one.page.reloads > 0, [first, one.page.reloads]);
  const two = start("half", own(7, "First"), one.page.window.kept), second = await two.watch(20);
  check("the same song does not come up again after that", second === "" && two.page.$("#np-title").textContent === "First", second);
  two.say.show = own(8, "Second"); check("but the next one does", await two.watch(3) === "Second / Band");
  const late = start("half", own(7, "First")); await late.watch(34);
  late.say.show = own(8, "Second"); await late.watch(8);
  check("it does not load itself again while a title is up", late.page.reloads === 0 && String(late.page.$("#np-box").style.opacity) === "1", late.page.reloads);
  await late.watch(8); check("but afterwards", late.page.reloads > 0);
}
{
  const { page, say, watch } = start("ready", asked(7, "Wish"));
  say.command = "play"; say.song = { id: 1, video_id: "x" }; await watch(3);
  say.playback_state = "paused"; await watch(2); const badge = page.$("#pause-indicator").style.display;
  say.show = own(8, "Own"); const came = await watch(3);
  check("a paused request is marked, the streamer's own song is not", badge === "block" && came === "Own / Band" && page.$("#pause-indicator").style.display === "none", [badge, came]);
  check("the page says that it knows the titles", page.calls.every((call) => !call.url.includes("widget_sync") || call.url.includes("titles=1")), page.calls.slice(0, 2));
}
{
  const { page, say, watch } = start("ready", asked(7, "Wish")), card = () => page.$("#np-card").firstElementChild, body = page.document.body, before = body.className;
  await watch(2); check("a simple look is the box it always was", before.includes("theme-") && body.className === before && !card() && !page.$("#np-box").classList.contains("dressed"), body.className);
  say.look = "jukebox"; await watch(2);
  check("another look on the server is there at once, with its card", body.classList.contains("theme-jukebox") && !body.className.includes("modern") && page.$("#np-box").classList.contains("dressed") && card().textContent === "Now PlayingWishRequested by @mia", [body.className, card() && card().textContent]);
  say.playback_state = "paused"; await watch(2); check("paused is said on the card too", card().classList.contains("paused") && card().textContent.startsWith("Paused"), card().textContent);
  say.playback_state = "playing"; await watch(14); check("the card goes with the title, so nothing moves unseen", !card());
  const old = card; say.show = own(8, "Second"); await watch(2); const drawn = old(), words = drawn.querySelector(".words");
  say.show = { ...own(8, "Second, longer") }; await watch(2); check("a title that is put right does not come in again", card() === drawn && drawn.querySelector(".words") === words && drawn.textContent.includes("Second, longer"), drawn.textContent);
  say.look = "gold"; await watch(2); check("and back to a simple look", !card() && body.classList.contains("theme-gold") && !page.$("#np-box").classList.contains("dressed"), body.className);
  const fixed = start("ready", asked(7, "Wish"), {}, "?theme=ocean"); fixed.say.look = "jukebox"; await fixed.watch(3);
  check("a look in the link of the source stays", !fixed.page.document.body.className.includes("jukebox"), fixed.page.document.body.className);
}
console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
