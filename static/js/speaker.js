/* What plays sounds and speech, in the Alerts overlay and in the dashboard: one clip after another, never two at once.
   A sound goes before the speech that waits, so a gift is heard with its picture however much chat there is to read.

   const speaker = makeSpeaker();
   speaker.sound({ url, volume, times });  speaker.speech({ url, volume });     times: once for every gift of a combo, one start over the other
   speaker.control("skip")    ends what plays now
   speaker.control("clear")   ends the speech that plays and forgets the speech that waits; sounds still play
   speaker.leave()            gives what waits to whoever plays from now on
   speaker.forget({ ids, usernames })    the same for the speech that reads one of these chat messages or comes from one of these viewers

   makeSpeaker(refused): refused() is called when the browser does not let the page play, because nobody has clicked in it yet. */
(function () {
  "use strict";
  const MOST = 40;               // clips that wait
  const LONGEST = 15000;         // then a sound that starts for every gift of a combo has started often enough
  const STUCK = 10000;           // a clip that does not move on for this long is given up, so it cannot hold up the others

  window.makeSpeaker = function (refused) {
    const sounds = [], speech = [];
    let running = null;
    function next() {
      if (running) return;
      const spoken = !sounds.length, item = spoken ? speech.shift() : sounds.shift();
      if (!item) return;
      const clip = { spoken: spoken, item: item, end: end }, enough = Date.now() + LONGEST, started = [];
      let watch = 0, again = 0;
      running = clip;
      function end() {
        if (running !== clip) return;                 // a file that is missing reports it twice
        running = null;
        clearTimeout(watch); clearTimeout(again);
        started.forEach(function (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); });      // one that still loads is not waited for
        next();
      }
      function alive() { clearTimeout(watch); if (running === clip) watch = setTimeout(end, STUCK); }
      function start(times) {
        const audio = new Audio(item.url);
        started.push(audio);
        audio.volume = Math.min(1, Math.max(0, item.volume === undefined ? 1 : item.volume));
        if (times > 1 && Date.now() < enough) audio.addEventListener("loadedmetadata", function () { again = setTimeout(start, Math.max(140, Math.min(audio.duration || 0, 6) * 170), times - 1); });
        else audio.addEventListener("ended", end);
        audio.addEventListener("error", end);
        ["playing", "timeupdate"].forEach(function (name) { audio.addEventListener(name, alive); });
        audio.play().catch(function (error) {
          if (refused && running === clip && error && error.name === "NotAllowedError") refused();
          end();
        });
      }
      alive();
      start(item.times || 1);
    }
    function add(list, item) {
      if (!item || !item.url) return;
      list.push(item);
      if (sounds.length + speech.length > MOST) (speech.length ? speech : sounds).shift();      // the oldest speech makes room
      next();
    }
    return {
      sound(item) { add(sounds, item); },
      speech(item) { add(speech, item); },
      control(what) {
        if (what === "clear") speech.length = 0;
        if (running && (what === "skip" || running.spoken)) running.end();
      },
      /** Another page is heard from now on. What plays is played to its end; what waits is handed over, as [event, clip]. */
      leave() {
        return sounds.splice(0).map(function (item) { return ["play_sound", item]; }).concat(speech.splice(0).map(function (item) { return ["play_tts", item]; }));
      },
      forget(gone) {
        const theirs = function (item) { return gone.ids.includes(item.id) || gone.usernames.includes(item.username); };
        speech.splice(0, speech.length, ...speech.filter(function (item) { return !theirs(item); }));
        if (running && running.spoken && theirs(running.item)) running.end();
      },
    };
  };
})();
