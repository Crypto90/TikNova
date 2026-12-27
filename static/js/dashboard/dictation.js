/* The microphone button beside a text field: hold it, speak, let go, and the words stand in the field.
   A button says with data-mic which field it writes into, looked for in its own answer bar first. The sound goes to TikNova on
   this computer and nowhere else (tiknova/dictation.py); the first time, the speech model has to be downloaded. */
"use strict";
(function () {
  const { $, $$, api, post } = TN;
  const RATE = 16000, SHORTEST = 300;                                  // sounds a second for the model; milliseconds
  const PRESS_KEYS = [" ", "Enter"];
  let status = null, now = null;                                       // now: the recording that runs, or that is being written down

  const fieldOf = function (button) { const bar = button.closest("[data-answer-bar]"); return $(button.dataset.mic, bar || document); };
  /** The language that is spoken: that of a list beside the field ("auto": it is found out), or (empty) the streamer's own. */
  function languageOf(button) { const list = button.dataset.micLanguage && $(button.dataset.micLanguage); return list ? list.value : ""; }

  // ── The button ───────────────────────────────────────────────────────────
  const ICONS = { idle: "fa-microphone", on: "fa-microphone", busy: "fa-spinner fa-spin" };
  function paint(button, state) {
    button.classList.toggle("is-on", state === "on");
    button.setAttribute("aria-pressed", String(state === "on"));
    button.setAttribute("aria-busy", String(state === "busy"));
    button.firstElementChild.className = "fa-solid " + ICONS[state];
    if (state !== "on") button.style.setProperty("--loud", "0");
  }
  function say(field, text) {                                          // null: as it was. Under the finger there is no room, so the field says what happens
    if (text === null && field.dataset.before === undefined) return;
    if (field.dataset.before === undefined) field.dataset.before = field.placeholder;
    field.placeholder = text === null ? field.dataset.before : text;
    if (text === null) delete field.dataset.before;
  }

  // ── Recording ────────────────────────────────────────────────────────────
  function why(error) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") return "TikNova may not use the microphone. Allow it in the browser and in the privacy settings of your computer.";
    if (error.name === "NotFoundError" || error.name === "OverconstrainedError") return "No microphone was found.";
    if (error.name === "NotReadableError" || error.name === "AbortError") return "The microphone is used by another program.";
    return "";
  }
  async function begin(button, pointer) {
    if (now) { if (!now.held) TN.toast("Writing it down …", "info"); return; }      // the words before are still on their way
    const field = fieldOf(button);
    if (!field || field.disabled || field.readOnly) return;
    const mine = now = { button: button, field: field, held: true, pieces: [], recorder: null, stream: null, began: 0, meter: null, pointer: pointer, from: document.activeElement };
    mine.had = mine.from && mine.from.value;
    if (!status) await load();
    if (!mine.held && !(status && !status.ready)) { now = null; TN.toast("Hold the button while you speak.", "info"); return; }
    if (!status || !status.ready) { now = null; if (status) offer(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      now = null;
      TN.toast(TN.t("This window cannot use the microphone. Open {0} in your browser and try it there.", [window.location.origin]), "error", 9000);
      return;
    }
    if (document.body.classList.contains("cockpit") && navigator.permissions) {      // the question of the browser engine is a window of its own, and Windows shows that one to everybody (cockpit.js)
      const asks = await navigator.permissions.query({ name: "microphone" }).then(function (known) { return known.state === "prompt"; }, function () { return false; });
      if (asks) { now = null; TN.toast("Windows would ask now whether TikNova may use the microphone, and your viewers could see it. Go back to the game, open TikNova as usual and press this button there once.", "info", 9000); return; }
    }
    post("/api/dictation/wake").catch(function () {});                 // the model is loaded while the streamer speaks
    try { mine.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (error) {
      now = null;
      const told = why(error);
      if (!told) console.error(error);
      TN.toast(told || "The microphone cannot be used.", "error");
      return;
    }
    if (!mine.held) { now = null; quiet(mine); TN.toast("Hold the button while you speak.", "info"); return; }      // let go while the browser asked
    try {
      mine.recorder = new MediaRecorder(mine.stream);
      mine.recorder.addEventListener("dataavailable", function (event) { if (event.data.size) mine.pieces.push(event.data); });
      mine.recorder.addEventListener("stop", function () { finish(mine); });      // also when the microphone was unplugged
      mine.recorder.start();
      mine.began = performance.now();
      mine.limit = setTimeout(function () { end(button); }, status.seconds * 1000);
      paint(button, "on");
      say(field, TN.t("Speak now …"));
      listen(mine);
    } catch (error) {                                                 // a window that hears, but cannot record: the microphone must not stay on
      console.error(error);
      quiet(mine);
      now = null;
      paint(button, "idle");
      say(field, null);
      TN.toast("The microphone cannot be used.", "error");
    }
  }
  /** The ring around the button grows with the voice, so it is seen that the right microphone hears something. */
  function listen(mine) {
    const context = new AudioContext(), meter = context.createAnalyser(), values = new Uint8Array(256);
    meter.fftSize = 256;
    context.createMediaStreamSource(mine.stream).connect(meter);
    mine.context = context;
    mine.meter = setInterval(function () {
      meter.getByteTimeDomainData(values);
      mine.button.style.setProperty("--loud", Math.min(1, Math.max.apply(null, Array.from(values, function (value) { return Math.abs(value - 128); })) / 50).toFixed(2));
    }, 60);
  }
  function quiet(mine) {
    clearInterval(mine.meter);
    clearTimeout(mine.limit);
    if (mine.stream) mine.stream.getTracks().forEach(function (track) { track.stop(); });      // the light of the microphone goes out
    if (mine.context) mine.context.close();
    mine.context = null;
  }
  function end(button) {
    if (!now || now.button !== button || !now.held) return;
    now.held = false;
    if (now.recorder && now.recorder.state !== "inactive") now.recorder.stop();
  }

  // ── Writing down ─────────────────────────────────────────────────────────
  /** The recording as the model wants it: one channel, 16 bit. The browser changes the rate while it unpacks the sound. */
  async function plain(blob) {
    const context = new AudioContext({ sampleRate: RATE });
    try {
      const sound = await context.decodeAudioData(await blob.arrayBuffer()), left = sound.getChannelData(0), numbers = new Int16Array(left.length);
      for (let index = 0; index < left.length; index++) numbers[index] = Math.max(-1, Math.min(1, left[index])) * 32767;
      return numbers;
    } finally { context.close(); }
  }
  /** Whether the streamer has gone on to something else while the words were on their way: then they do not lose their cursor to them. */
  function elsewhere(mine) {
    const at = document.activeElement;
    return Boolean(at && at !== document.body && at.id !== "main-content" && at !== mine.button && at !== mine.field && (at !== mine.from || at.value !== mine.had));
  }
  /** Put the words where the cursor is, with a space where one is missing. */
  function write(field, text, whole_) {
    if (whole_) { field.value = ""; field.setSelectionRange(0, 0); }
    const from = field.selectionStart === null ? field.value.length : field.selectionStart, to = field.selectionEnd === null ? from : field.selectionEnd;
    const before = field.value.slice(0, from), after = field.value.slice(to);
    const whole = (before && !/\s$/.test(before) ? " " : "") + text + (after && !/^\s/.test(after) ? " " : "");
    const room = field.maxLength > 0 ? field.maxLength - before.length - after.length : whole.length;
    if (whole.length > room) TN.toast("Not everything fits into the field.", "info");
    field.setRangeText(whole.slice(0, Math.max(0, room)), from, to, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  async function finish(mine) {
    const long = performance.now() - mine.began;
    quiet(mine);
    paint(mine.button, "busy");
    say(mine.field, TN.t("Writing it down …"));
    try {
      if (long < SHORTEST) { TN.toast("Hold the button while you speak.", "info"); return; }
      const sound = await plain(new Blob(mine.pieces, { type: mine.recorder.mimeType }));
      const result = await api("/api/dictation/text?language=" + encodeURIComponent(languageOf(mine.button)), { method: "POST", body: new Blob([sound], { type: "application/octet-stream" }) });
      write(mine.field, result.text, mine.button.dataset.micWhole !== undefined && mine.field.value === mine.field.defaultValue);      // the example that stood there gives way
      if (!elsewhere(mine)) mine.field.focus();                        // Enter sends it now
    } catch (error) {
      if (!error.handled) { console.error(error); TN.toast("That could not be written down. Please say it again.", "error"); }
    } finally {
      say(mine.field, null);
      paint(mine.button, "idle");
      now = null;
    }
  }

  // ── The speech model ─────────────────────────────────────────────────────
  async function load() { status = (await api("/api/dictation", { quiet: true })).dictation; paintModel(); }
  function offer() {
    if (!status.able) { TN.toast("This copy of TikNova cannot write down speech.", "error"); return; }
    paintModel();
    TN.modal.open("mic-modal");
  }
  function paintModel() {
    const loading = Boolean(status.stage), shown = !$("#mic-modal").classList.contains("hidden");
    $("#mic-size").textContent = TN.t("{0} MB, once, from Hugging Face ({1})", [status.megabytes, status.name]);
    $("#mic-progress").classList.toggle("hidden", !loading);
    $("#mic-bar").style.width = (status.stage === "checking" ? 100 : status.percent) + "%";
    $("#mic-percent").textContent = status.stage === "checking" ? TN.t("Checking the download …") : TN.t("{0}% of {1} MB", [status.percent, status.megabytes]);
    $("#mic-error").textContent = loading ? "" : status.error;
    $("#mic-get").classList.toggle("hidden", loading);
    $("#mic-stop").classList.toggle("hidden", !loading);
    if (shown && status.ready) { TN.modal.close("mic-modal"); TN.toast("Ready. Hold the microphone button and speak.", "success", 5000); }
    $("#about-speech").textContent = status.ready ? TN.t("{0} MB on this computer", [status.megabytes]) : loading ? TN.t("{0}% of {1} MB", [status.percent, status.megabytes]) : TN.t("not downloaded");
    $("#about-speech-get").classList.toggle("hidden", status.ready || loading || !status.able);
    $("#about-speech-drop").classList.toggle("hidden", !status.ready);
  }
  TN.on("dictation.get", async function () { status = (await post("/api/dictation/download")).dictation; paintModel(); });
  TN.on("dictation.stop", async function () { status = (await post("/api/dictation/cancel")).dictation; });
  TN.on("dictation.offer", async function () { if (!status) await load(); offer(); });
  TN.on("dictation.remove", async function () {
    if (!(await TN.confirm({ title: "Delete the speech model?", message: "The microphone buttons download it again when you need it.", confirmText: "Delete" }))) return;
    status = (await post("/api/dictation/remove")).dictation;
    paintModel();
  });
  TN.socket.on("dictation_changed", function (next) { status = next; paintModel(); });
  TN.socket.on("connect", function () { load().catch(function () {}); });
  if (TN.socket.connected) load().catch(function () {});

  // ── Holding ──────────────────────────────────────────────────────────────
  const micOf = function (event) { return event.target.closest ? event.target.closest("[data-mic]") : null; };
  const broke = function (button) { return function (error) { now = null; paint(button, "idle"); if (!error.handled) console.error(error); }; };
  document.addEventListener("pointerdown", function (event) {
    const button = micOf(event);
    if (!button || event.button) return;
    event.preventDefault();                                            // the cursor stays in the field, so the words come where it is
    if (button.setPointerCapture) button.setPointerCapture(event.pointerId);      // let go anywhere: it is noticed here
    begin(button, event.pointerId).catch(broke(button));
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (name) {
    document.addEventListener(name, function (event) { if (now && now.pointer === event.pointerId) end(now.button); });      // another finger changes nothing
  });
  document.addEventListener("contextmenu", function (event) { if (micOf(event)) event.preventDefault(); });      // a long press on a touch screen
  // A key that pressed a microphone button belongs to it until it is let go, wherever the cursor has gone meanwhile: held down, it must
  // not write spaces, press the button of a dialog that has just opened, or send an answer nobody has read.
  let heldKey = null, heldButton = null;
  document.addEventListener("keydown", function (event) {
    if (heldKey !== null && event.key === heldKey && event.repeat) { event.preventDefault(); event.stopPropagation(); return; }
    const button = micOf(event);
    if (!button || !PRESS_KEYS.includes(event.key) || event.repeat) return;
    event.preventDefault();
    heldKey = event.key;
    heldButton = button;
    begin(button).catch(broke(button));
  }, true);
  document.addEventListener("keyup", function (event) {
    if (heldKey === null || event.key !== heldKey) return;
    event.preventDefault();
    event.stopPropagation();
    heldKey = null;
    if (now && now.button === heldButton && now.pointer === undefined) end(now.button);
  }, true);
  window.addEventListener("blur", function () { heldKey = null; if (now) end(now.button); });
  $$("[data-mic]").forEach(function (button) { paint(button, "idle"); });
})();
