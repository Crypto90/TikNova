// The player in OBS (templates/widget.html) in Node, with a made-up YouTube: which titles come up, and when. Run by tests/test_spotify.py.
import fs from "node:fs";
import { open } from "./mini_dom.mjs";

const html = fs.readFileSync(process.argv[2], "utf8").replace("{{ version|tojson }}", '"1"'), code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
const own = (id, title) => ({ id, own: true, title, requester: "", artist: "Band", thumbnail_url: "/x.png" }), asked = (id, title) => ({ ...own(id, title), own: false, requester: "mia" });

/** One life of the page. `youtube`: "none" (out of reach), "half" (its script came, but the player never gets ready) or "ready". `kept` is what the browser remembers of the life before. */
function start(youtube, show, kept = {}) {
  const say = { success: true, version: "1", language: "en", playback_state: "playing", command: "stop", show };
  const before = `Date.now = () => performance.now(); document.head = document.querySelector("head"); var kept = ${JSON.stringify(kept)};
    var sessionStorage = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = String(value); }, removeItem: (key) => { delete kept[key]; } };
    var made = { PlayerState: { ENDED: 0 }, Player: class { constructor(_id, how) { if (${youtube === "ready"}) setTimeout(() => how.events.onReady(), 300); } getCurrentTime() { return 5; } getDuration() { return 200; }
      getPlayerState() { return 1; } setVolume() {} loadVideoById() {} playVideo() {} pauseVideo() {} stopVideo() {} seekTo() {} } };`;
  const page = open(html, [{ code: before }, { code }, ...(youtube === "none" ? [] : [{ code: "globalThis.YT = made;" + (youtube === "ready" ? " onYouTubeIframeAPIReady();" : "") }])], async () => ({ ...say }));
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
console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
