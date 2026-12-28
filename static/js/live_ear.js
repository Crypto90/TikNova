/* Runs in TikTok's public LIVE page before the page's own scripts, in a window nobody sees (tiknova/livepage.py). It only listens: what the page
   hears from TikTok's message service is said once more, as lines of text. It sends nothing, presses nothing and never throws into the page.
     new                                a page begins, first of all: what the one before it had open is gone with it, and nobody else says so
     place <path>                       where the page is, at the start, when that changes and before every "open"
     open <socket> <room or -> <host>   shut <socket> <code>
     data <socket> <base64>             one message of that socket
     first <room or -> <base64>         an answer to /webcast/im/fetch/, which the page asks over HTTP: the first messages, as soon as it is there whole
     big <bytes>                        a message that is too large was left out
     lost <socket or room>              one that could not be read, or not within three seconds, too
     here <hidden> <late> <captcha> <dialog> <workers>      every half minute; late: by how many ms a timer of one second was held up */
(function (say) {
  "use strict";
  if (window.top !== window) return;
  const MOST = 1048576, ASKED = /\/webcast\/im\/fetch\//, SERVICE = /\/webcast\/im\//;
  const code = window.btoa.bind(window), later = window.setTimeout.bind(window);
  let line = Promise.resolve(), path = null, sockets = 0, workers = 0, last = Date.now(), late = 0, told = last - 25000;

  const tell = function (text) { try { say(text); } catch (e) { /* the program is gone */ } };
  const safe = function (work) { return function (it) { try { work(it); } catch (e) { /* the page must not notice */ } }; };
  const place = function () { if (location.pathname !== path) { path = location.pathname; tell("place " + path.slice(0, 200)); } };
  const room = function (to) { const n = to.searchParams.get("room_id") || ""; return /^\d{5,20}$/.test(n) ? n : "-"; };

  const packed = function (buffer) {
    const bytes = new Uint8Array(buffer); let text = "";
    if (bytes.length > MOST) { tell("big " + bytes.length); return ""; }
    for (let i = 0; i < bytes.length; i += 8190) text += code(String.fromCharCode.apply(null, bytes.subarray(i, i + 8190)));      // a multiple of three, so the pieces fit together
    return text;
  };
  /** Lines leave in the order things came, also when a Blob has to be read first. One that cannot be read holds up the others for three seconds. */
  const put = function (head, ready) {
    line = line.then(function () { return ready; }).then(function (text) { if (text === null) tell("lost " + head.split(" ")[1]); else if (text !== "") { place(); tell(text === undefined ? head : head + " " + text); } }).catch(function () {});
  };
  const pass = function (head, data) {                  // an ArrayBuffer (packed at once: the page may give it away), or a Blob
    if (typeof data.arrayBuffer === "function") put(head, Promise.race([data.arrayBuffer().then(packed), new Promise(function (done) { later(done, 3000, null); })]).catch(function () { return null; }));
    else if (data.byteLength > 0) put(head, packed(data));
  };
  const wrap = function (name, watch) {
    const Real = window[name];
    if (Real) window[name] = new Proxy(Real, { construct: function (target, args, from) { const made = Reflect.construct(target, args, from); safe(watch)(made); return made; } });
  };

  wrap("WebSocket", function (one) {
    const to = new URL(one.url);
    if (!SERVICE.test(to.pathname)) return;
    const n = ++sockets;
    one.addEventListener("open", safe(function () { path = null; put("open " + n + " " + room(to) + " " + to.host); }));
    one.addEventListener("message", safe(function (event) { if (typeof event.data === "object") pass("data " + n, event.data); }));
    one.addEventListener("close", safe(function (event) { put("shut " + n + " " + event.code); }));
  });
  wrap("XMLHttpRequest", function (request) {
    request.addEventListener("load", safe(function () {
      const to = new URL(request.responseURL);
      if (ASKED.test(to.pathname) && typeof request.response === "object") pass("first " + room(to), request.response);
    }));
  });
  wrap("Worker", function () { workers += 1; });        // a socket in there cannot be heard; the number says why nothing comes
  if (window.fetch) window.fetch = new Proxy(window.fetch, { apply: function (target, self, args) {
    const answer = Reflect.apply(target, self, args);
    safe(function () {
      const to = new URL(args[0] instanceof Request ? args[0].url : String(args[0]), location.href);
      if (ASKED.test(to.pathname)) answer.then(function (got) { return got.clone().arrayBuffer(); }).then(function (whole) { pass("first " + room(to), whole); }).catch(function () {});      // on a slow line it takes its time, and nothing waits for it
    })();
    return answer;
  } });

  window.setInterval(safe(function () {
    const now = Date.now(), has = function (what) { return document.querySelector(what) ? 1 : 0; };
    late = Math.max(late, now - last - 1000); last = now;
    if (now - told < 30000) return;
    place();
    tell(["here", document.hidden ? 1 : 0, late, has('[class*="captcha" i],[id*="captcha" i]'), has('[role="dialog"]'), workers].join(" "));
    told = now; late = 0;
  }), 1000);
  tell("new"); place();
})
