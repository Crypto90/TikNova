/* The card "Gifts" of the games the streamer plays (templates/dashboard/_gifts.html): presets that set every gift with one click, and under them
   what each effect costs. It stands on the pages of VacuumAdventure and Station Shine (worlds.js) and of Lamplighter (arcade.js); they hand it
   the settings of their game with TN.giftCard.fill. Which gift belongs where is worked out in static/js/gift_sets.js. */
"use strict";
(function () {
  const { $, $$, html, raw, setHTML, api, post, fmt } = TN;
  const GAMES = Object.keys(GIFT_SETS.GAMES);
  const configs = {}, tell = {}, painted = {}, last = {};      // per game: its settings, who hears about a change, what the card shows, and the preset that was pressed here
  let kept = { own: [], before: {} }, version = 0;             // the streamer's own presets and what each game had before one was pressed; how often a price or a picture has changed
  let together = true;                                            // "For all games". The server keeps it, because the phone goes by it (tiknova/giftsets.py)
  const card = function (game) { return $('[data-gift-card="' + game + '"]'); };
  const gameOf = function (element) { return element.closest("[data-gift-card]").dataset.giftCard; };
  const rowOf = function (game, step) { return $('[data-gift-effect="' + GIFT_SETS.GAMES[game][step] + '"]', card(game)); };
  const nameOf = function (game, step) { return $("[data-gift-name]", rowOf(game, step)).textContent; };
  const artOf = function (game, step) { return $("[data-gift-art]", rowOf(game, step)).dataset.giftArt; };
  const sets = function () { return GIFT_SETS.SETS.concat(kept.own); };
  const mine = function (id) { return kept.own.find(function (set) { return set.id === id; }); };
  /** What a game had before a preset was pressed, unless it has just that now. */
  const before = function (game) { const set = kept.before[game]; return set && !GIFT_SETS.same(game, set, GIFT_SETS.from(game, configs[game])) ? Object.assign({}, set, { id: "before" }) : null; };

  // ── What stands on the card ──
  const title = function (set) { return set.id === "before" ? TN.t("What you had before") : mine(set.id) ? set.name : TN.t(set.name); };
  function tile(game, set, chosen) {
    const own = !!mine(set.id), gifts = GIFT_SETS.steps(game).filter(function (step) { return set[step]; }).map(function (step) { return TN.gifts.find(set[step]); }).sort(function (a, b) { return a.coins - b.coins; });
    const shown = gifts.filter(function (_gift, n) { return n % 2 === 0 || n === gifts.length - 1; }), prices = gifts.map(function (gift) { return gift.coins; }).filter(Boolean), least = prices[0], most = prices[prices.length - 1];
    const line = own ? TN.t("Put together by you.") : set.id === "before" ? TN.t("Your own mixture, from before you pressed a preset.") : TN.t(set.text);
    return html`<div class="gp-set ${own ? "gp-mine" : ""}" data-id="${set.id}"><button type="button" class="gp-face" data-action="giftsets.choose" data-set="${set.id}" aria-pressed="${String(chosen)}">
      <span class="gp-name"><b data-notranslate>${title(set)}</b>${set.tag ? html`<span class="gp-tag" data-notranslate>${TN.t(set.tag)}</span>` : own ? html`<span class="gp-tag gp-own">Your own</span>` : ""}</span>
      <span class="gp-text" data-notranslate>${line}</span>
      <span class="gp-row">${shown.map(TN.gifts.picture)}</span>
      <span class="gp-range"><i class="fa-solid fa-coins"></i> <span data-notranslate>${!prices.length ? "–" : least === most ? fmt.num(least) : TN.t("{0} to {1}", [fmt.num(least), fmt.num(most)])}</span></span></button>${own ? html`<span class="gp-tools">
      <button type="button" class="tn-icon-btn" data-action="giftsets.rename" data-set="${set.id}" title="Rename" aria-label="Rename"><i class="fa-solid fa-pen"></i></button>
      <button type="button" class="tn-icon-btn" data-action="giftsets.remove" data-set="${set.id}" title="Delete" aria-label="Delete"><i class="fa-solid fa-trash"></i></button></span>` : ""}</div>`;
  }
  /** The line under the presets: which one was changed (its gifts, or how many likes it takes), or that the gifts are a mixture of the streamer's own, and what can be done about it. */
  function note(box, follows, likes, mixture) {
    const words = TN.t("{0} is changed.").split("{0}"), own = follows && mine(follows.set.id);
    box.classList.toggle("hidden", !(follows ? follows.changed.length || likes : mixture));
    setHTML(box, html`<span data-notranslate>${follows ? html`${words[0]}<b>${title(follows.set)}</b>${words[1]}` : TN.t("This is your own mixture.")}</span>${own ? html`
      <button type="button" class="tn-btn-primary tn-btn-sm" data-action="giftsets.keep" data-set="${own.id}"><i class="fa-solid fa-floppy-disk"></i> Save the change</button>` : ""}
      <button type="button" class="${own ? "tn-btn-ghost" : "tn-btn-primary"} tn-btn-sm" data-action="giftsets.save"><i class="fa-solid fa-floppy-disk"></i> Save as your own preset</button>${follows ? html`
      <button type="button" class="tn-btn-ghost tn-btn-sm" data-action="giftsets.choose" data-set="${follows.set.id}"><i class="fa-solid fa-rotate-left"></i> Undo the change</button>` : ""}`);
  }
  /** The row for likes: its buttons, and one more for a number that was typed in an earlier version. Lamplighter has no such row. */
  function likes(box, taps, changed) {
    const other = $("[data-other]", box), rare = !GIFT_SETS.TAPS.includes(taps);
    if (!other) return;
    other.parentElement.classList.toggle("changed", changed);
    other.classList.toggle("hidden", !rare);
    if (rare) { other.dataset.taps = taps; other.textContent = fmt.num(taps); }
    $$("[data-taps]", box).forEach(function (button) { button.setAttribute("aria-pressed", String(button === other ? rare : Number(button.dataset.taps) === taps)); });
  }
  /** What a gift that is not in the list does, with the prices of the gifts that are set. */
  function worth(box, game) {
    const helps = configs[game].others ? GIFT_SETS.worth(game, configs[game], TN.gifts.price) : [];
    box.classList.toggle("hidden", !helps.length);
    setHTML(box, html`<span data-notranslate>${TN.t("Any other gift:")}</span> ${helps.map(function (one, n) { return html`${n ? "\u00a0· " : ""}<span class="gp-help" data-notranslate><i class="fa-solid fa-coins text-amber-300"></i> ${TN.t("from {0}", [fmt.num(one.coins)])} <b>${nameOf(game, one.step)}</b></span>`; })} ${helps.length && helps[0].coins > 1 ? html`<span class="block">A cheaper gift sends a helper for a short while.</span>` : ""}`);
  }
  function paint(game) {
    const box = card(game), config = configs[game], now = GIFT_SETS.from(game, config), sign = JSON.stringify([now, config.others, kept, version, last[game]]);
    $("[data-gift-all]", box).checked = together;
    if (painted[game] === sign) return;                        // Lamplighter's page is told every two seconds: what has not changed stays as it is under the mouse
    painted[game] = sign;
    const follows = GIFT_SETS.current(game, config, sets(), last[game]), steps = GIFT_SETS.steps(game), more = !!follows && !!config.taps && config.taps !== follows.set.taps;      // likes that are off stay off with every preset, so that is no change
    setHTML($("[data-gift-sets]", box), html`${sets().concat(before(game) || []).map(function (set) { return tile(game, set, !!follows && follows.set === set); })}
      <div class="gp-set" data-id="new"><button type="button" class="gp-face gp-new" data-action="giftsets.save"><i class="fa-solid fa-plus"></i>Your own preset</button></div>`);
    note($("[data-gift-note]", box), follows, more, steps.some(function (step) { return now[step]; }));
    steps.forEach(function (step) {
      const button = $(".gp-gift", rowOf(game, step)), gift = TN.gifts.find(now[step]), name = nameOf(game, step);
      setHTML(button, TN.gifts.face(now[step], TN.t("No gift")));
      button.classList.toggle("changed", !!follows && follows.changed.includes(step));
      button.setAttribute("aria-label", !now[step] ? TN.t("{0}: no gift", [name]) : name + ": " + gift.name + (gift.coins ? ", " + TN.count(gift.coins, "{0} coin", "{0} coins") : ""));
    });
    likes(box, config.taps, more);
    $("[data-gift-others]", box).checked = !!config.others;
    worth($("[data-gift-worth]", box), game);
  }
  const paintAll = function () { GAMES.forEach(function (game) { if (configs[game]) paint(game); }); };

  // ── What the server keeps ──
  const keep = function (answer) { kept = { own: answer.own || [], before: answer.before || {} }; paintAll(); };
  const ask = async function (what) { keep(await post("/api/gifts/presets", what)); };
  const how = function (answer) { together = answer.all !== false; Object.assign(last, answer.pressed); paintAll(); };
  const share = async function (what) { how(await post("/api/gifts/choice", what)); };
  const read = function () {
    if (!Object.keys(tell).length) return;
    api("/api/gifts/presets", { quiet: true }).then(keep).catch(function () { /* TikNova's own presets are there without it */ });
    api("/api/gifts/choice", { quiet: true }).then(how).catch(function () { /* it counts for all games, as at first */ });
  };
  /** A preset was chosen on the phone, or the switch was moved in another window. */
  const chosen = async function (answer) {
    how(answer);
    for (const game of answer.games.filter(function (one) { return tell[one]; })) {
      const result = await api("/api/" + game, { quiet: true });
      configs[game] = result.config;
      tell[game](result);
    }
  };

  // ── Changing gifts ──
  let turn = Promise.resolve();
  /** One change after the other: the second of two quick clicks begins with what the first one has made of the gifts. */
  const inTurn = function (run) { turn = turn.then(run, run); return turn; };
  async function send(game, changes) {
    if (Object.keys(changes).length) {
      let result;
      try { result = await post("/api/" + game + "/config", changes); }
      catch (error) {                                          // the card shows how it is, or the next try would be refused as well
        await reread(game).then(function () { paint(game); }, function () { /* the server is away: the page says so */ });
        throw error;
      }
      configs[game] = result.config;
      if (tell[game]) tell[game](result);
    }
    paint(game);
  }
  const reread = async function (game) { configs[game] = (await api("/api/" + game, { quiet: true })).config; };
  /** The games a change is for, this one first, with their settings as they are now: another window may have changed them. */
  async function games(game) {
    const list = [game].concat(together ? GAMES.filter(function (other) { return other !== game; }) : []);
    for (const one of list) await reread(one);
    return list;
  }
  /** What a game has now, as a whole preset. What Lamplighter does not have (one step, and likes) comes from the preset it follows, or else from VacuumAdventure as it is set. */
  async function whole(game) {
    const follows = GIFT_SETS.current(game, configs[game], sets(), last[game]);
    if (!follows && game === "lamp") await reread("home");
    return GIFT_SETS.whole(game, configs[game], follows ? follows.set : GIFT_SETS.from("home", configs.home || {}), TN.gifts.price);
  }
  /** When the button that was pressed is gone with the change, the keyboard goes on at the preset that is lit, not at the top of the app. */
  function goOn(game) {
    const at = document.activeElement;
    if (at && at !== document.body && at.getClientRects().length) return;
    ($('.gp-face[aria-pressed="true"]', card(game)) || $(".gp-new", card(game))).focus({ preventScroll: true });
  }
  /** A preset for this game, or for all of them. A game that had a mixture of the streamer's own keeps it as "What you had before". */
  async function choose(game, id) {
    const all = await games(game), set = sets().find(function (one) { return one.id === id; });
    const plan = all.map(function (one) { return [one, id === "before" ? before(one) : set]; }).filter(function (one) { return one[1]; });      // every game gets back what it had itself
    for (const [one, wanted] of plan) {
      const now = GIFT_SETS.from(one, configs[one]), empty = GIFT_SETS.steps(one).every(function (step) { return !now[step]; });
      if (!empty && !sets().some(function (other) { return GIFT_SETS.same(one, other, now); })) await ask({ do: "before", game: one, preset: await whole(one) });
      last[one] = id;
      await send(one, GIFT_SETS.changes(one, wanted, configs[one]));
    }
    if (plan.length) await share({ id: id, games: plan.map(function (one) { return one[0]; }) });
    goOn(game);
  }
  /** Another gift for one effect. In the other games the same step gets it, and what changed places with it here changes places there, too. */
  async function exchange(game, step, gift) {
    const list = await games(game), changes = GIFT_SETS.changes(game, { [step]: gift }, configs[game]);
    await send(game, changes);
    for (const other of list.slice(1)) await send(other, GIFT_SETS.changes(other, GIFT_SETS.stepsOf(game, changes), configs[other]));
  }
  /** One setting besides the gifts, also in the other games that have it. */
  async function setting(game, name, value) {
    for (const one of await games(game)) if (configs[one][name] !== undefined) await send(one, { [name]: value });
  }
  const freeName = function () { for (let n = 1; ; n++) { const name = TN.t("My preset {0}", [n]); if (!kept.own.some(function (one) { return one.name === name; })) return name; } };

  TN.on("giftsets.choose", function (button, event) {
    if (event.detail > 1) return;                              // the second click of a double-click in the picker lands on the card
    const game = gameOf(button), id = button.dataset.set;
    return inTurn(function () { return choose(game, id); });
  });
  TN.on("giftsets.pick", async function (button) {
    const game = gameOf(button), row = button.closest("[data-gift-effect]"), step = GIFT_SETS.stepOf(game, row.dataset.giftEffect), now = GIFT_SETS.from(game, configs[game]);
    const used = GIFT_SETS.steps(game).filter(function (other) { return other !== step && now[other]; }).map(function (other) { return { gift: now[other], name: nameOf(game, other), art: artOf(game, other) }; });
    const gift = await TN.gifts.pick({ value: now[step], used: used, title: TN.t("Gift for: {0}", [nameOf(game, step)]), hint: $("[data-gift-what]", row).textContent, art: artOf(game, step),
      near: TN.gifts.price(GIFT_SETS.SETS[1][step]), none: TN.t("Switch effect off") });
    if (gift !== null && GIFT_SETS.key(gift) !== GIFT_SETS.key(now[step])) return inTurn(function () { return exchange(game, step, gift); });
  });
  TN.on("giftsets.taps", function (button) { const game = gameOf(button), taps = Number(button.dataset.taps); return inTurn(function () { return setting(game, "taps", taps); }); });
  TN.on("giftsets.others", function (input) { const game = gameOf(input), on = input.checked; return inTurn(function () { return setting(game, "others", on); }); });
  TN.on("giftsets.all", function (input) { return share({ all: input.checked }).finally(paintAll); });      // the cards of the other games have the same switch
  TN.on("giftsets.save", function (button, event) {
    if (event.detail > 1) return;
    const game = gameOf(button);
    return inTurn(async function () {
      const ids = kept.own.map(function (one) { return one.id; });
      await reread(game);
      await ask({ do: "save", preset: Object.assign(await whole(game), { name: freeName() }) });
      const made = kept.own.find(function (one) { return !ids.includes(one.id); });
      last[game] = made.id;                                    // it is lit from now on, also when its gifts are those of another preset
      paint(game);
      await share({ id: made.id, games: [game] });
      goOn(game);
      TN.toast(TN.t("Saved as “{0}”. The pen gives it another name.", [made.name]), "success");
    });
  });
  TN.on("giftsets.keep", function (button) {
    const game = gameOf(button), id = button.dataset.set;
    return inTurn(async function () {
      await reread(game);
      await ask({ do: "save", id: id, preset: Object.assign(await whole(game), { name: mine(id).name }) });
      goOn(game);
    });
  });
  TN.on("giftsets.rename", async function (button) {
    const id = button.dataset.set, name = await TN.prompt({ title: "Rename", label: "Name", value: mine(id).name });
    if (name && name.trim()) await ask({ do: "rename", id: id, name: name.trim() });
  });
  TN.on("giftsets.remove", async function (button) {
    const game = gameOf(button), id = button.dataset.set;
    if (!(await TN.confirm({ title: TN.t("Delete “{0}”?", [mine(id).name]), message: "The gifts in your games stay as they are." }))) return;
    await ask({ do: "remove", id: id });
    goOn(game);
  });

  TN.socket.on("gift_presets", keep);                          // changed here or in another window
  TN.socket.on("gift_choice", function (answer) { return inTurn(function () { return chosen(answer).catch(function () { /* the page of the game asks again when it is opened */ }); }); });
  TN.socket.on("setup_loaded", read);
  document.addEventListener("tn:back", read);
  TN.gifts.onChange(function () { version += 1; paintAll(); });
  TN.giftCard = {
    /** The page of a game hands over its settings, at first and whenever it hears of new ones. `changed(result)` gets the server's answer when the card has changed something. */
    fill(game, config, changed) {
      const first = !tell[game];
      configs[game] = config; tell[game] = changed;
      if (first) {
        $$("[data-gift-art]", card(game)).forEach(function (place) { setHTML(place, raw(ART.svg(place.dataset.giftArt, 34))); });      // our own drawings (static/js/art.js)
        TN.gifts.look();
        read();
      }
      paint(game);
    },
  };
})();
