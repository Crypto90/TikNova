/* The page "Updates" of the start screen: which version this is, whether there is a newer one, and the button that installs it. All of that is
   done by the program (tiknova/updater.py); this only shows where it stands. Afterwards the program ends and starts again as the new version.

     ALONE.updates.make(kit)     builds the page out of the parts of menu.js
     ALONE.updates.said()        how it stands in a few words, for the line that leads here
     ALONE.updates.corner()      what the start screen shows in its corner: a newer version, or that this is one. "" is the usual case
     ALONE.updates.looks()       what the page is made of, to tell whether it has to be drawn anew
     ALONE.updates.changed       menu.js puts a function here: something is different now

   On a phone, a tablet or a TV the page answers itself (versions.js, by way of phone.js), and the system asks whether the package may be put in place. */
(function () {
  "use strict";
  const say = TN.say, updates = ALONE.updates = { changed: null }, POST = { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };
  let now = null, fresh = false;
  const told = function (answer) { const next = answer && (answer.update || answer); if (!next || !next.current) return; now = next; fresh = fresh || !!next.just_updated; if (updates.changed) updates.changed(); };
  const answered = function (asked) { return asked.then(function (answer) { return answer.json(); }).catch(function () { return null; /* the program is between its two versions */ }); };
  TN.on("update_status", told);
  answered(fetch("/api/update")).then(told);

  const STAGES = { downloading: say("Downloading"), checking: say("Checking the download"), installing: say("Installing"), testing: say("Trying out the new version"), restarting: say("Restarting TikNova") };
  // Only this game comes as a package that the system installs, so TikNova has no sentences for these.
  const SYSTEM = {
    "system:none": say("Your system installed this game as a package, and nothing here can ask for your password. Get the new package from the download page and open it like the first one."),
    "system:denied": say("Your system did not get your password, so nothing was changed. Try again and enter it when a window asks for it."),
    "system:failed": say("The package manager of your system did not install the update. Details are in the app log."),
  };
  // And these are of versions.js.
  const PACKAGE = {
    "The game could not look for updates. Is this device online?": say("The game could not look for updates. Is this device online?"),
    "The update was not installed. Your version keeps running.": say("The update was not installed. Your version keeps running."),
    "This copy of the game does not come from the download page, so your device did not take the update. Nothing was changed.": say("This copy of the game does not come from the download page, so your device did not take the update. Nothing was changed."),
    "There is not enough space on this device for the update.": say("There is not enough space on this device for the update."),
    "Your device did not install the update. Try again, or use the download page.": say("Your device did not install the update. Try again, or use the download page."),
  };
  const mine = function (text) { return text.replace(/TikNova/g, "VacuumAdventure"); };
  /** A sentence of the program. In two of them something stands in brackets that only the program knows, and the catalogue has a gap there. */
  const sentence = function (text) {
    if (SYSTEM[text] || PACKAGE[text]) return SYSTEM[text] || PACKAGE[text];
    const words = window.TN_I18N || {}, inner = /\(([^()]*)\)/.exec(text), gap = inner && text.replace(inner[0], "({0})");
    return gap && !(text in words) && gap in words ? mine(say(gap)).replace("{0}", inner[1]) : mine(say(text));
  };
  const busy = function () { return !!now && now.stage in STAGES; };
  const installs = function () { return now.can_install && now.has_download; };

  updates.said = function () { return !now ? "" : busy() ? mine(STAGES[now.stage]) + "…" : now.available ? say("Version {0} is available", [now.latest]) : now.current; };
  updates.corner = function () { return !now ? "" : busy() || now.available ? updates.said() : fresh ? mine(say("TikNova was updated to version {0}.", [now.current])) : ""; };
  updates.note = function () { return now ? say("You have version {0}.", [now.current]) : ""; };
  updates.looks = function () { return now && [now.stage, now.available, now.has_download, now.latest, now.error, now.reason, now.notes, now.checked_at > 0]; };
  updates.first = function () { return !now || busy() ? "auto" : !now.available ? "check" : installs() ? "install" : "download"; };

  /** What is new, as it is written for the page of a release: headings, points, **bold** words and links, of which only the words are shown here. */
  const written = function (el, text) {
    const whole = el("div", "news", "");
    text.split("\n").forEach(function (line) {
      const words = line.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`/g, "").trim();
      if (!words) return;
      const heading = /^#+\s+(.*)/.exec(words) || /^\*\*([^*]+)\*\*$/.exec(words), point = /^[-*]\s+(.*)/.exec(words), row = el(heading ? "h4" : "p", point ? "point" : "", "");
      (heading || point || [0, words])[1].split("**").forEach(function (part, at) { if (part) row.appendChild(at % 2 ? el("b", "", part) : el("span", "", part)); });
      whole.appendChild(row);
    });
    return whole;
  };

  updates.make = function (kit) {
    if (!now) return;
    const el = kit.el, side = el("div", "update", ""), what = el("div", "", "");
    const act = function (address) { return answered(address).then(function (answer) { told(answer); if (answer && !answer.success && answer.error) kit.news(sentence(answer.error), true); }); };
    if (busy()) {
      const word = el("b", "", ""), bar = el("i", "bar", ""), line = el("p", "stage", ""); line.append(word, bar); what.appendChild(line);
      kit.update(function () { if (!busy()) return; const part = now.stage === "downloading" ? now.percent : 100; word.textContent = mine(STAGES[now.stage]) + (now.stage === "downloading" ? " " + now.percent + " %" : "…"); bar.style.setProperty("--part", part / 100); });
      what.appendChild(el("p", "remark", now.asks ? say("The game closes for that. Open it again afterwards: your round is kept.") : say("The game closes for a moment and opens again by itself. Your round is kept.")));
    } else if (now.available) {
      if (installs()) { const go = kit.wide("install", say("Update and restart"), now.system ? say("Your system will ask for your password.") : now.asks ? say("Your device asks you first whether it may do that.") : say("Version {0} is available", [now.latest]), null, "", function () { act(fetch("/api/update/install", POST)); }); go.classList.add("first"); what.appendChild(go); }
      else what.append(el("p", "remark", sentence(now.reason || "This release has no download for your system.")), kit.wide("download", say("Download page"), "", null, "", function () { kit.visit("update", ""); }));
      if (now.error) what.appendChild(el("p", "remark how", sentence(now.error)));
    } else {
      what.append(el("p", "how", now.error ? sentence(now.error) : now.checked_at ? say("You have the newest version") : say("Not checked yet")),
        kit.wide("check", say("Check now"), "", null, "", function () { kit.news(say("One moment…")); act(fetch("/api/update/check", POST)).then(function () { kit.news(""); }); }));
    }
    what.appendChild(kit.box("", [kit.flip({ key: "auto", word: say("Look for updates by itself"), on: function () { return now.auto_check; }, set: function (on) { answered(fetch("/api/update/config", Object.assign({}, POST, { body: JSON.stringify({ auto_check: on }) }))).then(told); } })]));
    what.appendChild(el("p", "remark", say("Living room, garden and Station Shine come with the game. Levels you bought are kept up to date by themselves.")));
    side.appendChild(what);
    const about = now.notes && (now.available || now.latest === now.current) ? now.notes : now.available ? say("No notes were published for this version.") : "";
    if (about) { const news = el("div", "box", ""); news.append(el("h3", "", say("What is new")), written(el, about)); side.appendChild(news); }
    kit.body.appendChild(side);
  };
})();
