/* Newer versions of the game on a phone, a tablet or a TV: what tiknova/updater.py does on a computer. The page "Updates" (updates.js) is the same
   one, and asks the same questions; phone.js brings them here.

     VERSIONS.open(info, way)    info: PHONE_INFO, with .releases (the feed, where packages lie, the page for people) and .package (the name of the file)
                                 way: { clock(), read(name), keep(name, text), ask(url), install(it), tell(state), installs }
                                 ask: a question to the internet, { status, text }. install: { url, size, sha256 }, resolves when the system has the
                                 package and asks the player. installs: whether this device can do that at all
       .now()                    how it stands, as updater.public() says it
       .check() · .install() · .config(auto)      resolve with { success, error }
       .part(percent) · .ended(why)               what the shell hears while it works: how much is there, and that it did not come to an update
       .look()                   now and then, if the player wants that

   Android puts a package in place only if it is signed with the key of the one that is there, and only when the player says yes. The page checks that the
   package comes from where the game is published, and the shell that it is the one GitHub names. */
(function () {
  "use strict";
  const EVERY = 6 * 3600, FIRST_START = "\n## Starting VacuumAdventure for the first time";      // from here on the page of a release speaks to new users (desktop/first-start.md)
  const ENDED = { declined: "The update was not installed. Your version keeps running.", other: "This copy of the game does not come from the download page, so your device did not take the update. Nothing was changed.",
    full: "There is not enough space on this device for the update.", failed: "Your device did not install the update. Try again, or use the download page." };
  const parsed = function (text) { try { return JSON.parse(text); } catch (error) { return null; } };
  /** "v2.1.0" as numbers. What comes before its release, as 2.1.0-rc1, sorts before it. */
  const parts = function (text) { const m = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(.*)$/.exec(String(text || "")); return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0), m[4].trim() ? 0 : 1] : [0, 0, 0, 0]; };
  const newer = function (one, other) { const a = parts(one), b = parts(other), n = a.findIndex(function (part, at) { return part !== b[at]; }); return n >= 0 && a[n] > b[n]; };

  window.VERSIONS = { newer: newer, open: function (info, way) {
    const kept = Object.assign({ auto_check: true, checked_at: 0, version: "" }, parsed(way.read("updates") || "")), fresh = !!kept.version && kept.version !== info.version && newer(info.version, kept.version);
    const state = { latest: "", available: false, notes: "", page: info.releases.page, error: "", stage: "idle", percent: 0, checked_at: 0 }; let found = null, last = 0;
    const keep = function () { way.keep("updates", JSON.stringify({ auto_check: kept.auto_check, checked_at: kept.checked_at, version: info.version })); };
    if (kept.version !== info.version) keep();
    const it = { now: function () { return Object.assign({ current: info.version, has_download: !!found, can_install: way.installs, reason: "", system: false, asks: way.installs, auto_check: kept.auto_check, just_updated: fresh }, state); } };
    const stand = function (what) { Object.assign(state, what); way.tell(it.now()); };
    const fine = function (error) { return { success: !error, error: error || "" }; };

    it.check = async function () {
      if (state.stage !== "idle") return fine();
      const next = { latest: "", available: false, notes: "", page: info.releases.page, error: "", checked_at: Math.floor(way.clock()) }; let package_ = null;
      try {
        const said = await way.ask(info.releases.feed), release = said.status === 200 && parsed(said.text);
        if (release && release.tag_name) {
          const file = (release.assets || []).find(function (one) { return one.name === info.package; }), sum = file && /^sha256:([0-9a-f]{64})$/.exec(String(file.digest || "").toLowerCase());
          Object.assign(next, { latest: String(release.tag_name).replace(/^v/i, ""), notes: ("\n" + String(release.body || "").replace(/\r/g, "")).split(FIRST_START)[0].trim().slice(0, 20000), available: newer(release.tag_name, info.version) });
          if (String(release.html_url || "").startsWith("https://github.com/")) next.page = release.html_url;
          if (file && sum && file.size > 0 && String(file.browser_download_url || "").startsWith(info.releases.packages)) package_ = { url: file.browser_download_url, size: file.size, sha256: sum[1] };
        } else if (said.status !== 404) throw new Error(String(said.status));      // 404: nothing has been published yet
      } catch (problem) { stand({ error: "The game could not look for updates. Is this device online?", checked_at: next.checked_at }); return fine(); }      // what an earlier look has found stays
      found = package_; kept.checked_at = next.checked_at; keep(); stand(next); return fine();
    };
    it.install = async function () {
      if (state.stage !== "idle") return fine();
      if (!found || !state.available || !way.installs) return fine("This release has no download for your system.");
      stand({ stage: "downloading", percent: 0, error: "" }); last = 0;
      try { await way.install(found); if (state.stage === "downloading") stand({ stage: "installing", percent: 100 }); }
      catch (problem) { stand({ stage: "idle", percent: 0, error: /damaged/.test(problem.message) ? "The downloaded update does not match its checksum, so it was thrown away. Try again." : /space/i.test(problem.message) ? ENDED.full : "The download did not finish. Check the internet connection and try again." }); }
      return fine();
    };
    it.part = function (percent) { if (state.stage === "downloading" && percent > last) { last = percent; stand({ percent: Math.min(100, percent) }); } };
    it.ended = function (why) { if (state.stage !== "idle") stand({ stage: "idle", percent: 0, error: ENDED[why] || ENDED.failed }); };
    it.config = function (auto) { kept.auto_check = !!auto; keep(); stand({}); return fine(); };
    it.look = function () { const at = way.clock(); return kept.auto_check && (at - kept.checked_at >= EVERY || at < kept.checked_at || !state.checked_at) ? it.check() : Promise.resolve(); };
    return it;
  } };
})();
