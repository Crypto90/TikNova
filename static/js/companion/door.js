/* The Companion: the page a device sees that is not known. The code stands behind the # of the address the QR code leads to, where
   no server and no log ever sees it, or it is typed in. Whoever brings a right one gets a key in a cookie no script can read. */
(function () {
  "use strict";
  const $ = function (id) { return document.getElementById(id); };
  const say = function (text) { return (window.TN_I18N || {})[text] || text; };
  const field = $("code"), said = $("said"), go = $("go");
  let busy = false;

  function tell(text, good) { said.textContent = text; said.className = good ? "good" : ""; }
  /** ABCD2345 as it is shown on the computer: ABCD-2345. */
  function neat(text) { const code = text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); return code.length > 4 ? code.slice(0, 4) + "-" + code.slice(4) : code; }
  function enter() { window.location.replace("/companion"); }

  async function pair(code) {
    if (busy) return;
    busy = go.disabled = true;
    tell(say("Connecting…"), true);
    try {
      const answer = await fetch("/companion/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: code, touch: navigator.maxTouchPoints > 0 }) });
      const result = await answer.json();
      if (result.success) {
        const known = await fetch("/companion/me", { cache: "no-store" });      // a browser that takes no cookies would come back here for ever
        if (known.ok) { enter(); return; }
        tell(say("This browser does not keep cookies. Allow them for this page, or use another browser."));
      } else tell(say(result.error));
    } catch (error) { tell(say("TikNova is not answering. Is this device in the same Wi-Fi as the computer?")); }
    busy = go.disabled = false;
  }
  field.addEventListener("input", function () { const at = field.selectionStart === field.value.length; field.value = neat(field.value); if (at) field.setSelectionRange(field.value.length, field.value.length); });
  $("form").addEventListener("submit", function (event) {
    event.preventDefault();
    field.blur();
    if (field.value.replace("-", "").length === 8) pair(field.value); else { tell(say("The code has eight letters and digits.")); field.focus(); }
  });

  /** The code of the address, once: it is taken out of it, so that going back or a bookmark does not bring it again. */
  function fromAddress() {
    const code = neat(decodeURIComponent(window.location.hash.slice(1)));
    if (!window.location.hash) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (code.replace("-", "").length === 8) { field.value = code; pair(code); }
  }
  let removed = false;
  try { removed = sessionStorage.getItem("tiknova_removed") === "1"; sessionStorage.removeItem("tiknova_removed"); } catch (error) { /* a private window */ }
  $("removed").hidden = !removed;
  window.addEventListener("hashchange", fromAddress);
  // A link from another app (the camera, a message) comes without the cookie the first time, although the device is known.
  fetch("/companion/me", { cache: "no-store" }).then(function (answer) { if (answer.ok && !busy) enter(); else fromAddress(); }).catch(fromAddress);
})();
