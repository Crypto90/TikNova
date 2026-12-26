/* The Companion, area Music: what the Spotify app plays next, and the streamer's own playlists. Each is a sheet that asks Spotify
   once, when it is opened. An answer takes seconds, starts a program on the computer (tiknova/spotify.py) and is given 30 times a
   minute at most (tiknova/companion.py), so nothing here asks by itself. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el;

  /** A sheet with a list from Spotify. rows(answer) returns what is in it, none is said when that is nothing. */
  async function sheet(title, url, rows, none) {
    const box = CP.box("songs", CP.waits());
    let working = false;
    CP.sheet(title, [box]);
    /** A whole row to press, one at a time: Spotify is led there step by step. */
    function press(node, label, address, fields) {
      node.type = "button";
      node.classList.add("press");
      node.setAttribute("aria-label", label);
      node.append(CP.sign("play", 22));
      CP.press(node, CP.slowly(async function () {
        if (working) return null;
        working = true;
        try {
          const result = await CP.post(address, fields);
          if (result.success !== false && box.isConnected) CP.unsheet();
          return result;
        } finally { working = false; }
      }));
      return node;
    }
    const data = await CP.get(url);
    const nodes = data.success === false ? [CP.nothing(say(data.error || "That did not work."))] : rows(data, press);
    box.replaceChildren(...(nodes.length ? nodes : [CP.nothing(none)]));      // the box is its own: another sheet may be open by now
  }

  CP.spotifyNext = function () {
    return sheet(say("Up next"), "/api/spotify/browse", function (data, press) {
      return (data.queue || []).map(function (song, index) {
        return press(CP.song(song, CP.byWhom(song), [], "button"), say("Play now") + ", " + song.title, "/api/spotify/jump", { value: song.video_id || song.uri, place: index });
      });
    }, say("Nothing is waiting in Spotify."));
  };
  CP.spotifyLists = function () {
    return sheet(say("Playlists"), "/api/spotify/browse?what=playlists", function (data, press) {
      return (data.playlists || []).map(function (list) {
        const name = list.title || "–", words = CP.box("words", el("b", "", name)), node = el("button", "song");
        words.dir = "auto";
        node.append(words);
        return press(node, say("Play") + ", " + name, "/api/spotify/start", { value: list.uri });
      });
    }, say("No playlists found."));
  };
})();
