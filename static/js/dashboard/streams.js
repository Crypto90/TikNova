/* The streams so far, opened on the Live page: when each one was, its numbers, who did the most, and a text for a thank-you post. */
"use strict";
(function () {
  const { $, html, setHTML, api, post, fmt } = TN;
  let streams = [];

  const day = function (stream) { return new Date(stream.began * 1000).toLocaleDateString(TN.lang, { weekday: "short", day: "numeric", month: "long", year: "numeric" }); };
  const clock = function (seconds) { return new Date(seconds * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
  function long(stream) {
    const minutes = Math.max(1, Math.round((stream.ended - stream.began) / 60));
    return minutes < 60 ? TN.t("{0} min", [minutes]) : Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + " h";
  }
  /** What there is to say about a stream: only numbers that are not zero. */
  function numbers(stream) {
    return [stream.peak_viewers && TN.count(stream.peak_viewers, "{0} viewer at the same time", "{0} viewers at the same time"), stream.diamonds && TN.count(stream.diamonds, "{0} coin in gifts", "{0} coins in gifts"),
      stream.likes && TN.count(stream.likes, "{0} like", "{0} likes"), stream.followers && TN.count(stream.followers, "{0} new follower", "{0} new followers"),
      stream.messages && TN.count(stream.messages, "{0} chat message", "{0} chat messages"), stream.shares && TN.count(stream.shares, "{0} share", "{0} shares"),
      stream.subscribers && TN.count(stream.subscribers, "{0} new Super Fan", "{0} new Super Fans")].filter(Boolean);
  }
  function card(stream) {
    const best = function (label, people) {
      return people.length ? html`<div class="text-sm mt-1"><span class="text-gray-400">${label}</span> ${people.map(function (one, index) {
        return html`${index ? " · " : ""}<b class="text-white" data-notranslate dir="auto" title="@${one.username}">${one.nickname}</b> <span class="text-gray-400 tabular-nums">${fmt.num(one.value)}</span>`; })}</div>` : "";
    };
    return html`<div class="rounded-lg bg-gray-800/40 px-4 py-3" data-id="${stream.id}">
      <div class="flex items-start gap-2"><div class="min-w-0 flex-1"><b class="text-white" data-notranslate>${day(stream)}</b>
        <span class="text-sm text-gray-400" data-notranslate>${clock(stream.began)}${stream.running ? "" : " – " + clock(stream.ended) + " · " + long(stream)}</span>${stream.running ? html` <span class="tn-badge bg-emerald-500/20 text-emerald-300">Running now</span>` : ""}</div>
        <button type="button" class="tn-btn-ghost tn-btn-sm shrink-0" data-action="streams.copy"><i class="fa-solid fa-copy"></i> Copy as text</button>
        ${stream.running ? "" : html`<button type="button" class="tn-icon-btn hover:!text-red-400 shrink-0" data-action="streams.delete" title="Delete this stream from the list" aria-label="Delete this stream from the list"><i class="fa-solid fa-trash"></i></button>`}</div>
      <div class="text-sm text-gray-300 mt-1">${numbers(stream).join(" · ")}</div>
      ${best("Most coins:", stream.gifters)}${best("Most likes:", stream.likers)}${best("Most messages:", stream.writers)}</div>`;
  }
  function paint() {
    setHTML("#streams-list", html`${streams.map(card)}`);
    $("#streams-empty").classList.toggle("hidden", streams.length > 0);
  }
  /** For a post or a message: whole sentences, and @names, so everybody who is named hears of it. */
  function text(stream) {
    const names = function (people) { return people.map(function (one) { return "@" + one.username; }).join(", "); };
    return [TN.t("My stream on {0} ({1})", [day(stream), long(stream)]), numbers(stream).join(" · "), "",
      stream.gifters.length ? TN.t("Thank you for the gifts: {0}", [names(stream.gifters)]) : "",
      stream.likers.length ? TN.t("Most likes from: {0}", [names(stream.likers)]) : "",
      stream.writers.length ? TN.t("Most messages from: {0}", [names(stream.writers)]) : ""].filter(function (line, index) { return line || index === 2; }).join("\n").trim();
  }
  const of = function (button) { const id = Number(button.closest("[data-id]").dataset.id); return streams.find(function (stream) { return stream.id === id; }); };
  async function load() { streams = (await api("/api/streams")).streams; paint(); }

  TN.on("streams.open", async function () { await load(); TN.modal.open("streams-modal"); });
  TN.on("streams.copy", function (button) { return TN.copy(text(of(button))); });
  TN.on("streams.delete", async function (button) {
    const stream = of(button);
    if (!(await TN.confirm({ title: TN.t("Delete the stream of {0} from the list?", [day(stream)]), message: "Only this entry goes. Viewers, coins, chat and events stay.", confirmText: "Delete" }))) return;
    await post("/api/streams/delete", { id: stream.id });
    await load();
  });
})();
