/* What the overlays "Next Songs" and "Song Request Answers" share: the look, the picture of a song and the place of the card in the
   source. The looks are in static/css/songlooks.css and static/js/songlooks.js. No words are made here: scripts/i18n_build.py reads the
   pages only. */
(function () {
  "use strict";
  const WIDTH = 460, LEAST = 260;                              // a card in its own pixels, and how narrow it may get before it is made smaller instead
  const SONGS = {
    /** The scale the card is drawn at. */
    scale: 1,
    /** The look that is worn, and whether it is a design with a card of its own. */
    look: "", design: false,
    /** The look the server names: that of the player, or the one that was chosen for this overlay. A link may have its own (?look=).
        Answers whether it is another one than before. */
    wear(look) {
      SONGS.look = TN.param("look", look || "modern");
      SONGS.design = SONGLOOK.has(SONGS.look);
      return SONGLOOK.wear(document.body, SONGS.look);
    },
    /** The picture of a song. Without one, or if it does not load, our drawing of a note. */
    cover(url, size) {
      const node = TN.el("div", "songcover"), frame = TN.el("span", "frame");
      const own = function () { frame.replaceChildren(TN.art("note", size || 28)); };
      node.appendChild(frame);
      if (!url) { own(); return node; }
      const img = document.createElement("img");
      img.alt = "";
      img.addEventListener("error", own);
      img.src = url;
      frame.appendChild(img);
      return node;
    },
    /** 200 -> "3:20", 3700 -> "1:01:40" */
    time(seconds) {
      const two = function (n) { return String(n).padStart(2, "0"); }, h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60);
      return (h ? h + ":" + two(m) : m) + ":" + two(Math.floor(seconds % 60));
    },
    /** Puts the card into its place and answers how high it may get, in its own pixels. A source that is a whole upright picture for
        TikTok keeps clear of what phones cut off at the sides and at the top, and of the chat at the foot. The preview in the dashboard
        is lower than the source will be (its recommended height is the last value) and shows the card smaller. */
    place(stage, size, low, height) {
      const wide = window.innerWidth, high = window.innerHeight, phone = wide >= 600 && high >= wide * 1.5;
      const side = phone ? wide * 0.14 : 16, top = phone ? high * 0.13 : 16, foot = phone ? high * 0.3 : 16, room = Math.max(80, wide - 2 * side);
      let scale = (phone ? room / WIDTH : 1) * (TN.preview ? Math.min(1, Math.max(0.6, high / height)) : 1) * size / 100;
      if (room / scale < LEAST) scale = room / LEAST;
      const width = Math.min(WIDTH, room / scale);
      SONGS.scale = scale;
      stage.classList.toggle("low", Boolean(low));
      stage.style.width = width + "px";
      stage.style.left = (phone ? (wide - width * scale) / 2 : side) + "px";
      stage.style.top = low ? "auto" : top + "px";
      stage.style.bottom = low ? foot + "px" : "auto";
      stage.style.transform = "scale(" + scale + ")";
      return (high - top - foot) / scale;
    },
    /** Songs and people that do not exist, for the preview and the test button. */
    samples: [["Midnight Drive", "Neon Harbor", "luna", 214], ["Paper Lanterns", "June & the Tide", "max", 187], ["Golden Hour", "Atlas Avenue", "mia", 241], ["Eight Bit Heart", "Pixel Choir", "pixel_pete", 168],
      ["Rain on Glass", "Kumo", "yuki", 203], ["Northern Lights", "Fjordlys", "jonas", 226], ["Desert Radio", "Oasis FM", "amira", 195], ["Slow Sunday", "The Hammocks", "sunny", 252]].map(function (one, index) {
      return { id: "sample " + index, title: one[0], artist: one[1], requester: one[2], cover: "", duration: one[3] };
    }),
  };
  window.SONGS = SONGS;
})();
