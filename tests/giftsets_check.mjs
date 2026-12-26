// The card "Gifts" and the picker, used by a streamer: the real page and scripts (tests/mini_dom.mjs) and a made-up server.
// Usage: node tests/giftsets_check.mjs <dashboard.html> <games.json>, both written by tests/test_giftsets_page.py: what the real server says of its games is in the second one.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open } from "./mini_dom.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), HTML = fs.readFileSync(process.argv[2], "utf8"), GAMES = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const SCRIPTS = [...HTML.matchAll(/<script src="\/(static\/js\/(?:speaker|worldclock|pictures|gift_sets|dashboard\/[\w-]+)\.js)">/g)].map((match) => path.join(ROOT, match[1]));
SCRIPTS.push({ code: "TN.controller = { show() {}, hide() {} };" });      // the controller is not what is looked at here
let failed = 0;
const check = (what, fine, more) => { if (!fine) failed++; console.log((fine ? "ok   " : "FAIL ") + what + (fine || more === undefined ? "" : "  " + JSON.stringify(more))); };
const low = (name) => String(name || "").trim().toLowerCase(), giftsOf = (config) => Object.fromEntries(Object.entries(config).filter(([name]) => name.startsWith("gift_")));

/** The part of the server the card speaks with: three games that refuse a gift with two jobs, the presets, and TikTok's list with `more` gifts nobody knows. */
function server({ more = 150, configs = {}, own = [], before = {}, seen = [], list = true, choice = {} } = {}) {
  const say = { choice: { all: true, pressed: {}, ...choice }, games: structuredClone(GAMES.games), own: structuredClone(own), before: structuredClone(before), fields: structuredClone(GAMES.fields), refuse: "", tell: () => {} };
  Object.entries(configs).forEach(([game, config]) => Object.assign(say.games[game].config, config));
  say.gifts = list ? GAMES.known.map((gift) => ({ ...gift, image_url: "/" + low(gift.name).replaceAll(" ", "-") + ".png" })).concat(Array.from({ length: more }, (_, n) => ({ name: "Gift " + (n + 1), coins: 700 + n, image_url: "" }))) : [];
  let number = 0;
  const presets = (what) => {
    if (what.do === "before") say.before[what.game] = what.preset;
    const place = say.own.findIndex((one) => one.id === what.id);
    if (what.do === "save") { if (place < 0) say.own.push({ id: "own" + ++number, ...what.preset }); else say.own[place] = { id: what.id, ...what.preset }; }
    if (what.do === "rename") say.own[place].name = what.name;
    if (what.do === "remove") say.own.splice(place, 1);
    say.tell("gift_presets", { own: structuredClone(say.own), before: structuredClone(say.before) });
  };
  say.answer = async (url, body, method) => {
    const at = url.split("?")[0], game = (at.match(/^\/api\/(home|shine|lamp)(\/config)?$/) || [])[1];
    if (game) {
      const { config } = say.games[game];
      if (method === "POST") {
        const after = { ...config, ...body }, names = Object.values(giftsOf(after)).filter(Boolean).map(low);
        if (say.refuse === game || new Set(names).size < names.length) return { success: false, error: "A gift can do one thing." };
        say.games[game].config = after;
      }
      return structuredClone(say.games[game]);
    }
    if (at === "/api/gifts/presets") { if (method === "POST") presets(body); return { own: structuredClone(say.own), before: structuredClone(say.before) }; }
    if (at === "/api/gifts/choice") {
      if (method === "POST") { if ("all" in body) say.choice.all = body.all; (body.games || []).forEach((one) => { say.choice.pressed[one] = body.id; }); say.tell("gift_choice", { ...structuredClone(say.choice), games: [] }); }
      return structuredClone(say.choice);
    }
    if (at === "/api/gifts") return { gifts: say.gifts, known: GAMES.known };
    if (at === "/api/stats/gifts") return { by_gift: seen.map((gift) => ({ gift })) };
    if (at === "/api/timer/config" && method === "POST") { Object.assign(say.fields["/api/timer"].timer, body); return structuredClone(say.fields["/api/timer"]); }
    if (at === "/api/games/battle/config" && method === "POST") {
      const { battle } = say.fields["/api/games"].games;
      if (low(body.left_gift) === low(body.right_gift)) return { success: false, error: "Each team needs a gift of its own." };
      return { state: Object.assign(battle, body) };
    }
    if (say.fields[at]) return structuredClone(say.fields[at]);
    if (at === "/api/home/levels") return structuredClone(GAMES.levels);
    if (at === "/api/play/pictures") return structuredClone(GAMES.pictures);
    if (at === "/api/status") return { state: "idle", error: "", username: "me", clients: {} };
    if (at === "/api/stats") return { stats: { leaders: {} }, gifts: {}, lastx: {} };
    if (at === "/api/app") return { version: "1", started_at: 1 };
    if (at === "/api/update") return { update: { available: false, current: "1", notes: "" } };
    return { presets: [], rules: [], goals: [], events: [], likes: [], view: {}, messages: [], queue: [], entrants: [], history: [], sounds: [], files: [], voices: [], scenes: [], sources: [], profiles: [], overlays: [], games: {}, users: [], log: [], config: { voices: {}, places: [] }, languages: [] };
  };
  return say;
}
/** The page with the card of a game in sight. */
async function start(game, more = {}, store = {}) {
  const said = server(more), page = open(HTML, SCRIPTS, (...asked) => said.answer(...asked), { store: { tiknova_welcome_seen: "1", tiknova_world: game, tiknova_arcade: "lamp", ...store } }), { $ } = page;
  said.tell = (name, data) => page.news(name, data);
  page.said = said;
  page.window.TN.start();
  await page.settle();
  page.shows = (id) => !$("#" + id).classList.contains("hidden");
  page.press = async (node, detail) => { page.mouse(node, node, false, detail); await page.settle(); };
  page.tab = async (id) => { await page.press($("#tab-" + id)); await page.pass(100); };
  page.card = (id) => $('[data-gift-card="' + (id || game) + '"]');
  page.set = (id, on) => page.card(on).querySelector('.gp-face[data-set="' + id + '"]');
  page.lit = (on) => page.card(on).querySelectorAll('.gp-face[aria-pressed="true"]').map((face) => face.dataset.set).join();
  page.gift = (effect, on) => page.card(on).querySelector('[data-gift-effect="' + effect + '"] .gp-gift');
  page.tile = (name) => page.document.querySelectorAll("#gift-grid .gp-tile").find((tile) => tile.dataset.gift === name);
  page.band = (n) => $('#gift-bands [data-band="' + n + '"]');
  page.posts = (url) => page.calls.filter((call) => call.method === "POST" && call.url === url).map((call) => call.body);
  page.change = async (box) => { box.checked = !box.checked; box.dispatchEvent(new page.window.Event("change")); await page.settle(); };
  page.has = (id) => said.games[id].config;
  await page.tab(game === "lamp" ? "arcade" : "worlds");
  return page;
}
/** One part of the checks. If it breaks off, the others still run. */
async function part(run) { try { await run(); } catch (error) { failed++; console.log("FAIL broke off: " + error.message + (error.stack.match(/giftsets_check\.mjs:\d+/) || [""])[0].replace(/^.*:/, " in line ")); } }
const SETS = {}; let G;

// ── The same effects everywhere, and the card at first ───────────────────────
await part(async () => {
  const page = await start("home"); G = page.window.GIFT_SETS; G.SETS.forEach((set) => { SETS[set.id] = set; });
  for (const game of ["home", "shine", "lamp"]) {
    const rows = page.card(game).querySelectorAll("[data-gift-effect]").map((row) => row.dataset.giftEffect), { effects, config } = GAMES.games[game];
    check(game + ": the page, the presets and the game know the same effects", rows.join() === effects.join() && G.steps(game).map((step) => G.GAMES[game][step]).join() === effects.join(), rows);
    check(game + ": it starts with the first preset", G.same(game, SETS.busy, G.from(game, config)), giftsOf(config));
  }
  check("which is lit, without a word about a change", page.lit() === "busy" && page.card().querySelector("[data-gift-note]").classList.contains("hidden"), page.lit());
  check("every effect shows its gift with picture, name and price", page.gift("party").textContent.includes("Lion") && page.gift("party").textContent.includes("29,999 coins") && page.gift("helper").textContent.includes("1 coin") && page.gift("party").querySelector("img").getAttribute("src") === "/lion.png", page.gift("party").textContent);
  check("one of the four is recommended", page.card().querySelectorAll(".gp-tag").length === 1 && page.set("even").textContent.includes("Recommended"));
  check("a preset shows what its gifts cost", page.set("even").textContent.includes("1 to 2,150") && page.set("big").textContent.includes("30 to 29,999"), page.set("even").textContent);
  check("nobody types the name of a gift here", !page.card().querySelector("input:not([type=checkbox])") && !page.card("lamp").querySelector("input:not([type=checkbox])") && !page.document.querySelector('[data-world-form] [list="gift-names"], [data-arcade="lamp"] [list="gift-names"]'));
  check("opening the page changes nothing", !page.calls.some((call) => call.method === "POST" && /config|presets/.test(call.url)));
  check("but asks for TikTok's list", page.posts("/api/gifts/refresh").length === 1);
  check("what every other gift does stands under it", /from 1 Helper robot.*from 5 Turbo suction.*from 30 Robot team.*from 1,000 Bubble wave/.test(page.card().querySelector("[data-gift-worth]").textContent.replace(/\s+/g, " ")), page.card().querySelector("[data-gift-worth]").textContent);
  const face = page.gift("party").querySelector("img"); face.dispatchEvent(new page.window.Event("error")); check("a picture that does not load becomes the gift box", !page.gift("party").querySelector("img") && page.gift("party").querySelector("svg"));
  check("nothing broke", !page.errors.length, page.errors);
});

// ── A preset with one press ──────────────────────────────────────────────────
await part(async () => {
  const page = await start("home"); await page.press(page.set("even"));
  check("one press sets every gift, in all three games", ["home", "shine", "lamp"].every((game) => G.same(game, SETS.even, G.from(game, page.has(game)))), page.has("lamp"));
  check("with one request each", ["home", "shine", "lamp"].every((game) => page.posts("/api/" + game + "/config").length === 1) && !page.posts("/api/gifts/presets").length);
  check("the likes go with it", page.has("home").taps === 200 && page.has("shine").taps === 200);
  check("Lamplighter gets none, it has no such helper", page.posts("/api/lamp/config")[0].taps === undefined);
  check("it is lit now", page.lit() === "even" && page.gift("party").textContent.includes("Whale Diving") && page.card().querySelector('[data-taps="200"]').getAttribute("aria-pressed") === "true");
  await page.press(page.set("earn"), 2); check("the second click of a double-click presses nothing", page.lit() === "even");
  await page.tab("arcade"); check("Lamplighter's page shows it, too", page.lit("lamp") === "even" && page.gift("newmoon", "lamp").textContent.includes("Whale Diving"), page.lit("lamp"));
  check("nothing broke", !page.errors.length, page.errors);
});
await part(async () => {
  const page = await start("home", { choice: { all: false } }); check("the switch for all games is remembered", !page.card().querySelector("[data-gift-all]").checked);
  await page.press(page.set("big")); check("without it only this game changes", page.lit() === "big" && page.has("shine").taps === 100 && !page.posts("/api/shine/config").length && !page.posts("/api/lamp/config").length);
  await page.change(page.card().querySelector("[data-gift-all]")); check("switched on it is kept", page.said.choice.all === true && page.has("shine").gift_drone === "Rose"); await page.press(page.set("big")); check("and the next press counts for all", page.has("shine").gift_airlock === "Lion" && page.has("lamp").gift_spark === "Doughnut");
});
await part(async () => {
  const page = await start("home", { configs: { home: { taps: 0 }, shine: { taps: 250 } } }); check("likes that are off are shown as off", page.card().querySelector('[data-taps="0"][aria-pressed="true"]').textContent === "Off", page.card().querySelector('[aria-pressed="true"][data-taps]'));
  await page.press(page.set("even")); check("a preset does not switch them on", page.has("home").taps === 0 && page.has("shine").taps === 200, page.has("home").taps);
  await page.press(page.card().querySelector('[data-taps="300"]')); check("a click does, here and in Station Shine", page.has("home").taps === 300 && page.has("shine").taps === 300 && page.has("lamp").taps === undefined);
  check("that is a change of the preset like another gift", page.lit() === "even" && page.card().querySelector("[data-gift-note]").textContent.includes("Balanced is changed.") && page.card().querySelector(".tn-seg.changed"), page.card().querySelector("[data-gift-note]").textContent);
  await page.press(page.card().querySelector('[data-gift-note] [data-set="even"]')); check("and can be undone like one", page.has("home").taps === 200 && page.card().querySelector("[data-gift-note]").classList.contains("hidden") && !page.card().querySelector(".tn-seg.changed"));
  await page.press(page.card().querySelector('[data-taps="0"]')); check("likes that are switched off are none", page.has("home").taps === 0 && page.card().querySelector("[data-gift-note]").classList.contains("hidden")); await page.press(page.card().querySelector('[data-taps="300"]'));
  page.has("shine").taps = 0; await page.press(page.set("earn")); check("what another window switched off meanwhile stays off", page.has("shine").taps === 0 && page.has("home").taps === 300 && page.has("shine").gift_airlock === "Flying Jets", page.has("shine").taps);
  page.said.games.home.config.taps = 777; page.news("setup_loaded"); await page.tab("live"); await page.tab("worlds"); const other = page.card().querySelector("[data-other]");
  check("another number of likes has a button of its own", !other.classList.contains("hidden") && other.textContent === "777" && other.getAttribute("aria-pressed") === "true", other.textContent);
  await page.change(page.card().querySelector("[data-gift-others]")); check("other gifts can be switched off, for all games", ["home", "shine", "lamp"].every((game) => page.has(game).others === false) && page.card().querySelector("[data-gift-worth]").classList.contains("hidden"));
});

await part(async () => {                                    // the phone goes by what is set here, and what it chooses is seen here at once (tiknova/giftsets.py)
  const page = await start("home", { own: [{ id: "0a1b2c3d", name: "Friday", ...SETS.even, id: "0a1b2c3d", name: "Friday" }] }); await page.press(page.set("0a1b2c3d"));
  check("the server knows which one was pressed, for the phone", page.lit() === "0a1b2c3d" && ["home", "shine", "lamp"].every((game) => page.said.choice.pressed[game] === "0a1b2c3d"), page.said.choice);
  const put = (game, id) => { Object.assign(page.said.games[game].config, G.changes(game, SETS[id], page.has(game))); page.said.choice.pressed[game] = id; }, before = page.posts("/api/home/config").length;
  put("home", "big"); put("lamp", "big"); page.news("gift_choice", { all: true, pressed: { ...page.said.choice.pressed }, games: ["home", "lamp"] }); await page.settle();
  check("a preset chosen on the phone is lit here, with its gifts", page.lit() === "big" && page.gift("helper").textContent.includes("Doughnut") && page.lit("shine") === "0a1b2c3d", [page.lit(), page.lit("shine")]);
  await page.tab("arcade"); check("and in the other games as well", page.lit("lamp") === "big", page.lit("lamp")); await page.tab("worlds");
  check("and nothing is sent because of it", page.posts("/api/home/config").length === before);
  page.news("gift_choice", { all: false, pressed: page.said.choice.pressed, games: [] }); await page.settle(); check("the switch follows another window", !page.card().querySelector("[data-gift-all]").checked);
  check("nothing broke", !page.errors.length, page.errors);
});

// ── The picker ───────────────────────────────────────────────────────────────
await part(async () => {
  const page = await start("home", { seen: ["Gift 90"] }), { $ } = page; await page.press(page.gift("bubbles"));
  check("a click on a gift opens the picker", page.shows("gift-modal") && $("#gift-title").textContent === "Gift for: Bubble wave" && $("#gift-hint").textContent.length > 5, $("#gift-title").textContent);
  check("with the gift that is set in focus, not the search", page.document.activeElement === page.tile("Galaxy") && page.tile("Galaxy").classList.contains("on"));
  const shown = () => page.document.querySelectorAll("#gift-grid .gp-tile").map((tile) => tile.dataset.gift), coins = () => page.document.querySelectorAll("#gift-grid .gp-tile em").map((price) => Number(price.textContent.replace(",", "")));
  check("it begins with gifts at about this price", page.band(0).getAttribute("aria-pressed") === "true" && coins().every((price) => price >= 450 && price <= 2300), coins());
  check("those people know come first, those of this stream too", shown().indexOf("Gift 90") >= 0 && shown().indexOf("Gift 90") < shown().indexOf("Gift 150") && ["Money Gun", "Swan"].every((name) => shown().indexOf(name) < 8), shown().slice(0, 10));
  check("60 at once, more on request", shown().length === 60 && $('[data-action="gifts.more"]')); await page.press($('[data-action="gifts.more"]')); check("the next ones follow, and the focus goes on there", shown().length === 120 && page.document.activeElement === page.document.querySelectorAll("#gift-grid .gp-tile")[60]);
  for (const [n, from, to] of [[1, 1, 9], [2, 10, 98], [3, 99, 299], [4, 300, 999], [5, 1000, 4999], [6, 5000, 1e9]]) { await page.press(page.band(n)); check("prices from " + from, coins().length && coins().every((price) => price >= from && price <= to) && page.band(n).getAttribute("aria-pressed") === "true" && page.document.activeElement === page.band(n), coins()); }
  check("a gift in use has the sign of its effect", page.tile("Lion").querySelector(".gp-used") && !page.tile("Flying Jets").querySelector(".gp-used") && page.tile("Lion").getAttribute("title") === "Lion changes places with Everything dirty again", page.tile("Lion").getAttribute("title"));
  await page.press(page.tile("Flying Jets")); check("one click takes it, and the picker is gone", !page.shows("gift-modal") && page.has("home").gift_bubbles === "Flying Jets" && page.has("shine").gift_wave === "Flying Jets" && page.has("lamp").gift_supernova === "Flying Jets");
  check("the button has the focus again", page.document.activeElement === page.gift("bubbles"));
  check("the preset stays lit, the change is marked", page.lit() === "busy" && page.gift("bubbles").classList.contains("changed") && !page.gift("crew").classList.contains("changed") && page.card().querySelector("[data-gift-note]").textContent.includes("Lots going on is changed."), page.card().querySelector("[data-gift-note]").textContent);
  await page.press(page.card().querySelector('[data-gift-note] [data-set="busy"]')); check("it can be undone, everywhere", page.has("home").gift_bubbles === "Galaxy" && page.has("lamp").gift_supernova === "Galaxy" && page.card().querySelector("[data-gift-note]").classList.contains("hidden"));
  check("nothing broke", !page.errors.length, page.errors);
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.press(page.gift("helper")); await page.press(page.band(6)); await page.press(page.tile("Lion"));
  check("a gift in use changes places, in one request", page.has("home").gift_helper === "Lion" && page.has("home").gift_party === "Rose" && page.posts("/api/home/config").length === 1, page.posts("/api/home/config"));
  check("also in the other games", page.has("shine").gift_drone === "Lion" && page.has("shine").gift_airlock === "Rose" && page.has("lamp").gift_spark === "Lion" && page.has("lamp").gift_newmoon === "Rose");
  const before = page.calls.length; await page.press(page.gift("crew")); page.key("Escape"); await page.settle(); check("Escape changes nothing", !page.shows("gift-modal") && !page.calls.slice(before).some((call) => call.method === "POST"));
  let answer = "none yet"; page.window.TN.gifts.pick({ title: "A gift", value: "" }).then((name) => { answer = name; }); await page.settle(); check("whoever asks for a gift without a way to none gets no such button", $("#gift-none").classList.contains("hidden") && $("#gift-swaps").classList.contains("hidden")); page.key("Escape"); await page.settle(); check("and is told that nothing was chosen", answer === null, answer);
  await page.press(page.gift("crew")); await page.press($('#gift-modal [data-close]')); check("neither does the cross", !page.shows("gift-modal") && page.has("home").gift_crew === "Doughnut");
  await page.press(page.gift("crew")); await page.press(page.tile("Doughnut")); check("nor the gift that is set already", !page.shows("gift-modal") && page.posts("/api/home/config").length === 1);
  await page.press(page.gift("crew")); await page.press($("#gift-none")); check("an effect can be switched off", page.has("home").gift_crew === "" && page.has("lamp").gift_shower === "" && page.gift("crew").textContent.includes("No gift") && page.gift("crew").getAttribute("aria-label") === "Robot team: no gift", page.gift("crew").getAttribute("aria-label"));
  await page.press(page.gift("crew")); check("without a gift the picker begins at what the recommended one costs", page.tile("Paper Crane") && page.tile("Hand Heart") && !page.tile("Lion") && !page.document.querySelector("#gift-grid .on")); await page.press(page.tile("Hand Heart"));
  check("a gift taken for an effect without one leaves the other without", page.has("home").gift_crew === "Hand Heart" && page.has("home").gift_pillows === "", giftsOf(page.has("home")));
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.press(page.gift("helper")); $("#gift-find").focus(); page.write("swa"); await page.settle();
  check("the search looks through every price", page.tile("Swan") && page.document.querySelectorAll("#gift-grid .gp-tile").length === 1 && !page.document.querySelector('#gift-bands [aria-pressed="true"]'));
  page.key("Enter"); await page.settle(); check("Enter takes the only one that is left", !page.shows("gift-modal") && page.has("home").gift_helper === "Swan", page.has("home").gift_helper);
  const enter = async (word) => { $("#gift-find").focus(); page.write(word); await page.settle(); page.key("Enter"); await page.settle(); };
  await page.press(page.gift("helper")); await enter("gif"); await enter("Rosse"); check("it guesses nothing among several, nor with a name nobody knows", page.shows("gift-modal") && page.has("home").gift_helper === "Swan" && page.document.querySelector('#gift-grid [data-gift="Rosse"]'), page.has("home").gift_helper);
  check("a name can be as long as the server keeps", $("#gift-find").getAttribute("maxlength") === "60"); page.key("Escape"); await page.settle();
  await page.press(page.gift("helper")); await enter("gift  12"); check("written out, it takes that one, though others begin like it", !page.shows("gift-modal") && page.has("home").gift_helper === "Gift 12", page.has("home").gift_helper);
  await page.press(page.gift("helper")); $("#gift-find").focus(); page.write("Brand New Gift"); await page.settle(); const use = $('#gift-grid [data-gift="Brand New Gift"]'); check("a gift the list lacks can be taken all the same", use && use.textContent.includes("Use “Brand New Gift”"));
  await page.press(use); check("and says that nobody knows its price", page.has("home").gift_helper === "Brand New Gift" && page.gift("helper").textContent.includes("Price unknown") && page.gift("helper").querySelector("svg"), page.gift("helper").textContent);
  await page.press(page.gift("helper")); check("it is among the gifts the next time", page.tile("Brand New Gift") && page.document.activeElement === page.tile("Brand New Gift")); $("#gift-find").focus(); page.write("lion"); await page.settle(); await page.press(page.band(1)); check("a price takes the search away", $("#gift-find").value === "" && page.tile("Rose") && !page.tile("Lion"));
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.press(page.gift("helper")); const tile = page.tile("Heart Me");
  await page.press(tile, 2); check("the second click of a double-click on a gift takes none", page.shows("gift-modal") && page.has("home").gift_helper === "Rose", page.has("home").gift_helper);
  await page.press($("#gift-modal"), 2); await page.press($("#gift-none"), 2); check("nor does it close the picker", page.shows("gift-modal") && page.has("home").gift_helper === "Rose");
  await page.press(tile); await page.press(page.gift("crew"), 2); check("and what the picker lay over is not pressed", !page.shows("gift-modal") && page.has("home").gift_helper === "Heart Me");
  await page.press(page.gift("bubbles")); await page.press($('[data-action="gifts.more"]')); const next = page.document.activeElement; await page.press(next, 2); check("a double-click on Show more shows more, and takes nothing", page.shows("gift-modal") && page.has("home").gift_bubbles === "Galaxy" && next.matches(".gp-tile"));
  await page.press(page.band(6), 1); await page.press(page.band(6), 2); check("within the picker the second click is where it was aimed at", page.band(6).getAttribute("aria-pressed") === "true" && !page.errors.length, page.errors);
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.press(page.gift("helper")); await page.press(page.band(1));
  const tiles = () => page.document.querySelectorAll("#gift-grid .gp-tile"), at = () => tiles().indexOf(page.document.activeElement), lay = () => tiles().forEach((tile, n) => { tile.offsetTop = Math.floor(n / 4) * 90; });
  lay(); tiles()[0].focus(); const went = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "ArrowUp", "End", "ArrowRight", "Home"].map((key) => { page.key(key); return at(); }), last = tiles().length - 1;
  check("the arrow keys go through the gifts, up and down by a row", went.join() === [1, 5, 4, 0, 0, last, last, 0].join(), went);
  await page.press(page.band(0)); $("#gift-find").focus(); page.write("gift 1"); await page.settle(); lay(); tiles()[0].focus(); page.key("End"); page.key("ArrowDown"); check("and to the button under them", page.document.activeElement.matches("button:not(.gp-tile)"), page.document.activeElement.className);
});
await part(async () => {
  const page = await start("home", { list: false }), { $ } = page; await page.press(page.gift("bubbles")); const swan = page.tile("Swan"); swan.focus(); $("#gift-grid").scrollTop = 40;
  const answer = server(); page.said.gifts = answer.gifts; page.news("gift_catalog", {}); await page.pass(3000);
  check("TikTok's list comes into the open picker", page.shows("gift-modal") && page.document.querySelectorAll("#gift-grid .gp-tile").length === 60 && page.tile("Swan").querySelector("img"), page.document.querySelectorAll("#gift-grid .gp-tile").length);
  check("and the streamer is still where they were", page.document.activeElement === page.tile("Swan") && $("#gift-grid").scrollTop === 40, $("#gift-grid").scrollTop);
  $("#gift-find").focus(); page.write("corg"); await page.settle(); page.news("gift_catalog", {}); await page.pass(3000); check("a search goes on, too", page.document.activeElement === $("#gift-find") && page.document.querySelectorAll("#gift-grid .gp-tile").length === 1 && page.tile("Corgi"));
});
await part(async () => {
  const page = await start("home", { list: false }); check("without TikTok's list the usual gifts have a price", page.gift("bubbles").textContent.includes("1,000 coins") && page.gift("bubbles").querySelector("svg"));
  await page.press(page.gift("bubbles")); check("and can be chosen", page.tile("Money Gun") && page.tile("Swan"));
});
await part(async () => {
  const page = await start("home"); page.said.refuse = "home"; await page.press(page.gift("helper")); await page.press(page.tile("Finger Heart") || page.tile("Heart Me"));
  check("a refusal is said, and the old gift stays", page.$("#toasts").textContent.includes("A gift can do one thing.") && page.gift("helper").textContent.includes("Rose") && page.has("shine").gift_drone === "Rose", page.$("#toasts").textContent);
  const others = page.card().querySelector("[data-gift-others]"); await page.change(others); check("a switch that was refused goes back", others.checked && page.has("home").others);
  page.said.refuse = ""; await page.press(page.set("even")); check("the next press works again", page.lit() === "even" && page.has("home").gift_party === "Whale Diving");
});
await part(async () => {
  const page = await start("home"), { $ } = page, elsewhere = (changes) => { Object.assign(page.has("home"), changes); };
  elsewhere(G.changes("home", SETS.even, page.has("home"))); elsewhere({ volume: 13 }); page.news("home_updated", { event: "config", ...structuredClone(page.said.games.home) }); await page.settle();
  check("a preset set in another window is lit here as well", page.lit() === "even" && page.gift("party").textContent.includes("Whale Diving") && $(`[data-world="home"] [name="volume"]`).value === "13", page.lit());
  const typed = $(`[data-world="home"] [name="volume"]`); typed.value = "44"; elsewhere({ gift_party: "Lion" }); page.news("home_updated", { event: "config", ...structuredClone(page.said.games.home) }); await page.settle();
  check("other gifts from there touch nothing else that is being set", page.gift("party").textContent.includes("Lion") && typed.value === "44", typed.value);
  elsewhere({ gift_party: "Corgi", gift_helper: "Lion" });                            // and once without a word: the connection was away
  await page.press(page.gift("crew")); await page.press(page.band(6)); await page.press(page.tile("Lion"));
  check("a gift changes places with what it does now, not with what the card shows", page.has("home").gift_crew === "Lion" && page.has("home").gift_helper === SETS.even.help3 && page.has("home").gift_party === "Corgi", giftsOf(page.has("home")));
  elsewhere({ gift_crew: "Swan" }); page.said.refuse = "home"; await page.press(page.gift("turbo")); await page.press(page.band(1)); await page.press(page.tile("Heart Me"));
  check("after a refusal the card shows how it is", page.gift("crew").textContent.includes("Swan") && $("#toasts").textContent.includes("A gift can do one thing."), page.gift("crew").textContent);
});

// ── What the streamer had before, and presets of their own ───────────────────
const MIXTURE = { gift_helper: "Heart Me", gift_turbo: "Confetti", gift_crew: "Train", gift_bubbles: "Sports Car", gift_popcorn: "Rose", gift_spill: "GG", gift_sock: "Perfume", gift_dark: "Swan", gift_pillows: "Corgi", gift_party: "TikTok Universe", taps: 40 };
await part(async () => {
  const page = await start("home", { configs: { home: MIXTURE } }); check("gifts of one's own light no preset", page.lit() === "" && page.card().querySelector("[data-gift-note]").textContent.includes("This is your own mixture.") && !page.set("before"));
  await page.press(page.set("even")); const kept = page.posts("/api/gifts/presets"); check("they are kept before a preset is set, only those of this game", kept.length === 1 && kept[0].do === "before" && kept[0].game === "home" && kept[0].preset.help4 === "Sports Car" && kept[0].preset.taps === 40 && page.lit() === "even", kept);
  check("and can be had back", page.set("before") && page.set("before").textContent.includes("What you had before")); await page.press(page.set("before"));
  check("this game has its own gifts again, the others keep the preset", Object.entries(MIXTURE).every(([name, value]) => page.has("home")[name] === value) && page.has("shine").gift_airlock === "Whale Diving" && page.has("lamp").gift_newmoon === "Whale Diving", page.has("home"));
  check("what one has already is not offered", !page.set("before") && page.posts("/api/gifts/presets").length === 1);
  await page.tab("arcade"); check("Lamplighter never had any", !page.set("before", "lamp"));
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.press(page.set("even")); await page.press(page.gift("pillows")); await page.press(page.band(5)); await page.press(page.tile("Motorcycle")); await page.press(page.card().querySelector('[data-gift-note] [data-action="giftsets.save"]'));
  check("a change becomes a preset without typing", page.said.own.length === 1 && page.said.own[0].name === "My preset 1" && page.said.own[0].trouble5 === "Motorcycle" && page.said.own[0].taps === 200 && page.lit() === "own1", page.said.own);
  check("it says how to name it", $("#toasts").textContent.includes("Saved as “My preset 1”."));
  check("the keyboard goes on at the new preset, the button is gone", page.document.activeElement === page.set("own1"), page.document.activeElement.className);
  check("a preset of one's own leaves room for its two buttons", page.set("own1").parentElement.classList.contains("gp-mine") && !page.set("busy").parentElement.classList.contains("gp-mine"));
  await page.press(page.set("own1").parentElement.querySelector('[data-action="giftsets.rename"]')); $("#prompt-input").focus(); page.write("Friday <b>"); page.key("Enter"); await page.settle(); check("the pen names it", page.said.own[0].name === "Friday <b>" && page.set("own1").textContent.includes("Friday <b>"), page.said.own[0].name);
  await page.press(page.set("busy")); await page.press(page.set("own1")); check("one press sets it again, everywhere", page.has("home").gift_pillows === "Motorcycle" && page.has("lamp").gift_eclipse === "Motorcycle" && page.lit() === "own1");
  await page.press(page.gift("helper")); await page.press(page.tile("Heart Me")); await page.press(page.card().querySelector('[data-action="giftsets.keep"]')); check("a change can go into the preset it began with", page.said.own.length === 1 && page.said.own[0].help1 === "Heart Me" && page.said.own[0].name === "Friday <b>" && page.card().querySelector("[data-gift-note]").classList.contains("hidden"), page.said.own);
  await page.press(page.card().querySelector(".gp-new")); check("the last tile makes one of what is set", page.said.own.length === 2 && page.said.own[1].name === "My preset 1" && page.lit() === "own2", page.said.own.map((one) => one.name));
  await page.press(page.set("own1").parentElement.querySelector('[data-action="giftsets.remove"]')); await page.press($("#confirm-ok")); check("a preset can be deleted, the gifts stay", page.said.own.length === 1 && !page.set("own1") && page.has("home").gift_helper === "Heart Me", page.said.own.length);
  check("and the keyboard is where it was, in the next preset", page.document.activeElement === page.set("own2").parentElement.querySelector('[data-action="giftsets.remove"]'), page.document.activeElement.className);
  await page.press(page.gift("helper")); await page.press(page.tile("Rose")); await page.press(page.card().querySelector('[data-gift-note] [data-action="giftsets.choose"]')); check("after Undo as well", page.has("home").gift_helper === "Heart Me" && page.document.activeElement === page.set("own2"), [page.document.activeElement.dataset.set, page.lit(), giftsOf(page.has("home")), page.card().querySelector("[data-gift-note]").textContent]);
  page.news("gift_presets", { own: [], before: {} }); check("another window deleted the rest", !page.set("own2") && !page.errors.length, page.errors);
});
await part(async () => {
  const page = await start("lamp"); check("Lamplighter has the same card", page.lit() === "busy" && page.card().querySelectorAll("[data-gift-effect]").length === 9 && !page.card().querySelector("[data-taps]"));
  await page.press(page.gift("spark")); await page.press(page.band(6)); await page.press(page.tile("Lion")); check("a swap there reaches the others", page.has("lamp").gift_newmoon === "Rose" && page.has("home").gift_party === "Rose" && page.has("shine").gift_drone === "Lion");
  await page.press(page.card().querySelector('[data-action="giftsets.save"]')); check("a preset made there is whole", page.said.own[0].trouble3 && G.STEPS.every((step) => page.said.own[0][step]) && new Set(G.STEPS.map((step) => page.said.own[0][step])).size === 10, page.said.own[0]);
  check("with what Lamplighter lacks from the preset it follows", page.said.own[0].trouble3 === SETS.busy.trouble3 && page.said.own[0].taps === SETS.busy.taps, page.said.own[0]);
  const face = page.gift("spark").querySelector("img"); await page.pass(5000); check("its page asks every two seconds, and the card stays as it is", page.gift("spark").querySelector("img") === face && !page.errors.length, page.errors);
  const first = page.said.games.lamp.config; page.said.games.lamp.config = { ...first, gift_spark: "Swan", gift_newmoon: "Lion" }; await page.pass(3000); check("a change from elsewhere arrives", page.gift("spark").textContent.includes("Swan"), page.gift("spark").textContent);
});

await part(async () => {
  const page = await start("lamp"); await page.press(page.set("big")); await page.press(page.gift("spark")); await page.press(page.band(3)); await page.press(page.tile(SETS.even.help3)); await page.press(page.card().querySelector('[data-action="giftsets.save"]'));
  check("a preset for big gifts from there has no trouble for a coin", page.said.own[0].trouble3 === SETS.big.trouble3 && page.said.own[0].taps === SETS.big.taps, page.said.own[0]);
  const price = (name) => (GAMES.known.find((gift) => gift.name === name) || {}).coins || null, lamp = { ...G.changes("lamp", SETS.big, {}), gift_frost: SETS.big.trouble3 };
  check("if that gift is taken, it is the free trouble that costs about as much as those beside it, not one for a coin", G.whole("lamp", lamp, SETS.big, price).trouble3 === "Boxing Gloves" && G.whole("lamp", { ...lamp, gift_frost: "TikTok", gift_hole: "Swan", gift_eclipse: "" }, SETS.big, price).trouble3 === "Perfume", G.whole("lamp", lamp, SETS.big, price));
  check("without any preset it is what Balanced has", G.whole("lamp", G.changes("lamp", SETS.even, {})).trouble3 === SETS.even.trouble3 && G.whole("lamp", {}).taps === SETS.even.taps);
});

// ── A gift as a setting: rules, timer, Gift Battle, test events, Gift Counter ──
const behind = (field) => field.nextElementSibling;
await part(async () => {
  const page = await start("home", { seen: ["Gift 7"] }), { $ } = page; await page.tab("actions");
  const field = $("#rule-gift"), create = $('#section-actions [data-action="actions.create"]'); await page.press(create);
  check("a new rule is for any gift", field.value === "" && behind(field).textContent.trim() === "Any gift" && behind(field).querySelector(".fa-gifts") && behind(field).getAttribute("aria-label") === "Which gift: Any gift", behind(field).textContent);
  await page.press(behind(field)); check("the picker opens over the rule, with the gifts people know and those of this stream", page.shows("gift-modal") && page.shows("rule-modal") && $("#gift-title").textContent === "Which gift" && page.band(0).textContent.trim() === "Well known" && page.tile("Rose") && page.tile("Lion") && page.tile("Gift 7") && !page.tile("Gift 8"), page.band(0).textContent);
  check("any gift can be had again there", page.shows("gift-none") && $("#gift-none").textContent.trim() === "Any gift");
  await page.press(page.tile("Galaxy")); check("the rule has the gift, its button shows it and has the focus", field.value === "Galaxy" && behind(field).textContent.includes("1,000 coins") && page.document.activeElement === behind(field) && !page.shows("gift-modal") && page.shows("rule-modal"), [field.value, behind(field).textContent]);
  page.key("Escape"); await page.settle(); check("a gift that was chosen is not thrown away unasked", page.shows("confirm-modal") && page.shows("rule-modal")); await page.press($("#confirm-ok"));
  await page.press(create); check("the next rule starts with any gift", field.value === "" && behind(field).textContent.trim() === "Any gift", behind(field).textContent);
  await page.press(behind(field)); page.key("Escape"); await page.settle(); check("Escape closes the picker only, and nothing is chosen", !page.shows("gift-modal") && page.shows("rule-modal") && field.value === ""); page.key("Escape"); await page.settle(); check("then the rule, unasked", !page.shows("rule-modal") && !page.shows("confirm-modal") && !page.errors.length, page.errors);
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.tab("timer");
  const rows = () => page.document.querySelectorAll("#timer-gifts [data-gift-time]"), sent = () => page.posts("/api/timer/config").at(-1).gift_times, add = $('[data-action="timer.addGift"]'), first = rows().length;
  await page.press(add); check("the timer asks for the gift first, and there is no button for none", page.shows("gift-modal") && !page.shows("gift-none") && rows().length === first); await page.press(page.tile("Corgi"));
  check("the row is there and stored, with a minute and the focus on it", rows().length === first + 1 && sent().at(-1).gift === "Corgi" && sent().at(-1).seconds === 60 && page.document.activeElement.dataset.field === "seconds" && page.selected === page.document.activeElement && rows().at(-1).textContent.includes("299 coins"), sent());
  const stored = page.posts("/api/timer/config").length; page.document.activeElement.blur(); await page.press(add); await page.press(page.tile("Corgi")); check("a gift that is on the list is not added twice", rows().length === first + 1 && page.posts("/api/timer/config").length === stored && page.document.activeElement.closest("[data-gift-time]") === rows().at(-1));
  await page.press(add); page.key("Escape"); await page.settle(); check("closed without a gift, nothing is added", rows().length === first + 1);
  await page.press(rows().at(-1).querySelector(".gp-gift")); await page.press(page.tile("Swan")); check("another gift for a row is stored", sent().at(-1).gift === "Swan" && sent().length === first + 1 && !page.errors.length, sent());
  await page.press(add); await page.press(page.tile("Corgi")); const calls = page.posts("/api/timer/config").length; await page.press(rows().at(-1).querySelector(".gp-gift"));
  check("the gift of another row says what happens", page.tile("Swan").querySelector(".gp-used") && page.tile("Swan").getAttribute("title") === "Swan changes places with Corgi" && page.shows("gift-swaps"), page.tile("Swan").getAttribute("title"));
  await page.press(page.tile("Swan")); check("it changes places, no gift stands there twice", sent().at(-1).gift === "Swan" && sent().at(-2).gift === "Corgi" && rows().at(-2).textContent.includes("Corgi") && page.posts("/api/timer/config").length === calls + 1, sent());
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.tab("games");
  const left = $('#battle-form [name="left_gift"]'), right = $('#battle-form [name="right_gift"]'), before = left.value;
  check("both teams show their gift", before && behind(left).textContent.includes(before) && behind(right).textContent.includes(right.value), behind(left).textContent);
  await page.press(behind(left)); check("a team cannot be without one", !page.shows("gift-none")); await page.press(page.tile("Corgi")); check("the team has another gift", page.said.fields["/api/games"].games.battle.left_gift === "Corgi" && behind(left).textContent.includes("Corgi"));
  const other = right.value, stored = () => { const { left_gift, right_gift } = page.said.fields["/api/games"].games.battle; return [left_gift, right_gift].join(); }, shown = () => [left, right].map((field) => behind(field).textContent.includes(field.value) && field.value).join();
  await page.press(behind(left)); await page.press(page.tile(other)); check("the gift of the other team changes places", stored() === other + ",Corgi" && shown() === stored(), [stored(), shown()]);
  const answer = page.said.answer; page.said.answer = async (url, ...more) => url === "/api/games/battle/config" ? { success: false, error: "Not now." } : answer(url, ...more);
  await page.press(behind(right)); await page.press(page.tile(other)); check("if the server refuses, both teams show what they had", shown() === other + ",Corgi" && stored() === shown() && $("#toasts").textContent.includes("Not now."), [shown(), $("#toasts").textContent]);
  await page.press(behind(right)); await page.press(page.tile("Swan")); check("also when only one of them was to change", shown() === other + ",Corgi", shown());
});
await part(async () => {
  const page = await start("home"), { $ } = page; await page.tab("live"); if (!page.shows("live-test-panel")) await page.press($("#live-test"));
  await page.press(behind($("#sim-gift"))); await page.press(page.tile("Galaxy")); check("a test gift brings its price along", $("#sim-gift").value === "Galaxy" && Number($("#sim-diamonds").value) === 1000, $("#sim-diamonds").value);
  await page.tab("overlays"); const box = $('[data-overlay="giftcounter"]'), field = box.querySelector("[data-gift-field]"), link = () => box.querySelector("[data-url]").value;
  check("the Gift Counter counts all gifts", behind(field).textContent.trim() === "All gifts" && !link().includes("gift="), [behind(field).textContent, link()]);
  await page.press(behind(field)); await page.press(page.tile("Rose")); check("or one, and its link says which", link().includes("gift=Rose") && behind(field).textContent.includes("Rose"), link());
  await page.press(behind(field)); await page.press($("#gift-none")); check("and all of them again", field.value === "" && !link().includes("gift=") && !page.errors.length, [link(), page.errors]);
});
await part(async () => {
  const page = await start("home"), { $ } = page, answer = page.said.answer, told = { rules: 0, commands: 0, goals: 0, settings: 1, left_out: 0, look: [] };
  page.window.FormData = class { append() {} }; let left = 0; page.said.answer = async (url, ...more) => url === "/api/backup/import" ? { imported: { ...told, no_room: left } } : answer(url, ...more);
  const load = async () => { $('[data-submit="settings.importLoad"]').dispatchEvent(new page.window.Event("submit")); await page.settle(); }, said = () => $("#toasts").textContent; await load(); check("a setup file whose presets all have room says nothing of them", said().includes("Loaded: 0 rules") && !said().includes("left out"), said());
  left = 1; await load(); check("one that did not fit is named", said().includes("1 gift preset was left out: there can be up to 30."), said()); left = 3; await load(); check("and several", said().includes("3 gift presets were left out") && !page.errors.length, said());
});

console.log(failed ? failed + " failed" : "all fine");
process.exit(failed ? 1 : 0);
