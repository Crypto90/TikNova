// "Next Songs" and "Song Request Answers", one case at a time: node tests/songboard_check.js <case>   (see test_songboard.py)
"use strict";
const assert = require("node:assert/strict");
const { open, read } = require("./overlay_page.js");

const song = function (id, more) { return Object.assign({ id: id, title: "Song " + id, artist: "Band " + id, requester: "viewer" + id, cover: "/c" + id + ".jpg", duration: 200 }, more); };
const now = function (id, more) { return Object.assign({ key: "request " + id, own: false, paused: false }, song(id), more); };
const list = function (n, next, more) {
  return Object.assign({ n: n, now: null, next: next, waiting: next.length, look: "modern", shown: true, enabled: true, command: "!sr", who: "everyone", fan_level: 1, cost: 0, currency: "Coins", full: false }, more);
};
/** The list, opened with what the server says at that moment. */
async function songs(query, first) {
  const page = open("nextsongs", query, { "/api/songs/board": { board: first || list(1, []) } });
  page.window.document.getElementById("stage").classList.add("away");                    // as in the page itself
  page.send("connect");
  await page.settle();
  page.node = function (id) { return page.window.document.getElementById(id); };
  page.seen = function (id) { return !page.node(id).classList.contains("tn-hidden") && !page.node("stage").classList.contains("away"); };
  page.titles = function () { return page.node("rows").querySelectorAll(".title").map(function (node) { return node.textContent; }); };
  return page;
}
const answer = function (name, more) { return Object.assign({ added: true, line: 0, requester: name, title: "Song of " + name, artist: "", cover: "", place: 3, wait: 620, message: "" }, more); };
const refusal = function (name, more) { return answer(name, Object.assign({ added: false, title: "", place: 0, wait: null, message: "The queue is full." }, more)); };
async function answers(query) {
  const page = open("songreply", query, { "/api/songs/board": { board: list(1, [], { look: "ocean", look_answers: "gold" }) } }, { window: { AudioContext: undefined } });
  page.send("connect");
  await page.settle();
  page.stage = page.window.document.getElementById("stage");
  page.cards = function () { return page.stage.querySelectorAll(".card:not(.out)").map(function (node) { return node.textContent; }); };
  return page;
}

const cases = {
  // ── Next Songs ─────────────────────────────────────────────────────────────
  async theListShowsWhatTheServerSays() {
    const page = await songs("?rows=3", list(5, [song(1), song(2, { artist: "" }), song(3, { duration: 3700 }), song(4)], { waiting: 9, now: now(7) }));
    assert.deepEqual(page.titles(), ["Song 1", "Song 2", "Song 3"]);
    assert.deepEqual(page.texts(".place"), ["1", "2", "3"]);
    assert.deepEqual(page.node("rows").querySelectorAll(".by").map(function (node) { return node.textContent; }), ["@viewer1 · Band 1", "@viewer2", "@viewer3 · Band 3"]);
    assert.deepEqual(page.texts(".length"), ["3:20", "3:20", "1:01:40"]);
    assert.equal(page.node("more").textContent, "and 6 more");
    assert.equal(page.node("count").textContent, "9 songs");
    assert.match(page.node("now").textContent, /^Now playingSong 7@viewer7$/);
    assert.equal(page.node("ask").textContent, "Type !sr and a song");
    assert.ok(page.seen("now") && page.seen("how") && page.seen("count") && page.seen("more"));
  },
  async aChangeIsShownAtOnceAndAnOldAnswerIsNot() {
    const page = await songs("", list(5, [song(1), song(2)]));
    page.send("songs_board", list(7, [song(2), song(1)]));
    assert.deepEqual(page.titles(), ["Song 2", "Song 1"]);
    page.send("songs_board", list(6, [song(9)]));                                          // it was overtaken on the way
    assert.deepEqual(page.titles(), ["Song 2", "Song 1"]);
    page.send("connect");                                                                 // TikNova started again, with a clock that was put back
    page.send("songs_board", list(3, [song(8)]));
    assert.deepEqual(page.titles(), ["Song 8"]);
    page.send("songs_board", list(8, []));
    assert.deepEqual(page.titles(), []);
    assert.match(page.node("rows").textContent, /^No song is waiting\. The next one could be yours!$/);
    assert.ok(!page.seen("count") && !page.seen("more") && !page.seen("now") && page.seen("how"));
    page.send("songs_board", list(9, [song(4)]));
    assert.deepEqual(page.titles(), ["Song 4"]);
    assert.equal(page.node("count").textContent, "1 song");
  },
  async aRowThatStaysIsNotMadeAgain() {
    const page = await songs("", list(5, [song(1), song(2)])), before = page.node("rows").children[1];
    page.send("songs_board", list(6, [song(2)]));
    assert.equal(page.node("rows").children[0], before);
    assert.equal(before.querySelector(".place").textContent, "1");
    page.send("songs_board", list(7, [song(2, { title: "Another song with the same number" })]));      // numbers begin again after the charts were reset
    assert.deepEqual(page.titles(), ["Another song with the same number"]);
  },
  async whatPlaysIsMarkedOnce() {
    const page = await songs("", list(5, [], { now: now(1) })), words = page.node("now").firstElementChild;
    page.send("songs_board", list(6, [song(2)], { now: now(1) }));
    assert.equal(page.node("now").firstElementChild, words, "the same song is not drawn again when somebody asks for another");
    page.send("songs_board", list(7, [song(2)], { now: now(1, { paused: true }) }));
    assert.match(page.node("now").textContent, /^Paused/);
    page.send("songs_board", list(8, [song(2)], { now: { key: "own x", own: true, paused: false, title: "From Spotify", artist: "Somebody", requester: "", cover: "" } }));
    assert.equal(page.node("now").textContent, "Now playingFrom SpotifySomebody");
    page.send("songs_board", list(9, [song(2)]));
    assert.ok(!page.seen("now"));
  },
  async theStreamerChoosesWhatIsShown() {
    const page = await songs("?now=0&covers=0&how=0&title=Eure%20Songs", list(5, [song(1)], { now: now(7) }));
    assert.ok(!page.seen("now") && !page.seen("how"));
    assert.equal(page.body.querySelectorAll(".songcover").length, 0);
    assert.equal(page.node("title").textContent, "Eure Songs");
    const hidden = await songs("?hide=1", list(5, [], { now: now(7) }));
    assert.ok(!hidden.seen("title"), "nothing waits, nothing is seen");
    hidden.send("songs_board", list(6, [song(1)]));
    assert.ok(hidden.seen("title"));
  },
  async howToAskIsWhatReallyCounts() {
    const page = await songs("", list(5, [song(1)], { command: "!wunsch", who: "fan_club", fan_level: 3, cost: 50, currency: "Nuggets" }));
    assert.equal(page.node("ask").textContent, "Type !wunsch and a song");
    assert.equal(page.node("rules").textContent, "from Fan Club level 3 · 50 Nuggets");
    page.send("songs_board", list(6, [song(1)], { who: "followers" }));
    assert.equal(page.node("rules").textContent, "for followers");
    page.send("songs_board", list(7, [song(1)], { full: true }));
    assert.equal(page.node("ask").textContent, "The queue is full right now.");
    page.send("songs_board", list(8, [song(1)], { who: "moderators" }));
    assert.ok(!page.seen("how"), "viewers cannot ask at all");
    page.send("songs_board", list(9, [], { enabled: false }));
    assert.ok(!page.seen("how"));
    assert.equal(page.node("rows").textContent, "Song requests are closed right now.");
  },
  async textOfViewersIsNeverMarkup() {
    const bad = "<img src=x onerror=alert(1)>", page = await songs("", list(5, [song(1, { title: bad, artist: bad, requester: bad })], { now: now(2, { title: bad }), command: bad }));
    assert.deepEqual(page.titles(), [bad]);
    assert.ok(page.node("ask").textContent.includes(bad));
    const written = [];
    (function walk(node) { if (node.markup) written.push(node.markup); node.children.forEach(walk); })(page.body);
    assert.ok(written.every(function (markup) { return !markup.includes("onerror"); }));
    assert.ok(!/innerHTML/.test(read("templates/overlays/nextsongs.html") + read("templates/overlays/songreply.html") + read("static/js/songcard.js")));
  },
  async switchedOffTheListIsNotSeenExceptInATest() {
    const page = await songs("", list(5, [song(1)], { shown: false }));
    assert.ok(!page.seen("title"));
    page.send("songs_sample", {});
    assert.ok(page.seen("title"), "a test shows it, so that it can be put into its place");
    page.send("songs_board", list(6, [song(1), song(2)], { shown: false }));
    assert.ok(page.seen("title"), "also when a song comes meanwhile");
    page.pass(13000);
    assert.ok(!page.seen("title"));
    page.send("songs_board", list(7, [song(1)]));
    assert.ok(page.seen("title"), "and on again without loading the page");
    assert.ok((await songs("?preview=1", list(5, [song(1)], { shown: false }))).seen("title"), "the dashboard shows what it looks like");
  },
  async theLookFollowsThePlayerUnlessOneWasChosen() {
    const page = await songs("", list(5, []));
    assert.ok(page.body.classList.contains("theme-modern"));
    page.send("songs_board", list(6, [], { look: "gold" }));
    assert.ok(page.body.classList.contains("theme-gold") && !page.body.classList.contains("theme-modern"));
    const own = await songs("?look=ocean", list(5, [], { look: "gold" }));
    assert.ok(own.body.classList.contains("theme-ocean") && !own.body.classList.contains("theme-gold"));
  },
  async aLowSourceShowsFewerSongsAndCountsTheRest() {
    const page = await songs("?rows=5", list(5, []));
    page.window.innerHeight = 332;                                                          // 300 of it for the card
    Object.defineProperty(page.node("stage"), "offsetHeight", { get() { return 150 + 50 * page.node("rows").children.length; } });
    page.send("songs_board", list(6, [1, 2, 3, 4, 5].map(function (id) { return song(id); }), { waiting: 8 }));
    assert.deepEqual(page.titles(), ["Song 1", "Song 2", "Song 3"]);
    assert.equal(page.node("more").textContent, "and 5 more");
    assert.ok(page.seen("how"));
    page.window.innerHeight = 200;
    page.fireWindow("resize");
    assert.deepEqual(page.titles(), ["Song 1"]);
    assert.ok(!page.seen("how"), "the first song counts more than the line below");
  },
  async anUprightPictureKeepsClearOfTheChat() {
    const page = await songs("", list(5, [song(1)])), stage = page.node("stage");
    assert.deepEqual([stage.style.left, stage.style.top, stage.style.width], ["16px", "16px", "460px"]);
    Object.assign(page.window, { innerWidth: 1080, innerHeight: 1920 });
    page.fireWindow("resize");
    const left = parseFloat(stage.style.left), wide = parseFloat(stage.style.width) * page.run("SONGS.scale");
    assert.ok(left >= 1080 * 0.14 - 1 && left + wide <= 1080 * 0.86 + 1, "phones cut off the sides");
    assert.ok(parseFloat(stage.style.top) >= 1920 * 0.125);
    assert.ok(Math.abs(page.run("room") * page.run("SONGS.scale") - 1920 * 0.57) < 1, "and the chat covers the foot");
    const low = await songs("?position=bottom&size=250", list(5, [song(1)]));
    Object.assign(low.window, { innerWidth: 1080, innerHeight: 1920 });
    low.fireWindow("resize");
    assert.equal(low.node("stage").style.bottom, 1920 * 0.3 + "px");
    assert.ok(parseFloat(low.node("stage").style.width) * low.run("SONGS.scale") <= 1080 * 0.72 + 1, "a big card is not wider than what is seen");
  },
  async aTestAndThePreviewShowMadeUpSongs() {
    const page = await songs("", list(5, []));
    page.send("songs_sample", {});
    assert.equal(page.titles().length, 5);
    page.send("songs_board", list(6, [song(1)]));                                           // a real change does not end the test
    assert.equal(page.titles().length, 5);
    page.pass(12500);
    assert.deepEqual(page.titles(), ["Song 1"]);
    const preview = await songs("?preview=1", list(5, []));
    assert.equal(preview.log.role, "preview");
    assert.equal(preview.titles().length, 5);
    preview.send("songs_board", list(6, [song(1)]));
    assert.deepEqual(preview.titles(), ["Song 1"], "real songs are better than made-up ones");
    preview.send("songs_board", list(7, []));
    assert.equal(preview.titles().length, 5);
  },
  async aCoverThatDoesNotLoadBecomesANote() {
    const page = await songs("", list(5, [song(1), song(2, { cover: "" })])), frames = page.node("rows").querySelectorAll(".frame");
    assert.equal(frames[0].firstElementChild.src, "/c1.jpg");
    frames[0].firstElementChild.fire("error");
    assert.ok(frames.every(function (frame) { return frame.firstElementChild.classList.contains("tn-art"); }));
  },
  // ── The designs, on both pages ─────────────────────────────────────────────
  async everyDesignShowsWhatPlaysOnACardOfItsOwn() {
    const names = (await songs("", list(5, []))).run("SONGLOOK.names");
    assert.ok(names.length >= 15);
    for (const look of names) {
      const page = await songs("", list(5, [song(1)], { look: look, now: now(7, { cover: "" }) })), shown = page.node("now"), card = shown.firstElementChild;
      assert.deepEqual([shown.parentNode, card.className.split(" ")[0], card.querySelector(".label").textContent, card.querySelector(".title").textContent, card.querySelector(".by").textContent], [page.node("stage"), "songcard", "Now playing", "Song 7", "@viewer7"], look);
      assert.equal(card.querySelectorAll(".blank").length, 1, look + ": a note stands where a cover is missing");
      assert.deepEqual(page.titles(), ["Song 1"], look);
      assert.ok(page.body.classList.contains("design") && page.node("stage").children[0] === shown && page.node("stage").children[1] === page.node("box"), look);
    }
  },
  async aDesignIsPutOnAndTakenOffWhileTheListIsUp() {
    const page = await songs("", list(5, [song(1)], { now: now(7) })), before = page.node("now").textContent;
    page.send("songs_board", list(6, [song(1)], { now: now(7), look: "planet" }));
    assert.equal(page.node("now").querySelectorAll(".songcard").length, 1);
    page.send("songs_board", list(7, [song(1)], { now: now(7), look: "comic" }));
    assert.ok(page.body.classList.contains("theme-comic") && !page.body.classList.contains("theme-planet"));
    page.send("songs_board", list(8, [song(1)], { now: now(7), look: "ocean" }));
    assert.equal(page.node("now").parentNode, page.node("box"));
    assert.equal(page.node("box").children[0], page.node("now"));
    assert.ok(!page.body.classList.contains("design") && !page.node("now").querySelector(".songcard"));
    assert.equal(page.node("now").textContent, before);
  },
  async theCardOfADesignArrivesOnce() {
    const page = await songs("", list(5, [], { look: "vinyl", now: now(7) })), card = page.node("now").firstElementChild, words = card.querySelector(".words");
    page.send("songs_board", list(6, [song(1)], { look: "vinyl", now: now(7, { paused: true }) }));
    assert.ok(card.classList.contains("paused") && page.node("now").firstElementChild === card && card.querySelector(".words") === words && card.querySelector(".label").textContent === "Paused");
    page.send("songs_board", list(7, [song(1)], { look: "vinyl", now: now(7, { cover: "/better.jpg" }) }));
    assert.ok(card.classList.contains("kept") && !card.classList.contains("paused"), "a better picture is no arrival");
    assert.equal(card.querySelector(".cover").firstElementChild.src, "/better.jpg");
    card.querySelector(".cover").firstElementChild.fire("error");
    assert.equal(card.querySelectorAll(".blank").length, 1);
    page.send("songs_board", list(8, [], { look: "vinyl", now: now(8) }));
    assert.ok(!page.node("now").firstElementChild.classList.contains("kept") && page.node("now").textContent.includes("Song 8"));
  },
  async aLongTitleIsReadToItsEnd() {
    const page = await songs("", list(5, [], { look: "cassette", now: now(7) })), card = page.node("now").firstElementChild, title = card.querySelector(".title"), line = title.firstElementChild;
    Object.assign(card, { offsetWidth: 460 }); Object.assign(title, { clientWidth: 300 }); Object.assign(line, { offsetWidth: 640 });
    page.run("SONGLOOK").fit(card);
    assert.ok(line.classList.contains("go") && line.style["--far"] === "-340px" && !card.classList.contains("slim"));
    title.dir = "rtl"; page.run("SONGLOOK").fit(card);
    assert.equal(line.style["--far"], "340px", "the other way in a script from right to left");
    line.offsetWidth = 200; card.offsetWidth = 280; page.run("SONGLOOK").fit(card);
    assert.ok(!line.classList.contains("go") && card.classList.contains("slim"), "a title that fits stands still, a narrow card leaves something out");
    page.send("songs_board", list(6, [], { look: "cassette", now: now(8, { title: "أغنية طويلة" }) }));
    assert.equal(page.node("now").querySelector(".title").dir, "rtl");
    page.send("songs_board", list(7, [], { look: "cassette", now: now(9, { title: "Café 夜 أ" }) }));
    assert.equal(page.node("now").querySelector(".title").dir, "ltr");
  },
  async everyDesignAnswersBothWays() {
    const bad = "<img src=x onerror=alert(1)>", names = (await answers("")).run("SONGLOOK.names");
    for (const look of names) {
      const page = await answers("?max=4");
      page.send("songs_board", list(2, [], { look_answers: look }));
      page.send("song_reply", answer("mia"));
      page.send("song_reply", refusal(bad, { title: bad, message: bad }));
      const cards = page.stage.querySelectorAll(".songcard");
      assert.deepEqual(page.cards(), ["Place 3 in the queueSong of mia@mia · in about 10 min", "Song not added@" + bad + ": " + bad + bad], look);
      assert.ok(cards[0].classList.contains("yes") && cards[1].classList.contains("no") && cards.every(function (card) { return card.querySelectorAll(".mark").length === 1; }), look);
      const written = [];
      (function walk(node) { if (node.markup) written.push(node.markup); node.children.forEach(walk); })(page.body);
      assert.ok(written.length && written.every(function (markup) { return !markup.includes("onerror"); }), look);
      page.pass(8000);
      assert.equal(page.stage.children.length, 0, look);
    }
  },
  async cardsThatAreUpChangeWithTheDesign() {
    const page = await answers("?max=1");
    page.send("song_reply", answer("mia"));
    assert.equal(page.stage.querySelectorAll(".songbox").length, 1);
    for (let i = 1; i <= 4; i++) page.send("song_reply", answer("viewer" + i));
    page.send("songs_board", list(2, [], { look_answers: "ticket" }));
    assert.ok(page.stage.querySelectorAll(".songbox").length === 0 && page.stage.querySelectorAll(".songcard").length === 1);
    page.pass(7400);
    assert.deepEqual(page.cards(), ["In the queue4 more songs@viewer1, @viewer2, @viewer3 and 1 more"]);
    assert.ok(page.stage.querySelector(".songcard").classList.contains("yes"));
  },
  async nothingMovesInASourceThatIsNotShown() {
    const page = await songs("", list(5, [], { look: "vinyl", now: now(7) }));
    page.fireWindow("obsSourceVisibleChanged", { detail: { visible: false } });
    assert.ok(page.body.classList.contains("still"));
    page.fireWindow("obsSourceVisibleChanged", { detail: { visible: true } });
    assert.ok(!page.body.classList.contains("still"));
  },
  // ── Song Request Answers ───────────────────────────────────────────────────
  async everybodyIsToldThePlace() {
    const page = await answers("?max=4");
    page.send("song_reply", answer("mia"));
    page.send("song_reply", answer("tom", { place: 1, wait: 40 }));
    page.send("song_reply", answer("zoe", { place: 0, wait: null }));
    page.send("song_reply", answer("ben", { place: 2, wait: null }));
    assert.deepEqual(page.cards(), ["Place 3 in the queueSong of mia@mia · in about 10 min", "Up nextSong of tom@tom", "Plays nowSong of zoe@zoe", "Place 2 in the queueSong of ben@ben"]);
    page.pass(7100);
    assert.deepEqual(page.cards(), []);
    page.pass(1000);
    assert.equal(page.stage.children.length, 0);
  },
  async aRefusalSaysWhy() {
    const page = await answers("");
    page.send("song_reply", refusal("max", { title: "Paper Lanterns", message: "That song is already in the queue." }));
    page.send("song_reply", refusal("tom", { message: "Only followers can request songs." }));
    assert.deepEqual(page.cards(), ["Song not added@max: That song is already in the queue.Paper Lanterns", "Song not added@tom: Only followers can request songs."]);
  },
  async eachPartCanBeSwitchedOff() {
    const quiet = await answers("?refused=0&seconds=3");
    quiet.send("song_reply", refusal("max"));
    quiet.send("song_reply", answer("mia"));
    assert.equal(quiet.cards().length, 1);
    quiet.pass(3100);
    assert.equal(quiet.cards().length, 0);
    const strict = await answers("?added=0");
    strict.send("song_reply", answer("mia"));
    strict.send("song_reply", refusal("max"));
    assert.match(strict.cards().join("|"), /^Song not added@max/);
  },
  async aCrowdComesTogetherOnOneCard() {
    const page = await answers("?max=2");
    for (let i = 1; i <= 12; i++) page.send("song_reply", answer("viewer" + i));
    assert.equal(page.cards().length, 2, "never more than the streamer allows");
    page.pass(7000 + 340);
    const cards = page.cards();
    assert.deepEqual(cards, ["In the queue10 more songs@viewer3, @viewer4, @viewer5 and 7 more"]);
    assert.equal(page.stage.querySelectorAll(".pile")[0].children.length, 3);
    page.pass(7400);
    assert.equal(page.stage.children.length, 0, "and then it is quiet");
  },
  async refusalsDoNotPileUp() {
    const page = await answers("?max=1&seconds=10");
    for (let i = 1; i <= 9; i++) page.send("song_reply", refusal("viewer" + i));
    let shown = 0;
    for (let i = 0; i < 12; i++) { shown += page.stage.children.length; page.pass(5200); }
    assert.ok(shown <= 5, "one at once, and a no that is a quarter of a minute old is not said any more: " + shown);
    assert.equal(page.stage.children.length, 0);
  },
  async whoeverIsIgnoredGoesFromTheStream() {
    const page = await answers("?max=2");
    page.send("song_reply", answer("mia", { line: 11 }));
    page.send("song_reply", refusal("tom", { line: 12 }));
    ["zoe", "troll", "ben", "eva"].forEach(function (name, index) { page.send("song_reply", answer(name, { line: 20 + index })); });
    page.send("chat_removed", { ids: [12], usernames: [], all: false });
    assert.deepEqual(page.cards(), ["Place 3 in the queueSong of mia@mia · in about 10 min", "In the queue4 more songs@zoe, @troll, @ben and 1 more"], "its place is free at once");
    page.send("chat_removed", { ids: [], usernames: ["troll"], all: false });
    assert.equal(page.cards()[1], "In the queue3 more songs@zoe, @ben, @eva");
    page.send("chat_removed", { ids: [20, 22], usernames: [], all: false });
    assert.equal(page.cards()[1], "Place 3 in the queueSong of eva@eva · in about 10 min");
    page.send("chat_removed", { ids: [], usernames: [], all: true });
    assert.deepEqual(page.cards(), []);
  },
  async whatWasMissedWhileTheSceneWasAwayIsOver() {
    const page = await answers("");
    page.send("song_reply", answer("mia"));
    page.hide();
    page.send("song_reply", answer("tom"));
    page.show();
    assert.deepEqual(page.cards(), []);
    page.send("song_reply", answer("zoe"));
    assert.equal(page.cards().length, 1);
  },
  async soundOnlyIfItIsWanted() {
    const played = function (page) { const log = []; page.window.log_ = log; page.run("SFX.sample = function (name) { log_.push(name); }"); return log; };
    const silent = await answers(""), none = played(silent);
    silent.send("song_reply", answer("mia"));
    assert.deepEqual(none, []);
    const loud = await answers("?sound=60"), some = played(loud);
    loud.send("song_reply", refusal("tom"));
    assert.deepEqual(some, [], "a no makes no sound");
    loud.send("song_reply", answer("mia"));
    assert.deepEqual(some, ["badge"]);
    const preview = await answers("?sound=60&preview=1"), never = played(preview);
    preview.send("song_reply", answer("mia"));
    assert.deepEqual(never, [], "the dashboard stays silent");
  },
  async thePreviewShowsBothKinds() {
    const page = await answers("?preview=1");
    assert.equal(page.cards().length, 2);
    page.pass(60000);
    assert.equal(page.cards().length, 2, "they stay");
    page.send("song_reply", answer("mia"));
    assert.deepEqual(page.cards(), ["Place 3 in the queueSong of mia@mia · in about 10 min"]);
    page.pass(8000);
    assert.equal(page.cards().length, 2, "and come back after a test");
    page.send("chat_removed", { ids: [], usernames: [], all: true });
    assert.equal(page.cards().length, 2);
    assert.equal((await answers("?preview=1&refused=0")).cards().length, 1);
  },
  async switchedOffTheAnswersGoAtOnce() {
    const page = await answers("");
    ["a", "b", "c", "d"].forEach(function (name) { page.send("song_reply", answer(name)); });
    assert.ok(page.cards().length > 0);
    page.send("song_replies_away", {});
    assert.equal(page.stage.children.length, 0);
    page.pass(9000);
    assert.equal(page.stage.children.length, 0, "nor do those come that were waiting");
    const preview = await answers("?preview=1");
    preview.send("song_replies_away", {});
    assert.equal(preview.cards().length, 2, "the dashboard keeps its samples");
  },
  async theAnswersWearTheLookOfThePlayer() {
    const page = await answers("");
    assert.ok(page.body.classList.contains("theme-gold"), "it is known before the first answer");
    page.send("song_reply", answer("mia"));
    page.send("songs_board", list(7, [], { look: "ocean", look_answers: "twitch" }));
    assert.ok(page.body.classList.contains("theme-twitch") && !page.body.classList.contains("theme-gold"), "also with a card that is up");
    assert.equal(page.cards().length, 1);
    page.send("songs_board", list(6, [], { look_answers: "gold" }));
    assert.ok(page.body.classList.contains("theme-twitch"), "an old one is late");
    page.send("connect"); page.send("songs_board", list(3, [], { look_answers: "gold" }));
    assert.ok(page.body.classList.contains("theme-gold"), "after a restart the numbers begin anew");
  },
};

const name = process.argv[2];
if (!cases[name]) { console.error("no such case: " + name); process.exit(2); }
Promise.resolve().then(cases[name]).then(function () { process.exit(0); }, function (error) { console.error(error); process.exit(1); });
