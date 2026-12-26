// How the overlays behave, one case at a time: node tests/round2_overlays_check.js <case>   (see test_round2_overlays.py)
"use strict";
const assert = require("node:assert/strict");
const { open, read } = require("./overlay_page.js");

const GIFT = { event_type: "gift", gift: "Rose", username: "mia", nickname: "Mia", coins: 5, count: 5, event_number: 1, text: "Mia sent 5x Rose!", template: "{user} sent {count}x {gift}!", duration_ms: 5000, volume: 1 };
const alert = function (more) { return Object.assign({}, GIFT, more); };
const shown = function (page) { return page.body.querySelectorAll(".lane:not(.out)").length; };

/** Clips that play for a second. "missing" cannot be loaded, "hangs" never moves on. */
function clips(clock) {
  const log = [];
  class Audio {
    constructor(url) { Object.assign(this, { url: url, on: {} }); }
    addEventListener(name, run) { this.on[name] = run; }
    say(name) { if (this.on[name]) this.on[name](); }
    play() {
      const me = this;
      log.push(this.url);
      if (Audio.now && Audio.now.url !== this.url) assert.fail("two clips at once: " + Audio.now.url + " and " + this.url);
      if (this.url === "missing") return { catch(run) { me.say("error"); run(); } };
      Audio.now = this;
      if (this.url !== "hangs") this.end = clock.setTimeout(function () { if (Audio.now === me) Audio.now = null; me.say("ended"); }, 1000);
      this.duration = 1;
      this.say("loadedmetadata");
      return { catch() {} };
    }
    pause() { if (this.end) clock.clearTimeout(this.end); if (Audio.now === this) Audio.now = null; }
    removeAttribute() {} load() {}
  }
  Audio.now = null;
  return { Audio: Audio, log: log };
}
function player() {
  const page = open("alerts"), sound = clips(page.window);
  page.window.Audio = sound.Audio;
  return { page: page, log: sound.log, speaker: { sound(clip) { page.send("play_sound", clip); }, speech(clip) { page.send("play_tts", clip); }, control(what) { page.send("audio_control", { do: what }); } } };
}

const CASES = {
  // ── The words of a rule ────────────────────────────────────────────────
  own_text_on_a_small_card() {
    const page = open("alerts");
    page.send("show_alert", alert({ template: "{user}, danke für {count}x {gift} ({coins})!" }));
    assert.deepEqual(page.texts(".l-what"), ["danke für 5x Rose (5)!"]);                        // the name stands above it
    page.send("show_alert", alert({ template: "{user}, danke für {count}x {gift} ({coins})!", event_number: 2, count: 2, coins: 2 }));
    assert.deepEqual(page.texts(".l-what"), ["danke für 7x Rose (7)!"]);                        // it counts on
    page.send("show_alert", alert({ gift: "GG", event_number: 3 }));
    assert.equal(page.texts(".l-what")[1], "sent GG");                                          // the usual text stays as short as it was
  },
  a_name_is_never_a_gap() {
    const page = open("alerts");
    page.send("show_alert", alert({ nickname: "{message}", message: "secret", template: "Danke {user} für {gift}" }));
    assert.deepEqual(page.texts(".l-what"), ["Danke {message} für Rose"]);
  },
  a_joined_show_keeps_the_text() {
    const page = open("alerts"), big = { coins: 3000, count: 1, template: "Wow {user}: {count} x {gift}, {coins}" };
    [1, 2, 3].forEach(function (number) { page.send("show_alert", alert(Object.assign({ event_number: number }, big))); });
    assert.equal(page.run("text.textContent"), "Wow Mia: 1 x Rose, 3000");
    page.pass(6000);
    assert.equal(page.run("text.textContent"), "Wow Mia: 2 x Rose, 6000");
  },
  show_for_counts_for_small_cards() {
    const page = open("alerts");
    page.send("show_alert", alert({ duration_ms: 9000 }));
    page.send("show_alert", alert({ gift: "GG", event_number: 2, duration_ms: 2000 }));
    page.pass(1900); assert.equal(shown(page), 2);
    page.pass(1000); assert.equal(shown(page), 1);
    page.pass(5500); assert.equal(shown(page), 1);
    page.pass(1000); assert.equal(shown(page), 0);
    const link = open("alerts", "?stay=3");                                                      // a link that says it itself keeps its word
    link.send("show_alert", alert({ duration_ms: 9000 }));
    link.pass(3300); assert.equal(shown(link), 0);
    const short = open("alerts", "?stay=1");                                                     // two seconds are the least, as ever
    short.send("show_alert", alert({ duration_ms: 9000 }));
    short.pass(1800); assert.equal(shown(short), 1);
  },
  an_arabic_text_runs_from_the_right() {
    const page = open("alerts");
    page.send("show_alert", alert({ event_type: "follow", template: "{user} شكرا!" }));
    page.send("show_alert", alert({ event_type: "share", nickname: "نور", template: "{user} shared the stream!" }));
    assert.deepEqual(page.body.querySelectorAll(".l-what").map(function (node) { return node.dir; }), ["rtl", "ltr"]);
  },

  // ── Clips ──────────────────────────────────────────────────────────────
  a_clip_ends_with_its_alert() {
    const page = open("alerts");
    page.send("show_alert", alert({ media_url: "/user/media/a.mp4", volume: 0.3, duration_ms: 3000 }));
    const clip = page.run("media.firstChild");
    clip.playing = true;
    assert.equal(clip.volume, 0.3);
    assert.ok(!clip.muted);
    page.pass(3100); assert.equal(clip.playing, false);
    page.pass(600); assert.equal(page.run("media.childNodes.length"), 0);
    const preview = open("alerts", "?preview=1");
    preview.send("show_alert", alert({ media_url: "/user/media/a.mp4" }));
    assert.equal(preview.run("media.firstChild.muted"), true);
  },
  one_of_two_copies_is_heard() {
    const page = open("alerts");
    page.send("speaker", { on: false });
    page.send("show_alert", alert({ media_url: "/user/media/a.mp4" }));
    assert.equal(page.run("media.firstChild.muted"), true);
    page.send("speaker", { on: true });
    assert.equal(page.run("media.firstChild.muted"), false);
  },
  the_page_says_whether_it_is_seen() {
    const page = open("alerts"), last = function () { return page.sent.filter(function (one) { return one[0] === "stage"; }).pop()[1]; };
    page.send("connect"); assert.equal(last(), 3);
    page.hide(); assert.equal(last(), 1);
    page.show(); assert.equal(last(), 3);
    const obs = open("alerts", "", {}, { window: { obsstudio: {} } }), said = function () { return obs.sent.filter(function (one) { return one[0] === "stage"; }).pop()[1]; };
    obs.send("connect"); assert.equal(said(), 6);                                                // in OBS: before any window of a browser
    obs.fireWindow("obsSourceActiveChanged", { detail: { active: false } }); assert.equal(said(), 5);
    obs.fireWindow("obsSourceVisibleChanged", { detail: { visible: false } }); assert.equal(said(), 4);
    obs.fireWindow("obsSourceVisibleChanged", { detail: { visible: true } }); obs.fireWindow("obsSourceActiveChanged", { detail: { active: true } }); assert.equal(said(), 6);
  },
  async a_page_that_may_not_play_says_so() {
    const page = open("alerts"), last = function () { return page.sent.filter(function (one) { return one[0] === "stage"; }).pop()[1]; };
    page.window.Audio = class { addEventListener() {} pause() {} removeAttribute() {} load() {} play() { return Promise.reject(Object.assign(new Error("not clicked yet"), { name: "NotAllowedError" })); } };
    page.send("connect"); assert.equal(last(), 3);
    page.send("play_sound", { url: "one" }); await page.settle(); assert.equal(last(), 0);
    page.window.document.fire("pointerdown"); assert.equal(last(), 3);                           // somebody clicked: now it may
  },
  screens_have_a_role_of_their_own() {
    assert.equal(open("alerts").log.role, "alerts");
    assert.equal(open("alerts", "?screen=1").log.role, "alerts");
    assert.equal(open("alerts", "?screen=3").log.role, "alerts-3");
    assert.equal(open("alerts", "?preview=1&screen=3").log.role, "preview");
    assert.equal(open("chat", "?screen=3").log.role, "chat");
  },

  // ── Sounds and speech ──────────────────────────────────────────────────
  a_missing_file_never_makes_two_clips_play() {
    const { page, log, speaker } = player();
    ["one", "missing", "two", "three", "four"].forEach(function (url) { speaker.speech({ url: url }); });
    page.pass(8000);
    assert.deepEqual(log, ["one", "missing", "two", "three", "four"]);
  },
  a_gift_is_heard_before_the_speech_that_waits() {
    const { page, log, speaker } = player();
    for (let i = 0; i < 60; i++) speaker.speech({ url: "speech" + i });
    speaker.sound({ url: "gift" });
    page.pass(1100);
    assert.equal(log[1], "gift");                                                                // not dropped, and next
    page.pass(100000);
    assert.equal(log.length, 41);                                                                // the one that played, and the gift among forty that waited
    assert.equal(log[log.length - 1], "speech59");                                               // the oldest speech made room, not the new one
  },
  a_clip_that_hangs_holds_up_nobody() {
    const { page, log, speaker } = player();
    speaker.speech({ url: "hangs" }); speaker.speech({ url: "two" });
    page.pass(9000); assert.deepEqual(log, ["hangs"]);
    page.pass(3000); assert.deepEqual(log, ["hangs", "two"]);
  },
  a_combo_starts_its_sound_for_every_gift() {
    const { page, log, speaker } = player();
    speaker.sound({ url: "gift", times: 3 }); speaker.sound({ url: "next" });
    page.pass(600); assert.deepEqual(log, ["gift", "gift", "gift"]);
    page.pass(600); assert.deepEqual(log, ["gift", "gift", "gift"]);                              // the last of them is still heard
    page.pass(400); assert.deepEqual(log, ["gift", "gift", "gift", "next"]);
    page.pass(2000);
    speaker.sound({ url: "gift", times: 1000 }); speaker.sound({ url: "after" });
    page.pass(17000); assert.equal(log[log.length - 1], "after");                                 // and after a quarter of a minute it is enough
  },
  skip_and_stop() {
    const { page, log, speaker } = player();
    speaker.speech({ url: "one" }); speaker.speech({ url: "two" }); speaker.speech({ url: "three" });
    speaker.control("skip"); assert.deepEqual(log, ["one", "two"]);
    speaker.sound({ url: "gift" });
    speaker.control("clear"); assert.deepEqual(log, ["one", "two", "gift"]);                      // the sound of a gift still plays
    page.pass(5000); assert.deepEqual(log, ["one", "two", "gift"]);
    speaker.control("clear"); speaker.control("skip");                                           // nothing plays: nothing happens
  },
  speech_goes_with_its_message() {
    const { page, log } = player(), say = function (id, who) { page.send("play_tts", { url: "speech" + id, id: id, username: who }); };
    say(1, "troll"); say(2, "mia"); say(3, "troll"); say(4, "max"); say(0, "");
    page.send("play_sound", { url: "gift" });
    page.send("chat_removed", { ids: [1], usernames: [], all: false });                          // it is being read at this moment
    assert.deepEqual(log, ["speech1", "gift"]);
    page.send("chat_removed", { ids: [], usernames: ["troll"], all: false });
    page.send("chat_removed", { ids: [], usernames: [], all: true });                            // an empty chat overlay has nothing to do with speech
    page.pass(6000);
    assert.deepEqual(log, ["speech1", "gift", "speech2", "speech4", "speech0"]);
  },
  the_overlay_obeys_and_the_other_screens_are_silent() {
    const page = open("alerts"), sound = clips(page.window);
    page.window.Audio = sound.Audio;
    page.send("play_tts", { url: "one" }); page.send("play_tts", { url: "two" });
    page.send("audio_control", { do: "clear" });
    page.pass(3000);
    assert.deepEqual(sound.log, ["one"]);
    const second = open("alerts", "?screen=2"), silent = clips(second.window);
    second.window.Audio = silent.Audio;
    second.send("play_sound", { url: "one" });
    assert.deepEqual(silent.log, []);
  },

  // ── A scene that was away ──────────────────────────────────────────────
  effects_start_nothing_while_hidden() {
    const page = open("snow");
    page.pass(1000);
    page.hide();
    page.run("for (let i = 0; i < 5; i++) FX.confetti({ count: 200 }); FX.rise('heart')");
    const before = page.drawn;
    page.show(); page.pass(20);
    assert.ok(page.drawn - before < 100, "everything it missed broke loose: " + (page.drawn - before));
    page.pass(3000);
    assert.ok(page.drawn - before > 300);                                                        // and the snow falls again at once
  },
  alerts_nobody_saw_are_over() {
    const page = open("alerts");
    page.hide();
    for (let i = 0; i < 6; i++) page.send("show_alert", alert({ gift: "Lion" + i, coins: 5000, event_number: i + 1 }));
    page.send("show_alert", alert({ event_number: 9 }));
    page.show();
    assert.equal(shown(page), 0);
    assert.equal(page.run("alerts.length"), 0);
    page.send("show_alert", alert({ event_number: 10 }));
    assert.equal(shown(page), 1);
  },
  /** OBS lets a source that is not shown run on, often without calling the page hidden. It tells it with an event. */
  obs_says_it_too() {
    const see = function (page, visible) { page.fireWindow("obsSourceVisibleChanged", { detail: { visible: visible } }); };
    const page = open("snow");
    page.pass(1000);
    see(page, false);
    page.run("for (let i = 0; i < 5; i++) FX.confetti({ count: 200 })");
    const before = page.drawn;
    see(page, true); page.pass(20);
    assert.ok(page.drawn - before < 100, "everything it missed broke loose: " + (page.drawn - before));
    const alerts = open("alerts");
    see(alerts, false);
    for (let i = 0; i < 6; i++) alerts.send("show_alert", alert({ gift: "Lion" + i, coins: 5000, event_number: i + 1 }));
    see(alerts, true);
    assert.equal(alerts.run("alerts.length"), 0);
    const late = open("alerts");                                                                 // opened while its scene was away: OBS said nothing yet
    for (let i = 0; i < 6; i++) late.send("show_alert", alert({ gift: "Lion" + i, coins: 5000, event_number: i + 1 }));
    see(late, true);
    assert.equal(late.run("alerts.length"), 0);
    const rain = open("giftrain");
    see(rain, false); rain.send("gift_drop", { count: 30, diamonds_total: 30 }); rain.pass(5000); see(rain, true);
    assert.equal(rain.run("drops.length"), 0);
    const buddies = open("buddies");
    buddies.send("chat_message", { id: 1, username: "mia", nickname: "mia", message: "hi" });
    see(buddies, false); buddies.pass(6 * 60000); assert.equal(buddies.run("buddies.size"), 0);
  },
  buddies_leave_unseen() {
    const page = open("buddies");
    ["mia", "max"].forEach(function (name) { page.send("chat_message", { id: 1, username: name, nickname: name, message: "hi" }); });
    page.hide();
    page.pass(6 * 60000);
    page.show();
    assert.equal(page.run("buddies.size"), 0);
  },
  kicks_nobody_saw_are_not_played() {
    const page = open("penalty"), state = { title: "", goals: 0, saves: 0, keeper: null, running: true, ranking: [] };
    page.hide();
    for (let i = 1; i < 9; i++) page.send("game_updated", { game: "penalty", event: "shot", state: Object.assign({}, state, { goals: i }), shot: { nickname: "Mia", corner: "left", dive: "right", goal: true } });
    page.show();
    assert.equal(page.run("queue.length"), 0);
    assert.equal(page.run('document.getElementById("goals").textContent'), "8");
  },

  // ── A new version ──────────────────────────────────────────────────────
  async a_new_version_is_taken_once() {
    const page = open("chat", "?max=3", { "/overlay/chat?max=3": '<html data-version="2.0.0">' });
    page.send("app_version", { version: "1.0.0" });
    await page.settle(20000); assert.equal(page.log.reloads, 0);                                 // the same one
    page.send("app_version", { version: "2.0.0" });
    page.send("app_version", { version: "2.0.0" });
    await page.settle(20000); assert.equal(page.log.reloads, 1);
    page.send("app_version", { version: "2.0.0" });                                             // still the old page, from a cache: it stays
    await page.settle(20000); assert.equal(page.log.reloads, 1);
  },
  async a_page_never_goes_round_in_circles() {
    const old = open("chat", "", { "/overlay/chat": '<html data-version="1.0.0">' });            // what stands in between still hands out the old page
    for (let i = 0; i < 5; i++) { old.send("app_version", { version: "2.0.0" }); await old.settle(20000); }
    assert.equal(old.log.reloads, 0);
    const closing = open("chat", "", { "/overlay/chat": new Error("the app is closing") });      // a page loaded now would stay empty
    closing.send("app_version", { version: "2.0.0" });
    await closing.settle(20000);
    assert.equal(closing.log.reloads, 0);
  },
  async a_round_of_a_3d_game_is_not_cut_off() {
    const state = { enabled: true, phase: "play" };
    const page = open("snow", "", { "/overlay/snow": 'data-version="2.0.0"', "/api/snow": { state: state } }, { page: { plays: "1" } });
    page.send("app_version", { version: "2.0.0" });
    await page.settle(30000); assert.equal(page.log.reloads, 0);
    state.phase = "won";
    await page.settle(30000); assert.equal(page.log.reloads, 1);
  },

  // ── Chat ───────────────────────────────────────────────────────────────
  a_line_leaves_the_stream() {
    const page = open("chat"), say = function (id, who, text) { page.send("chat_message", { id: id, username: who, nickname: who, message: text }); };
    say(1, "mia", "hello"); say(2, "troll", "rude"); say(3, "troll", "again"); say(4, "max", "hi");
    page.send("chat_removed", { ids: [2], usernames: [], all: false });
    assert.deepEqual(page.texts(".text"), ["hello", "again", "hi"]);
    page.send("chat_removed", { ids: [], usernames: ["troll"], all: false });
    assert.deepEqual(page.texts(".text"), ["hello", "hi"]);
    page.send("chat_removed", { ids: [], usernames: [], all: true });
    assert.deepEqual(page.texts(".text"), []);
  },
  the_alerts_about_it_go_too() {
    const page = open("alerts"), big = function (who, id) { return alert({ event_type: "chat", style: "gg", username: who, nickname: who, message_id: id, template: "{user}: {message}", message: "text " + id, duration_ms: 5000 }); };
    page.send("show_alert", big("mia", 1)); page.send("show_alert", big("troll", 2)); page.send("show_alert", big("max", 3)); page.send("show_alert", big("max", 4));
    page.send("show_alert", alert({ username: "troll" })); page.send("show_alert", alert({ username: "mia" }));
    page.send("chat_removed", { ids: [4], usernames: ["troll"], all: false });
    assert.equal(shown(page), 1);
    assert.equal(page.run("text.textContent"), "mia: text 1");                                   // hers stays
    page.pass(5600); assert.equal(page.run("text.textContent"), "max: text 3");
    page.send("chat_removed", { ids: [3], usernames: [], all: false });                          // the one on the screen ends at once
    page.pass(600); assert.equal(page.run("box.className"), "tn-hidden");
    page.pass(8000); assert.equal(page.run("text.textContent"), "max: text 3");                  // and nothing comes after it
    page.send("show_alert", big("mia", 5)); assert.equal(page.run("text.textContent"), "mia: text 5");
  },
  a_buddy_stops_saying_it() {
    const page = open("buddies"), say = function (id, who) { page.send("chat_message", { id: id, username: who, nickname: who, message: "rude" }); };
    say(1, "troll"); say(2, "mia");
    const talking = function () { return page.run('Array.from(buddies.values()).filter(function (b) { return b.root.classList.contains("talking"); }).map(function (b) { return b.key; }).join()'); };
    assert.equal(talking(), "troll,mia");
    page.send("chat_removed", { ids: [1], usernames: [], all: false }); assert.equal(talking(), "mia");
    page.send("chat_removed", { ids: [], usernames: ["troll"], all: false }); assert.equal(page.run("buddies.size"), 1);
  },
  messages_run_in_their_own_direction() {
    const page = open("chat"), buddies = open("buddies"), last = open("lastx");
    page.send("chat_message", { id: 1, username: "nour", nickname: "نور", message: "مرحبا TikNova!" });
    assert.equal(page.body.querySelector(".text").dir, "auto");
    buddies.send("chat_message", { id: 1, username: "nour", nickname: "نور", message: "مرحبا TikNova!" });
    assert.equal(buddies.body.querySelector(".bubble").dir, "auto");
    assert.ok(last.body.querySelectorAll(".detail").every(function (node) { return node.dir === "auto"; }));
  },

  // ── The Overlays tab ───────────────────────────────────────────────────
  a_pasted_link_sets_what_the_overlay_shows() {
    const fromLink = new Function(/  function fromLink\([\s\S]*?\n  \}/.exec(read("static/js/dashboard/overlays.js"))[0] + " return fromLink;")();
    const number = { key: "max", type: "number", default: 8, min: 1, max: 30 }, look = { key: "theme", type: "select", default: "bubble", choices: [["bubble"], ["compact"]] };
    const box = { key: "bot", type: "checkbox", default: true }, words = { key: "title", type: "text", default: "Hi" };
    [["12", 12], ["999", 30], ["5x", 5], ["none", 8], ["", 8], [null, 8]].forEach(function (pair) {
      assert.equal(fromLink(number, pair[0]), pair[1]);
      if (pair[0] !== null) assert.equal(open("chat", "?max=" + pair[0]).run('TN.num("max", 8, 1, 30)'), pair[1]);      // the overlay reads it the same way
    });
    assert.deepEqual([fromLink(look, "compact"), fromLink(look, "gone"), fromLink(look, null)], ["compact", "bubble", "bubble"]);
    assert.deepEqual([fromLink(box, "0"), fromLink(box, "1"), fromLink(box, null)], [false, true, true]);
    assert.deepEqual([fromLink(words, "Danke & Hallo"), fromLink(words, "")], ["Danke & Hallo", "Hi"]);
  },

  // ── Pictures and letters ───────────────────────────────────────────────
  a_picture_that_does_not_load_becomes_our_own() {
    const page = open("giftfeed"), own = page.run('ART.image("giftbox").src');
    page.send("gift_drop", { nickname: "Mia", gift: "Rose", count: 1, diamonds_total: 1, image_url: "https://example.org/gone.png" });
    const picture = page.body.querySelector("img.gift");
    picture.fire("error"); assert.equal(picture.src, own);
    picture.fire("error"); assert.equal(picture.src, own);                                       // and it is not asked for without end
    const alerts = open("alerts", "?mode=full");
    alerts.send("show_alert", alert({ gift_image: "https://example.org/gone.png" }));
    alerts.run("media.firstChild").fire("error");
    assert.equal(alerts.run("media.firstChild.id"), "stamp");                                    // the drawing of the gift's own show
  },
  the_letter_is_a_whole_character() {
    const letter = open("snow").window.ART.letter, names = { Luna: "L", "\u{1F525}Max": "M", "\u200f\u05d0\u05d1": "\u05d0", "\u{1D4DB}una": "L", "\u2605 7up": "7", "\u{1F525}\u{1F525}": "\u{1F525}", "": "?", "\u00e9mile": "\u00c9" };
    Object.keys(names).forEach(function (name) { assert.equal(letter(name), names[name], name); });
    const page = open("chat");
    page.send("chat_message", { id: 1, username: "max", nickname: "\u{1F525}Max", message: "hi" });
    assert.deepEqual(page.texts(".tn-avatar-fallback"), ["M"]);
  },

  // ── What costs nothing when nothing happens ────────────────────────────
  async gift_rain_stands_still_when_everything_lies() {
    const page = open("giftrain");
    page.pass(1000);
    let idle = page.frames; page.pass(2000); assert.equal(page.frames, idle);
    page.send("gift_drop", { count: 5, diamonds_total: 5 });
    page.pass(500); assert.ok(page.frames > idle + 10);
    page.pass(40000);
    assert.equal(page.run("drops.length"), 5);
    idle = page.frames; page.pass(5000); assert.equal(page.frames, idle);
    page.hide(); page.send("gift_drop", { count: 30, diamonds_total: 30 }); page.pass(5000); page.show();
    assert.equal(page.run("drops.length"), 5);                                                   // nobody saw them fall
  },
  async the_jar_is_full_again_after_a_reload() {
    const stats = { started_at: 1, diamonds: 60, gifts: 60 }, answers = { "/api/stats": { stats: stats }, "/api/overlays/coinjar": { emptied: {} } };
    const page = open("coinjar", "?target=120", answers);
    page.send("connect"); await page.settle();
    const lies = function () { return page.run("drops.length"); };
    assert.ok(lies() >= 55 && lies() <= 75, String(lies()));                                     // half of the target, and one for every gift
    page.send("connect"); await page.settle(); assert.ok(lies() <= 75);                          // not again after every reconnect
    page.pass(30000);
    const idle = page.frames; page.pass(3000); assert.equal(page.frames, idle);
    page.hide(); page.send("gift_drop", { count: 20, diamonds: 1 }); page.send("stats", { started_at: 1, diamonds: 80, gifts: 80 }); page.show();
    assert.ok(lies() >= 80);
    assert.ok(page.run("Math.min.apply(null, drops.map(function (body) { return body.position.y; }))") > 0);      // they lie, they do not come down
    page.send("jar_emptied", { emptied: { started_at: 1, diamonds: 80, gifts: 80 }, stats: { started_at: 1, diamonds: 80, gifts: 80 } });
    assert.equal(lies(), 0);
    page.send("stats", { started_at: 1, diamonds: 85, gifts: 85 }); assert.equal(page.run("shown"), 5);
    page.send("stats", { started_at: 2, diamonds: 3, gifts: 3 }); assert.equal(page.run("shown"), 3);      // another stream: nothing is taken off
  },
  async tips_say_what_is_running() {
    const answer = { interactions: [{ art: "bot", title: "Type !coins", detail: "" }, { art: "bot", title: "Type !song", detail: "" }] };
    const page = open("interactions", "", { "/api/interactions": answer, "/api/gifts": { gifts: [] } }), title = function () { return page.run('document.getElementById("title").textContent'); };
    page.send("connect"); await page.settle(); assert.equal(title(), "Type !coins");
    answer.interactions = [{ art: "chat", title: "Vote", detail: "", now: true }].concat(answer.interactions);
    page.send("game_updated", { game: "poll", event: "start", state: { running: true } });
    page.pass(400); await page.settle(); assert.equal(title(), "Vote");                          // at once
    page.pass(6000); assert.notEqual(title(), "Vote"); page.pass(6000); assert.equal(title(), "Vote");      // and again between the others
    answer.interactions = [{ art: "bot", title: "Type !new", detail: "" }];
    page.send("interactions_updated"); page.pass(400); await page.settle(); page.pass(6000);
    assert.equal(title(), "Type !new");
  },

  // ── In the language of the audience ────────────────────────────────────
  numbers_are_written_one_way() {
    const german = open("points", "", {}, { window: { TN_LANG: "de" } }), english = open("points");
    assert.deepEqual([1500, 15300, 153000, 2500000].map(german.window.TN.short), ["1.500", "15,3K", "153K", "2,5M"]);
    assert.deepEqual([1500, 15000, 15300, 153000, 2500000, 12000000].map(english.window.TN.short), ["1,500", "15K", "15.3K", "153K", "2.5M", "12M"]);
  },
  a_card_says_what_the_coins_are_for() {
    const page = open("points");
    page.send("coins_changed", { username: "mia", nickname: "Mia", delta: 50, reason: 'back: rule "Lights"', why: "zurück", coins: 80, currency: "Coins" });
    assert.deepEqual(page.texts(".why"), ["zurück · 80 Coins"]);
  },
  a_small_card_takes_the_form_for_a_few() {
    const plural = function (count, one, many) { return count % 10 === 2 ? many + " #few" : many; };
    const page = open("alerts", "", {}, { window: { TN_PLURAL: plural, TN_LANG: "en", TN_I18N: { "{0} coins #few": "{0} few", "{0} coins": "{0} many" } } });
    page.send("show_alert", alert({ coins: 102 }));
    page.send("show_alert", alert({ coins: 105, username: "tom", nickname: "Tom" }));
    assert.deepEqual(page.texts(".l-what"), ["sent Rose · 102 few", "sent Rose · 105 many"]);
  },
  the_usual_text_of_an_earlier_version_stays_short() {
    const page = open("alerts");
    page.send("show_alert", alert({ template: "{user} отправил {count}x {gift}!", usual: true }));
    assert.deepEqual(page.texts(".l-what"), ["sent Rose"]);
  },
  names_are_no_turkish_words() {
    const page = open("socials"), node = function (id) { return page.run('document.getElementById("' + id + '")'); };
    page.run('apply({ items: [{ platform: "twitch", handle: "nova" }], seconds: 6 })');
    assert.deepEqual([node("platform").textContent, node("platform").lang], ["Twitch", "en"]);
    const other = open("socials", "", {}, { window: { TN_I18N: { Website: "Web sitesi" } } });
    other.run('apply({ items: [{ platform: "website", handle: "example.org" }], seconds: 6 })');
    assert.deepEqual([other.run('document.getElementById("platform").textContent'), other.run('document.getElementById("platform").lang')], ["Web sitesi", ""]);
  },
  the_badges_of_tiktok_stand_on_their_side_of_the_name() {
    const badges = [{ kind: "level", side: "left", text: "26", icon: "https://p16.example/a.png", color: "#2A19EEBF" }, { kind: "team", side: "left", text: "<b>Nova</b>", color: "red;top:0" },
      { kind: "rank", side: "right", text: "No. 2", place: 2, icon: 'javascript:alert(1)' }, { kind: "moderator", side: "right", icon: 'https://x.example/"onerror=' }, null];
    const page = open("chat", "", {}, { window: { TN_I18N: { "No. {0}": "Nr. {0}" } } });
    const drawn = function (side) { return page.run("ART.badges(" + JSON.stringify(badges) + ', "' + side + '", TN.say)'); }, left = drawn("left"), right = drawn("right");
    assert.deepEqual([left.match(/data-badge="(\w+)"/g).join(), right.match(/data-badge="(\w+)"/g).join()], ['data-badge="level",data-badge="team"', 'data-badge="rank",data-badge="moderator"']);
    assert.ok(left.includes("background:#2A19EEBF") && left.includes('src="https://p16.example/a.png"') && left.includes(">26</bdi>"), left);
    assert.ok(!left.includes("<b>") && !left.includes("top:0"), "words and colours are never markup");
    assert.ok(right.includes(">Nr. 2</bdi>") && !right.includes("javascript:") && !right.includes('"onerror'), right);
    assert.equal(page.run('ART.badges(undefined, "left", TN.say)'), "");
    // the overlay: TikTok's own sign instead of ours, and none at all when the streamer does not want them
    const shown = function (query) {
      const chat = open("chat", query);
      chat.send("chat_message", { id: 1, username: "mia", nickname: "Mia", message: "hi", roles: { moderator: true }, badges: [{ kind: "moderator", side: "right", icon: "https://x.example/m.png" }] }); chat.pass(50);
      return chat.run('(function all(node) { return (node.markup || "") + node.childNodes.map(all).join(""); })(document.body)');
    };
    assert.ok(shown("").includes('data-badge="moderator"') && !shown("?badges=0").includes("data-badge"));
  },
  a_giveaway_for_the_fan_club_says_so() {
    const page = open("giveaway");
    assert.equal(page.run('terms({ phase: "open", terms: { who: "fan_club" } })'), "Only members of the Fan Club can enter.");
  },
  what_waits_moves_to_the_page_that_is_heard_now() {
    const { page, log, speaker } = player();
    page.send("speaker", { on: true });
    ["a", "b"].forEach(function (url) { speaker.speech({ url: url, volume: 1 }); });
    speaker.sound({ url: "c", volume: 1 });
    page.send("speaker", { on: false });
    const passed = page.sent.filter(function (one) { return one[0] === "pass_on"; });
    assert.deepEqual(JSON.parse(JSON.stringify(passed)), [["pass_on", [["play_sound", { url: "c", volume: 1 }], ["play_tts", { url: "b", volume: 1 }]]]]);
    page.pass(5000); assert.deepEqual(log, ["a"]);                                               // what had begun is said to its end
    page.send("speaker", { on: false }); assert.equal(page.sent.filter(function (one) { return one[0] === "pass_on"; }).length, 1);
  },

  // ── The background sound of the games ──────────────────────────────────
  async the_bed_follows_its_switch() {
    const page = open("snow"), playing = new Set();
    let serial = 0;
    const param = function () { return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime(value) { this.value = value; }, cancelScheduledValues() {}, exponentialRampToValueAtTime() {} }; };
    const node = function () { return { gain: param(), frequency: param(), Q: param(), detune: param(), playbackRate: param(), pan: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {}, start() { this.id = ++serial; playing.add(this.id); }, stop(at) { playing.delete(this.id); } }; };
    const context = function () { return new Proxy({ currentTime: 0, sampleRate: 44100, state: "running", destination: {}, resume() { return Promise.resolve(); }, decodeAudioData() { return Promise.resolve({ duration: 13 }); }, createBuffer() { return { getChannelData() { return new Float32Array(10); } }; } }, { get(all, name) { return name in all ? all[name] : function () { return Object.assign(node(), { context: all }); }; } }); };
    page.window.AudioContext = function () { return context(); };
    page.window.fetch = function () { return Promise.resolve({ arrayBuffer() { return Promise.resolve(new ArrayBuffer(1)); } }); };
    page.run(read("static/js/sfx.js"));
    const SFX = page.window.SFX, set = function (music) { SFX.setup({ on: true, volume: 50, music: music, musicVolume: 50 }); };
    set(true); SFX.bed("bed", 0.5); await page.settle(); assert.equal(playing.size, 1);
    set(false); assert.equal(playing.size, 0);                                                   // at once, not when the mood of the game changes next
    set(true); await page.settle(); assert.equal(playing.size, 1);                               // and back at the level the game asked for
    for (let i = 0; i < 4; i++) { set(false); set(true); await page.settle(); }
    page.pass(9000); assert.equal(playing.size, 1);                                              // off and on never stacks it
    page.pass(1500); assert.equal(playing.size, 2);                                              // only the next lap lies over the end of this one
  },
};

const name = process.argv[2];
if (!name) { console.log(Object.keys(CASES).join("\n")); process.exit(0); }
Promise.resolve().then(CASES[name]).then(function () { console.log("ok"); process.exit(0); }, function (error) { console.error(error.stack || error); process.exit(1); });
