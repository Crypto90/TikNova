/* The card "Preview" of the Live page, its two buttons in the head, and F9 (tiknova/preview.py).

   TikTok's own page and the phone preview of LIVE Studio are drawn by a window of ours that lies exactly over the dark place in the card. The page
   cannot see it and nothing of the page can lie over it. So the page only says where that place is, in shares of its own size, and says "nowhere" as
   soon as something of its own lies there: a dialog, a notice, a menu, or the edge while somebody scrolls. The pictures of OBS are a part of the page.
   What cannot work here (a browser instead of the app's window, a Mac, Linux) is said in the card and not offered in the head. */
"use strict";
(function () {
  const { $, $$, html, setHTML, api, post } = TN;
  const SHELL = new URLSearchParams(window.location.search).get("app") === "1";      // only app.py opens the page like this
  const LOOK = 150, AGAIN = 3000, INSET = 6;       // milliseconds between two looks at the place, and until it is said again; how far from the edge of the place is looked
  const SEEN = ["loading", "on", "still", "black"];      // what the window over the card may be there for
  const main = $(".lv-main"), page = $("#main-content");
  const cards = ["#pv-main", "#pv-wide"].map(function (name) { const node = $(name); return { node: node, pic: $(".pv-pic", node), foot: $(".pv-foot", node), more: $(".pv-more", node), painted: {} }; });
  let state = null, news = 0, front = false;       // what the server said last, how often it told of something, and whether the Live tab is open
  let helping = false;                             // the help for a picture that stands still or is black stands in its place

  const here = function () { return SHELL && state.native !== "system" && state.native !== "missing"; };      // can another window be shown here at all?
  const formOf = function () { return state.form === "both" && state.source !== "obs" ? "tall" : state.form; };      // only OBS has two pictures at once
  const kindOf = function (card) { return card === cards[1] || formOf() === "wide" ? "wide" : "tall"; };
  const cardOf = function (kind) { return cards.find(function (card, index) { return (index === 0 || formOf() === "both") && kindOf(card) === kind; }); };
  /** Only the window of the app can show the one of LIVE Studio. A browser tab beside it gets the pictures of OBS instead, which work there. */
  const offered = function (source) { return SHELL ? state.offers.includes(source) : source !== "studio" || state.source === "studio"; };
  /** Take over what the server answered, unless it told of something newer meanwhile. */
  function take(told, since) { if (told && since === news) { state = told; paint(); } }
  async function ask(address, data, options) {
    const since = news;
    let answer;
    try { answer = await api("/api/preview" + address, Object.assign({ method: "POST", body: data || {} }, options)); }
    catch (error) { if (error.data) take(error.data.preview, since); throw error; }
    take(answer.preview, since);
    return answer;
  }

  // ── What a card says ─────────────────────────────────────────────────────
  /** What there is to see: the word of the server, or one of ours where the window over the card cannot be. */
  function stateOf(kind) {
    const told = state.pictures[kind].state;
    if (state.source === "obs") return eyes[kind].url ? "on" : told === "on" ? "starting" : told;
    if (here() || told === "single" || told === "nouser") return told;
    return state.source === "viewers" ? "browser" : "elsewhere";
  }
  const PLACE = { tall: "fa-mobile-screen-button", wide: "fa-display" };      // the sign of the place while the picture lies over it, or is hidden for a moment
  const quiet = function (kind) { return html`<i class="fa-solid ${PLACE[kind]} pv-sign"></i>`; };
  const again = function () { return html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="preview.again"><i class="fa-solid fa-rotate-right"></i> Try again</button>`; };
  const browser = function () { return html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="preview.browser"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open my LIVE</button>`; };
  const goto = function (tab, label) { return html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="app.tab" data-goto="${tab}">${label}</button>`; };
  const says = function (content) { return html`<div class="pv-says"><i class="fa-solid fa-eye-slash"></i>${content}</div>`; };
  const cutOff = function (kind) { return cut && SEEN.includes(state.pictures[kind].state) ? html`<div class="pv-says"><p>The picture comes back when the whole card is in view.</p></div>` : quiet(kind); };
  const STAGE = {
    viewers: {
      nouser: function () { return says(html`<p>Tell TikNova your TikTok username first.</p>${goto("settings", TN.t("Open Settings"))}`); },
      offline: function () { return says(html`<p>You are not live right now. What your viewers see appears here as soon as TikNova is connected to your LIVE.</p>`); },
      waiting: function () { return says(html`<p>TikNova is not connected to your LIVE yet. What your viewers see appears here as soon as it is.</p>`); },
      loading: function (kind) { return cut ? cutOff(kind) : html`<div class="pv-says"><p>${TN.t("TikTok's page is loading…")}</p></div>`; },
      failed: function () { return says(html`<p>${TN.t("TikTok's page could not be loaded.")}</p>${again()}${browser()}`); },
      browser: function () { return says(html`<p>${TN.t("TikTok's page can be shown here only in TikNova's own window on Windows.")}</p><p>Your LIVE opens in the browser instead. Switch its sound off there, or your stream hears itself.</p>${browser()}`); },
      on: cutOff, still: cutOff, black: cutOff,
    },
    studio: {
      elsewhere: function () { return says(html`<p>${TN.t("This picture can be shown only in TikNova's own window.")}</p>`); },
      closed: function () { return says(html`<p>LIVE Studio is not running.</p><p>Start it. TikNova notices it by itself.</p>`); },
      missing: function () {
        if (state.match) return says(html`<p>During a match LIVE Studio probably does not show this preview.</p><button type="button" class="tn-btn-ghost tn-btn-sm" data-action="preview.source" data-source="viewers">What viewers see</button>`);
        return html`<div class="pv-says"><b>Open the phone preview in LIVE Studio</b><ol><li>Press “Mobile preview” in LIVE Studio.</li><li>Leave that window open and do not minimise it.</li><li>TikNova finds it by itself.</li></ol>${state.pictures[kindOf(cards[0])].refused ? again() : ""}${state.switch.can ? html`<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="preview.to"><i class="fa-solid fa-window-restore"></i> To LIVE Studio</button>` : ""}</div>`;
      },
      minimized: function () { return says(html`<p>The preview window of LIVE Studio is minimised. Open it again in the taskbar.</p>`); },
      failed: function () { return says(html`<p>Windows does not show this window here. Details are in the app log.</p>${again()}`); },
      on: cutOff, still: cutOff, black: cutOff,
    },
    obs: {
      password: function () { return says(html`<p>OBS refused the password.</p>${goto("integrations", TN.t("Open Integrations"))}`); },
      off: function () { return says(html`<p>OBS is not reachable.</p><p>Start OBS and switch its WebSocket server on. Everything about it is under Integrations.</p>${goto("integrations", TN.t("Open Integrations"))}`); },
      choose: function (kind) { return html`<div class="pv-says"><p>${kind === "tall" ? TN.t("Which scene in OBS is your tall picture?") : TN.t("Which scene in OBS is your wide picture?")}</p>${scenes(kind)}</div>`; },
      gone: function (kind) { return html`<div class="pv-says"><p>The scene you chose is no longer in OBS.</p>${scenes(kind)}</div>`; },
      on: function () { return html`<img class="pv-img" alt="">`; },
    },
  };
  const ANY = {
    out: function () { return says(html`<p>The preview is in a window of its own.</p><button type="button" class="tn-btn-ghost tn-btn-sm" data-action="preview.out">Bring it back here</button>`); },
    starting: function () { return html`<div class="pv-says"><p>One moment…</p></div>`; },
    stopped: function () { return says(html`<p>The preview has stopped. Details are in the app log.</p>${again()}`); },
  };
  const YET = ["loading", "missing", "choose", "starting"];      // no picture yet, but one is on its way or only waits for a choice
  /** The line below: green only for a picture that runs, amber for a doubt, grey for none. It is always one line: if it grew, the picture would get
      another size, its window would be taken away for a moment, and the doubt with it. */
  function footOf(name, kind) {
    const source = state.source;
    if (name === "on") {
      if (source === "viewers") return ["on", html`<span title="${TN.t("TikTok's own page of your LIVE, without sound. TikNova reads nothing from it.")}">Live, a few seconds later</span>`];
      if (source === "studio") return state.switch.minimized && state.program === "studio" ? ["doubt", html`<span>LIVE Studio is minimised</span>`] : [state.pictures[kind].sure ? "on" : "none", html`<span>Live from LIVE Studio</span>`];
      const fps = state.pictures[kind].fps;
      return ["on", fps && fps < 8 ? html`<span title="So many pictures a second reach this card. Your stream keeps its own pace.">${TN.t("Live from OBS, {0} fps", [TN.fmt.num(fps)])}</span>` : html`<span>Live from OBS</span>`];      // it is asked ten times a second at most (obs.Eye), so ten is as it should be
    }
    if (name === "still") return ["doubt", html`<span>The picture stands still</span>`];
    if (name === "black") return ["doubt", html`<span>The picture is black.</span>`];
    if (name === "minimized") return ["doubt", html`<span>No picture</span>`];
    if (name === "out") return ["none", html`<span>In a window of its own</span>`];
    if (YET.includes(name) && !(name === "missing" && state.match)) return ["none", html`<span>No picture yet</span>`];
    return ["none", html`<span>No picture</span>`];
  }
  const shown = function (name) { return ["on", "still", "black"].includes(name); };
  const sign = function (action, icon, words) { return html`<button type="button" class="pv-link" data-action="${action}" title="${words}" aria-label="${words}"><i class="fa-solid ${icon}"></i></button>`; };
  /** What may help when something is wrong with the picture of LIVE Studio. It stands in the place of the picture, which has the room for it. */
  function helpOf(name) {
    const lines = [];
    if (state.source !== "studio" || !shown(name)) return lines;
    if (state.switch.minimized && state.program === "studio") lines.push(html`<p>LIVE Studio is minimised. Its picture may stand still until you open it again.</p>`);
    if (name === "still") lines.push(html`<p>Is its window in LIVE Studio covered or minimised? Open it again and leave a piece of it in view.</p>`);
    if (name === "black") lines.push(html`<p>Is your stream not black? Then switch “Hide LIVE Studio from display capture” off in the settings of LIVE Studio, under System.</p>`);
    return lines;
  }
  /** What can be done about the picture, at the end of the line. */
  function signsOf(name, kind) {
    if (state.source === "obs") return name === "on" ? html`<button type="button" class="pv-link" data-action="preview.scenes" data-kind="${kind}" aria-expanded="${String(picking[kind])}" title="Choose another scene" aria-label="Choose another scene"><i class="fa-solid fa-clapperboard"></i></button>` : "";
    if (!shown(name)) return "";
    if (state.source === "viewers") return name === "on" ? "" : sign("preview.again", "fa-rotate-right", TN.t("Load the page again"));
    return html`${helpOf(name).length ? html`<button type="button" class="pv-link pv-help" data-action="preview.help" aria-expanded="${String(helping)}">What helps?</button>` : ""}${state.pictures[kind].sure && state.pictures[kind].others > 0 ? sign("preview.other", "fa-shuffle", TN.t("Show another window")) : ""}`;
  }
  /** Under the line: the question whether it is the right window of LIVE Studio, until it is answered, or the scenes of OBS. */
  function moreOf(name, kind) {
    if (state.source === "obs") return name === "on" && picking[kind] ? scenes(kind) : null;
    if (state.source !== "studio" || !shown(name) || state.pictures[kind].sure) return null;
    return html`<div class="pv-ask"><span>Is this your picture?</span><button type="button" class="pv-link" data-action="preview.right">Yes</button><button type="button" class="pv-link" data-action="preview.other">No</button></div>`;
  }

  // ── The scenes of OBS ────────────────────────────────────────────────────
  const picking = { tall: false, wide: false };    // somebody wants another scene although there is a picture
  let returning = "";                              // for which picture a scene was just chosen
  let choices = null, asking = false, needed = false;
  function scenes(kind) {
    const list = choices ? choices.choices : [], groups = [];
    list.forEach(function (one) {
      const label = one.group === "sources" ? TN.t("Sources") : one.group === "canvas" && one.canvas ? one.canvas : TN.t("Scenes"), last = groups[groups.length - 1];
      if (last && last.label === label) last.list.push(one); else groups.push({ label: label, list: [one] });
    });
    return html`<select class="tn-input pv-scenes" data-change="preview.scene" data-kind="${kind}" aria-label="Scene in OBS"><option value="" disabled selected>Choose a scene…</option>${choices && choices.natural === kind ? html`<option value="live">What is on stream</option>` : ""}${groups.map(function (group) {
      return html`<optgroup label="${group.label}">${group.list.map(function (one) { return html`<option value="${one.id}" data-notranslate>${one.name}</option>`; })}</optgroup>`;
    })}</select>`;
  }
  const choosing = function () { return Boolean(state && state.open && front && state.source === "obs" && ["tall", "wide"].some(function (kind) { return cardOf(kind) && (picking[kind] || ["choose", "gone"].includes(stateOf(kind))); })); };
  const want = function () { if (choosing() !== needed) { needed = !needed; if (needed) loadScenes(); } };
  async function loadScenes() {
    if (asking) return;
    asking = true;
    try { choices = await api("/api/preview/choices", { method: "POST", body: {}, quiet: true }); } catch (error) { choices = null; }      // OBS is away: its picture says so in a moment
    asking = false;
    if (state) paint();
  }

  // ── Painting: only what is different, or an open list would close ────────
  function put(card, part, value) {
    const next = value || html``;
    if (card.painted[part] === next.value) return;
    card.painted[part] = next.value;
    const at = document.activeElement, what = function (node) { return node.dataset.action || node.dataset.change; }, held = card[part].contains(at) ? what(at) : "";
    setHTML(card[part], next);
    if (held) {                                    // the keyboard was on something that is new now, or gone: it goes on there, or at the source
      const next = $$("[data-action], [data-change]", card[part]).find(function (node) { return what(node) === held; }) || $("#pv-source .active");
      if (next) next.focus({ preventScroll: true });
    }
  }
  function paint() {
    const open = Boolean(state && state.open), show = $("#pv-show"), to = $("#pv-to"), can = Boolean(state && SHELL && state.switch.can);
    main.classList.toggle("see", open);
    if (open) main.dataset.form = formOf();
    show.setAttribute("aria-pressed", String(open));
    $("i", show).className = "fa-solid " + (open ? "fa-eye text-cyan-300" : "fa-eye-slash text-gray-400");
    to.classList.toggle("hidden", !can);
    if (can) {
      const studio = state.program === "studio", key = Boolean(state.switch.key), words = studio ? TN.t("To LIVE Studio") : TN.t("To OBS");
      if ($(".lv-word", to).textContent !== words) { $(".lv-word", to).textContent = words; to.setAttribute("aria-label", words); }
      const about = studio ? (key ? TN.t("Bring LIVE Studio to the front. F9 brings you there and back.") : TN.t("Bring LIVE Studio to the front.")) : key ? TN.t("Bring OBS to the front. F9 brings you there and back.") : TN.t("Bring OBS to the front.");
      if (to.title !== about) to.title = about;
      $(".tn-key", to).classList.toggle("hidden", !key);
    }
    cards[0].node.classList.toggle("hidden", !open);
    cards[1].node.classList.toggle("hidden", !open || formOf() !== "both");
    if (open) {
      const press = function (button, on) { button.classList.toggle("active", on); button.setAttribute("aria-pressed", String(on)); };
      $$("#pv-source button").forEach(function (button) { button.classList.toggle("hidden", !offered(button.dataset.source)); press(button, button.dataset.source === state.source); });
      $$("#pv-form button").forEach(function (button) { press(button, button.dataset.form === formOf()); });
      const both = $("#pv-form [data-form='both']"), why = state.source === "obs" ? TN.t("Both") : state.source === "studio" ? TN.t("LIVE Studio shows one format at a time.") : TN.t("TikTok's page shows one picture at a time.");
      both.disabled = state.source !== "obs";
      if (both.title !== why) both.title = why;
      $(".tn-card-title i", cards[0].node).className = "fa-solid text-cyan-300 " + PLACE[kindOf(cards[0])];
      $("#pv-out").classList.toggle("hidden", state.source !== "obs" && (state.out || !here() || state.native !== "yes"));
      cards.forEach(function (card, index) { if (index === 0 || formOf() === "both") paintCard(card, kindOf(card)); });
    }
    size();
    want();
    follow();
    ["tall", "wide"].forEach(watch);
  }
  function paintCard(card, kind) {
    const name = stateOf(kind), stage = ANY[name] || STAGE[state.source][name] || ANY.starting, foot = footOf(name, kind), help = helpOf(name);      // a word of a newer server: something is under way
    if (!help.length) helping = false;
    const pictured = !helping && (state.source === "obs" && name === "on" || state.source !== "obs" && SEEN.includes(name));
    card.pic.className = "pv-pic " + kind + (pictured ? "" : " says");
    put(card, "pic", helping ? html`<div class="pv-says">${help}<button type="button" class="tn-btn-ghost tn-btn-sm" data-action="preview.help"><i class="fa-solid fa-eye"></i> Show the picture</button></div>` : stage(kind));
    if (state.source === "obs" && eyes[kind].url && name === "on") { const image = $("img", card.pic); if (image.getAttribute("src") !== eyes[kind].url) image.setAttribute("src", eyes[kind].url); }
    card.foot.dataset.dot = foot[0];
    put(card, "foot", html`${foot[1]}${signsOf(name, kind)}`);
    const line = $("span", card.foot), whole = line.textContent;
    if (!line.title) line.title = whole;           // in a narrow card its end is cut off
    put(card, "more", moreOf(name, kind));
    if (returning === kind && name === "on" && state.source === "obs") {      // a scene was chosen, and its picture is there: the keyboard goes back to where the list was opened
      returning = "";
      if ([document.body, $("#pv-source .active")].includes(document.activeElement)) $("[data-action]", card.foot).focus({ preventScroll: true });
    }
  }

  // ── How large everything is ──────────────────────────────────────────────
  /** The tall picture is as wide as the height of the page allows, and the wide one as high as it can be with some lines of the list below it.
      Where that would leave it tiny, it stands beside the list ("low", and "flat" for both pictures). On a large screen the tall one takes half of
      the room that is left over once the lists have what they have beside a picture of 326 dots; the wide one beside it needs more of it.
      In the control panel beside a game (cockpit.js) the page is only a part of the window: the player is always below, and input.css gives the columns.
      There the tall picture takes the height that is free, up to a third of the panel, as long as the chat keeps the room for its answer bar in one line. */
  function size() {
    const panel = document.body.classList.contains("cockpit"), music = $("#music"), bar = window.innerWidth >= 1440 && !panel || main.classList.contains("no-music") ? 0 : music.offsetHeight + 12, height = main.clientHeight - bar;
    if (!(height > 0)) return;                     // another tab is open
    const low = !panel && height < 560 && window.innerWidth >= 1000, flat = !panel && height < 430 && window.innerWidth >= 1180 && window.innerWidth < 1440, form = state ? formOf() : "tall", beside = low && form === "wide" || flat && form === "both";
    const wide = main.clientWidth, left = wide - (bar || main.classList.contains("no-music") ? 0 : music.offsetWidth + 12) - 24 - 696, most = panel ? Math.min(wide / 3, wide - 270 - 24 - 424) : 326 + Math.max(0, left - 326) * (form === "both" ? .25 : .5);
    main.classList.toggle("low", low);
    main.classList.toggle("flat", flat);
    main.style.setProperty("--tall", Math.round(Math.min(most, Math.max(window.innerWidth >= 1180 ? 254 : 226, (height - 122) * 9 / 16 + 26))) + "px");
    main.style.setProperty("--low", Math.round(Math.max(120, panel ? (height - 122) * .42 : height - (beside ? 122 : 384))) + "px");
  }
  /** The head stays one line: where the words of all buttons do not fit beside ours, the smaller ones show only their signs. */
  const head = $("#section-live .tn-head"), tools = head.lastElementChild;
  function fit() {
    head.classList.remove("tight");
    if (head.offsetHeight) head.classList.toggle("tight", tools.offsetHeight > 44 || tools.offsetTop > head.firstElementChild.offsetTop + head.firstElementChild.offsetHeight);
  }

  // ── Where the window over the card belongs ───────────────────────────────
  const sent = { place: "null", at: 0, rest: 0 };  // what the server was told last, and when
  let timer = null, seenAt = "", since = 0, cut = false;
  const over = function () { return Boolean(state && state.open && front && !helping && here() && state.source !== "obs" && SEEN.includes(state.pictures[kindOf(cards[0])].state)); };
  /** The place in shares of the page, or null while nothing may lie over it. */
  function place() {
    const pic = cards[0].pic, box = pic.getBoundingClientRect(), view = page.getBoundingClientRect(), now = performance.now(), spot = [box.left, box.top, box.width, box.height].map(function (value) { return Math.round(value * 10); }).join();
    if (spot !== seenAt) { seenAt = spot; since = now; }
    if (document.hidden || !box.width || !box.height) return null;
    const before = cut;
    cut = box.top < view.top - 0.5 || box.bottom > view.bottom + 0.5 || box.left < view.left - 0.5 || box.right > view.right + 0.5;
    if (cut !== before) paintCard(cards[0], kindOf(cards[0]));
    if (cut || now - since < LOOK - 20 || window.visualViewport && window.visualViewport.scale !== 1) return null;      // on its way to somewhere else, or drawn larger with two fingers: then the shares would be wrong
    const across = [box.left + INSET, (box.left + box.right) / 2, box.right - INSET], down = [box.top + INSET, (box.top + box.bottom) / 2, box.bottom - INSET];
    if (across.some(function (x) { return down.some(function (y) { const at = document.elementFromPoint(x, y); return !at || !pic.contains(at); }); })) return null;
    const lies = $$(".tn-toast").concat($("#gone")).some(function (node) { const one = node.getBoundingClientRect(); return one.width && one.left < box.right && one.right > box.left && one.top < box.bottom && one.bottom > box.top; });      // these let the mouse through, so the points above do not meet them
    if (lies) return null;
    return [box.left / window.innerWidth, box.top / window.innerHeight, box.width / window.innerWidth, box.height / window.innerHeight].map(function (share) { return Math.round(Math.min(1, Math.max(0, share)) * 1e6) / 1e6; });
  }
  function tell(where) {
    const text = JSON.stringify(where), now = performance.now();
    if (now < sent.rest || text === sent.place && (!where || now - sent.at < AGAIN)) return null;
    sent.place = text; sent.at = now;
    return api("/api/preview/place", { method: "POST", body: { at: Date.now(), place: where }, quiet: true }).catch(function () { sent.place = ""; sent.rest = performance.now() + 1000; });      // the app is away for a moment: said again
  }
  const look = function () { if (over()) tell(place()); };
  /** Look at the place as long as a window may lie over it, and take it back when not. What the program behind it has found out about the picture
      stays as it is meanwhile (windows/PreviewWindow.cs, Judge.Verdict). */
  function follow() {
    if (over()) { if (!timer) timer = setInterval(look, LOOK); look(); return; }
    clearInterval(timer); timer = null;
    cut = false; seenAt = "";
    if (sent.place !== "null") tell(null);
  }

  // ── The pictures of OBS ──────────────────────────────────────────────────
  const eyes = { tall: { url: "", busy: false, timer: null, round: 0 }, wide: { url: "", busy: false, timer: null, round: 0 } };
  const looks = function (kind) { return Boolean(state && state.open && front && state.source === "obs" && cardOf(kind)); };
  function drop(kind) { const eye = eyes[kind]; eye.round++; if (eye.url) { URL.revokeObjectURL(eye.url); eye.url = ""; } }      // an old picture never stays
  /** Ask for pictures as long as somebody can see them: the next question only after the last answer, and when the server says. */
  function watch(kind) {
    const eye = eyes[kind];
    if (looks(kind)) { if (!eye.busy && !eye.timer) ahead(kind); return; }
    clearTimeout(eye.timer); eye.timer = null;
    drop(kind);
  }
  async function ahead(kind) {
    const eye = eyes[kind], round = eye.round, box = cardOf(kind).pic.getBoundingClientRect(), view = page.getBoundingClientRect();
    let wait = 500;
    if (!document.hidden && box.bottom > view.top && box.top < view.bottom) {
      eye.busy = true;
      wait = await picture(kind, round, Math.round(box.width * (window.devicePixelRatio || 1)));
      eye.busy = false;
    }
    eye.timer = setTimeout(function () { eye.timer = null; watch(kind); }, Math.min(10000, Math.max(50, Number(wait) || 1000)));
    if (looks(kind)) paintCard(cardOf(kind), kind);
    want();                                        // the picture went, and its scene has to be chosen anew
  }
  /** One picture. Returns the milliseconds until the next question. */
  async function picture(kind, round, width) {
    const eye = eyes[kind];
    try {
      const answer = await fetch("/api/preview/picture", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: kind, width: Math.max(1, width) }), cache: "no-store" });
      if (answer.ok && (answer.headers.get("Content-Type") || "").startsWith("image/")) {
        const url = URL.createObjectURL(await answer.blob());
        if (round !== eye.round || !looks(kind)) { URL.revokeObjectURL(url); return 50; }      // another scene or source was chosen meanwhile
        const before = eye.url;
        eye.url = url;
        if (before) URL.revokeObjectURL(before);
        return answer.headers.get("X-Wait");
      }
      const told = await answer.json();
      if (round === eye.round) drop(kind);
      return told.wait;
    } catch (error) { drop(kind); return 1000; }      // the app is away
  }

  // ── The switch ───────────────────────────────────────────────────────────
  let switching = false;
  const STAYED = "Windows does not let TikNova come to the front. Click it in the taskbar.", WENT = {
    studio: { stayed: STAYED, refused: "Windows does not let TikNova bring LIVE Studio to the front. Click it in the taskbar.", gone: "LIVE Studio is not running.", minimized: "LIVE Studio is minimised, and Windows does not let TikNova open it. Click it in the taskbar." },
    obs: { stayed: STAYED, refused: "Windows does not let TikNova bring OBS to the front. Click it in the taskbar.", gone: "OBS is not running.", minimized: "OBS is minimised, and Windows does not let TikNova open it. Click it in the taskbar." },
  };
  async function go(to) {
    if (switching) return;
    switching = true;
    try {
      const program = state.program, answer = await ask("/switch", { to: to }), why = WENT[program][answer.went];
      if (why) TN.toast(why, "error");
    } finally { switching = false; }
  }
  document.addEventListener("keydown", function (event) {      // while LIVE Studio or OBS is in front the program in windows/PreviewWindow.cs hears it. Also over a dialog: nothing in it is touched
    if (event.key !== "F9" || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || !SHELL || !state || !state.switch.can || !state.switch.key) return;
    event.preventDefault();
    if (!event.repeat) go("").catch(function () {});             // the reason was shown
  });

  TN.on("preview.to", function () { return go("program"); });
  TN.on("preview.show", async function () {
    const open = !(state && state.open);
    await ask("", { open: open });
    if (!open) $("#pv-show").focus();                            // the cross is gone, and with it the place of the keyboard
  });
  const changed = function () { helping = false; returning = ""; ["tall", "wide"].forEach(function (kind) { picking[kind] = false; drop(kind); }); };
  TN.on("preview.source", function (button) { changed(); return ask("", { source: button.dataset.source }); });
  TN.on("preview.form", function (button) { return ask("", { form: button.dataset.form }); });
  TN.on("preview.out", async function () {
    if (state.source !== "obs") { await ask("/out", { out: !state.out }); return; }
    await ask("/out", { out: true, kind: kindOf(cards[0]) });
    TN.toast("OBS has opened a window with this picture. You close it there.", "success", 5000);
  });
  TN.on("preview.right", async function () { await ask("/window", { right: true }); $("#pv-source .active").focus({ preventScroll: true }); });      // the question goes
  TN.on("preview.other", function () { return ask("/window", { right: false }); });
  TN.on("preview.help", function () {
    helping = !helping;
    paint();
    const button = $(helping ? "[data-action='preview.help']" : ".pv-help", helping ? cards[0].pic : cards[0].foot);
    if (button) button.focus({ preventScroll: true });
  });
  TN.on("preview.again", function () { return ask("/again"); });
  TN.on("preview.browser", function () { return post("/api/preview/browser"); });
  TN.on("preview.scenes", function (button) {
    const kind = button.dataset.kind;
    picking[kind] = !picking[kind];
    paint();
    if (picking[kind]) $("select", cardOf(kind).more).focus({ preventScroll: true });
  });
  TN.on("preview.scene", async function (select) {
    const kind = select.dataset.kind;
    await ask("", { ["obs_" + kind]: select.value === "live" ? "" : select.value });
    picking[kind] = false;
    returning = kind;
    drop(kind);
    paint();
  });

  // ── When to look ─────────────────────────────────────────────────────────
  /** How it is now. The app's window first says that nothing is to be seen: with that the server begins to look for LIVE Studio and OBS. */
  async function load() {
    if (SHELL) { sent.place = ""; sent.rest = 0; await tell(null); }
    const before = news, answer = await api("/api/preview", { quiet: true });
    take(answer.preview, before);
  }
  TN.socket.on("preview", function (told) { news++; state = told; paint(); });
  document.addEventListener("tn:tab", function (event) { front = event.detail.id === "live"; if (state) { size(); paint(); } });
  document.addEventListener("tn:back", function () { load().catch(function () {}); });      // the app was away, or is another one now
  document.addEventListener("tn:dialog", look);                  // at once: a window must not lie over a question
  document.addEventListener("visibilitychange", look);
  page.addEventListener("scroll", look);
  window.addEventListener("resize", function () { size(); look(); });
  window.addEventListener("focus", function () { if (choosing() && !(document.activeElement && document.activeElement.matches(".pv-scenes"))) loadScenes(); });      // back from OBS, perhaps with a new scene
  const sizes = new ResizeObserver(size);
  sizes.observe(main); sizes.observe($("#music"));               // the bar with the music comes and goes, and grows
  const words = new ResizeObserver(fit);
  [head, tools, $("#live-clocks")].forEach(function (node) { words.observe(node); });
  load().catch(function () {});                                  // an app that is only starting says so itself
})();
