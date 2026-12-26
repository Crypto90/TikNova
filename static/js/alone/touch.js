/* VacuumAdventure under the fingers: a stick below the left thumb and the button for the big moment below the right one.

   The game does not know that fingers steer it: they report what a controller would (pad.steer, pad.throttle, a press of "south"), so
   nothing in static/js/play3d.js or in a level is different. A finger beside them turns the camera, two of them bring it nearer; that the
   game can do by itself. Somebody who takes a controller sees none of this, until a finger touches the screen again.

     ALONE.touch(page, menu)      called by the start screen (menu.js) once there is something to steer; page as there
     touch.on                     the controls are what the player has in hand
   The stick is where the thumb comes down, anywhere on the lower left; while nobody touches it, it shows where that is. */
(function () {
  "use strict";
  const say = TN.say, el = TN.el, stage = document.getElementById("stage"), clamp = function (v) { return Math.max(-1, Math.min(1, v)); };
  const past = function (v, from, to, bend) { const far = Math.abs(v); return far < from ? 0 : Math.sign(v) * Math.pow(Math.min(1, (far - from) / (to - from)), bend || 1); };
  const DRAWN = {
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 5v14M15.500 5v14" fill="none" stroke="currentColor" stroke-width="3.400" stroke-linecap="round"/></svg>',
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.500h3.200L9 6h6l1.800 2.500H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.500a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13.400" r="3.300" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    breath: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h10.500a2.700 2.700 0 1 0-2.600-3.500M3 13h15a2.700 2.700 0 1 1-2.600 3.500M3 17h7.500a2 2 0 1 1-1.900 2.600" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  ALONE.touch = function (page, menu) {
    const root = el("div", "", ""), zone = el("div", "", ""), ring = el("div", "", ""), knob = el("i", "", ""), touch = { on: true }, held = { id: null, x: 0, y: 0, at: [0, 0] };
    root.id = "touch"; zone.id = "touch-zone"; ring.id = "touch-ring"; ring.appendChild(knob); zone.appendChild(ring);
    const button = function (id, drawn, word, run) {               // at once, not when the finger is lifted: this is steering, not a page
      const one = document.createElement("button"); one.type = "button"; one.id = "touch-" + id; one.tabIndex = -1; one.innerHTML = drawn; one.setAttribute("aria-label", word); root.appendChild(one);
      one.addEventListener("pointerdown", function (event) { event.preventDefault(); one.classList.add("down"); run(); });
      return one;
    };
    root.appendChild(zone);
    ["pointerup", "pointercancel"].forEach(function (name) { window.addEventListener(name, function () { root.querySelectorAll(".down").forEach(function (one) { one.classList.remove("down"); }); }, true); });      // wherever the finger is by then: the menu may lie over the button
    const press = function (name) { const pad = page.pad(); if (pad && pad.press) { pad.last = performance.now(); pad.press(name); } };
    const breath = button("breath", DRAWN.breath, document.getElementById("meter-word").textContent, function () { press("south"); });
    breath.appendChild(el("span", "", document.getElementById("meter-word").textContent));
    button("camera", DRAWN.camera, say("Another camera"), function () { press("west"); });
    button("pause", DRAWN.pause, say("Pause"), function () { menu.start(); });
    stage.appendChild(root);

    // ── The stick ──
    const reach = function () { return ring.offsetWidth / 2 || 60; };
    const show = function () { knob.style.transform = "translate(" + (held.x * 62).toFixed(1) + "%, " + (held.y * 62).toFixed(1) + "%)"; ring.classList.toggle("held", held.id !== null); };
    const let_go = function () { held.id = null; held.x = held.y = 0; ring.style.left = ring.style.top = ring.style.bottom = ""; show(); };
    zone.addEventListener("pointerdown", function (event) {
      if (held.id !== null) return;
      event.preventDefault(); held.id = event.pointerId; try { zone.setPointerCapture(event.pointerId); } catch (error) { /* it is gone again already */ }
      const box = zone.getBoundingClientRect(), far = reach(), x = Math.max(far, Math.min(box.width - far * 0.6, event.clientX - box.left)), y = Math.max(far * 0.6, Math.min(box.height - far, event.clientY - box.top));      // never so close to the edge that the thumb has no room to pull
      held.at = [box.left + x, box.top + y]; Object.assign(ring.style, { left: x - far + "px", top: y - far + "px", bottom: "auto" }); move(event);
    });
    function move(event) {
      if (event.pointerId !== held.id) return;
      const far = reach(); let x = (event.clientX - held.at[0]) / far, y = (event.clientY - held.at[1]) / far; const long = Math.hypot(x, y);
      if (long > 1) { x /= long; y /= long; }
      held.x = x; held.y = y; show();
    }
    zone.addEventListener("pointermove", move);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (name) { zone.addEventListener(name, function (event) { if (event.pointerId === held.id) let_go(); }); });
    window.addEventListener("blur", let_go);
    zone.addEventListener("contextmenu", function (event) { event.preventDefault(); });

    // ── What the game is told ──
    /** As a controller says it: the stick turns, and it drives; whoever only steers does not push it by accident. */
    const steer = function () { return past(held.x, 0.13, 0.94, 1.5); }, throttle = function () { return -past(held.y, 0.24, 0.8); };
    let mine = null;
    touch.join = function () {                                     // the page has a controller now, or an empty place for one: the fingers sit down there as well
      const pad = page.pad(); if (!pad || pad === mine) return;
      mine = pad; const was = { steer: pad.steer, throttle: pad.throttle, busy: pad.busy }, active = function () { return held.id !== null && !menu.open; };
      pad.steer = function () { return clamp(was.steer() + (active() ? steer() : 0)); };
      pad.throttle = function () { return clamp(was.throttle() + (active() ? throttle() : 0)); };
      pad.busy = function () { return was.busy() || active() && (steer() !== 0 || throttle() !== 0); };
      touch.guide();
    };
    /** Who plays: a controller that is touched hides them, a finger brings them back. */
    touch.guide = function () { const pad = page.pad(); touch.on = !(pad && pad.used && pad.pad); root.classList.toggle("away", !touch.on); if (!touch.on) let_go(); };
    touch.rest = let_go;
    return touch;
  };
})();
