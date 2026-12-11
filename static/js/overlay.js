/* TikNova overlay runtime: one socket, a few helpers, shared by every overlay.
   An overlay page loads socket.io, then this file, then its own script. */
(function () {
  "use strict";
  const params = new URLSearchParams(window.location.search);
  const preview = params.has("preview");
  if (preview) document.documentElement.classList.add("tn-preview");
  // In a preview the page must not claim the role of the real overlay,
  // otherwise sound would be routed into the dashboard's preview frame.
  const role = preview ? "preview" : (document.documentElement.dataset.role || "overlay");
  const socket = io({ query: { role: role } });

  const TN = {
    socket: socket,
    params: params,
    preview: preview,
    /** Text option from the link, or the fallback. */
    param(name, fallback) {
      const value = params.get(name);
      return value === null || value === "" ? fallback : value;
    },
    /** Whole-number option, clamped. */
    num(name, fallback, min, max) {
      const value = parseInt(params.get(name), 10);
      if (Number.isNaN(value)) return fallback;
      return Math.min(max === undefined ? value : max, Math.max(min === undefined ? value : min, value));
    },
    /** On/off option. */
    flag(name, fallback) {
      const value = params.get(name);
      if (value === null) return fallback;
      return value === "1" || value === "true" || value === "on";
    },
    /** Make any text safe to put into HTML. */
    esc(value) {
      return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (ch) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
      });
    },
    /** Create an element with a class and plain text (never HTML). */
    el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    },
    /** Round avatar; falls back to the first letter when there is no picture. */
    avatar(url, name, size) {
      const px = (size || 40) + "px";
      const fallback = function () {
        const node = TN.el("div", "tn-avatar-fallback", (String(name || "?").trim()[0] || "?").toUpperCase());
        node.style.width = node.style.height = px;
        node.style.fontSize = Math.round((size || 40) * 0.45) + "px";
        return node;
      };
      if (!url) return fallback();
      const img = document.createElement("img");
      img.className = "tn-avatar";
      img.style.width = img.style.height = px;
      img.alt = "";
      img.addEventListener("error", function () { if (img.parentNode) img.parentNode.replaceChild(fallback(), img); });
      img.src = url;
      return img;
    },
    /** One of TikNova's own drawings (see art.js) as an element. */
    art(name, size, className) { return window.ART.el(name, size, className); },
    /** 1234567 -> "1,234,567" */
    format(value) { return Number(value || 0).toLocaleString("en-US"); },
    /** 1234567 -> "1.2M" */
    short(value) {
      const n = Number(value || 0);
      if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
      if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
      return n.toLocaleString("en-US");
    },
    on(event, handler) { socket.on(event, handler); },
    async get(url) {
      const response = await fetch(url, { cache: "no-store" });
      return response.json();
    },
    /** Runs now and again after every reconnect, so an overlay is never stale. */
    sync(loader) {
      const run = function () { Promise.resolve().then(loader).catch(function (error) { console.error("[TikNova]", error); }); };
      socket.on("connect", run);
      if (socket.connected) run();
    },
  };
  window.TN = TN;
})();
