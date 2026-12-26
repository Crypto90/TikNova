// A Twitch that is made up: as much of it as static/js/alone/twitch.js speaks with, and as strict as the real one where the game could do something wrong.
// It answers in the page of tests/menu_check.mjs. Written after dev.twitch.tv as it was on 26 Dec 2026.
export class Twitch {
  constructor(more = {}) {
    Object.assign(this, { allowed: false, down: false, live: true, user: { id: "77", login: "nova", display_name: "Nova", broadcaster_type: "affiliate" }, access: "", refresh: "", given: 0, ends: 14400, lines: [], wishes: [], rewards: new Map(), wished: [], told: [], faces: 0, refused: [], number: 0, ...more });
    const all = this;
    this.WebSocket = class {
      constructor(address) { this.address = address; this.open = true; all.lines.push(this); queueMicrotask(() => { if (all.down) this.drop(); else if (this.open) this.hear("session_welcome", { session: { id: "line" + all.lines.length, keepalive_timeout_seconds: 10 } }); }); }
      hear(kind, payload) { if (this.open && this.onmessage) this.onmessage({ data: JSON.stringify({ metadata: { message_id: "m" + ++all.number, message_type: kind }, payload }) }); }
      send() { throw new Error("nobody may say anything on this line"); }
      drop() { if (!this.open) return; this.open = false; queueMicrotask(() => { if (this.onclose) this.onclose({ code: 1006 }); }); }
      close() { this.drop(); }
    };
  }
  /** The line that is open, and what is said on it. */
  get line() { return this.lines.filter((one) => one.open).at(-1); }
  open() { return this.lines.filter((one) => one.open).length; }
  say(type, event) { if (this.wishes.some((wish) => wish.type === type)) this.line.hear("notification", { subscription: { type, status: "enabled" }, event }); else this.told.push("nobody asked for " + type); }
  who(login, before = "user_") { return { [before + "id"]: "id-" + login, [before + "login"]: login, [before + "name"]: login[0].toUpperCase() + login.slice(1) }; }
  pair() { this.given += 1; this.access = "access" + this.given; this.refresh = "refresh" + this.given; return { access_token: this.access, refresh_token: this.refresh, expires_in: this.ends, token_type: "bearer" }; }
  mine(url) { return /^https:\/\/(id|api)\.twitch\.tv\//.test(url); }
  async fetch(url, init = {}) {
    if (this.down) throw new TypeError("Failed to fetch");
    const at = new URL(url), method = init.method || "GET", head = init.headers || {}, no = (status, message = "") => { this.refused.push([method, at.pathname, status, message]); return { status, json: async () => ({ status, message }) }; }, yes = (told, status = 200) => ({ status, json: async () => { if (told === undefined) throw new SyntaxError("nothing"); return told; } });
    this.told.push(method + " " + at.pathname + at.search);
    if (at.hostname === "id.twitch.tv") {
      const what = at.pathname.split("/").pop(), form = new URLSearchParams(init.body || "");
      if (what === "validate") return head.Authorization === "OAuth " + this.access ? yes({ client_id: "made-up", expires_in: 100 }) : no(401, "invalid access token");
      if (method !== "POST" || form.get("client_id") !== "made-up") return no(400, "invalid client");
      if (what === "device") { this.scopes = form.get("scopes"); return yes({ device_code: "device", user_code: "ABCDEFGH", expires_in: 1800, interval: 5, verification_uri: "https://www.twitch.tv/activate" }); }
      if (what === "revoke") { this.access = this.refresh = ""; return yes(undefined); }
      if (form.get("grant_type") === "refresh_token") return this.refresh && form.get("refresh_token") === this.refresh ? yes(this.pair()) : no(400, "Invalid refresh token");
      if (form.get("device_code") !== "device" || !form.get("scopes")) return no(400, "invalid device code");
      return this.expired ? no(400, "invalid device code") : this.allowed ? yes(this.pair()) : no(400, "authorization_pending");
    }
    if (!this.access || head.Authorization !== "Bearer " + this.access || head["Client-Id"] !== "made-up") return no(401, "Invalid OAuth token");
    const path = at.pathname.replace("/helix/", ""), ask = at.searchParams, body = init.body ? JSON.parse(init.body) : null, data = (all) => yes({ data: all });
    if (path === "users") { const ids = ask.getAll("id"); if (!ids.length) return data([this.user]); if (ids.length > 100) return no(400, "too many"); this.faces += 1; return data(ids.map((id) => ({ id, login: id.slice(3), profile_image_url: "https://static-cdn.jtvnw.net/" + id.slice(3) + ".png" }))); }
    if (path === "streams") return data(this.live ? [{ user_id: this.user.id }] : []);
    if (path === "eventsub/subscriptions") {
      if (body.transport.method !== "websocket" || body.transport.session_id !== "line" + this.lines.length || Object.values(body.condition).some((id) => id !== this.user.id)) return no(400, "bad wish");
      this.wishes.push(body); return yes({ data: [body] }, 202);
    }
    if (!this.user.broadcaster_type) return no(403, "The broadcaster must have partner or affiliate status.");
    if (ask.get("broadcaster_id") !== this.user.id) return no(400, "bad broadcaster");
    const one = this.rewards.get(ask.get("reward_id") || ask.get("id"));
    if (path === "channel_points/custom_rewards") {
      if (method === "GET") return data([...this.rewards.values()].filter((reward) => !reward.foreign));
      if (method === "POST") {
        if ([...body.title].length > 45 || !body.title || !(body.cost >= 1)) return no(400, "bad title or cost");
        if ([...this.rewards.values()].some((reward) => reward.title === body.title)) return no(400, "CREATE_CUSTOM_REWARD_DUPLICATE_REWARD");
        const made = { id: "r" + ++this.number, is_enabled: true, ...body }; this.rewards.set(made.id, made); return data([made]);
      }
      if (!one || one.foreign) return no(404, "no such reward");
      if (method === "DELETE") { this.rewards.delete(one.id); return yes(undefined, 204); }
      Object.assign(one, body); return data([one]);
    }
    if (!one || one.foreign) return no(404, "no such reward");
    if (method === "GET") return data(this.wished.filter((wish) => wish.reward === one.id && wish.status === ask.get("status")));
    const some = this.wished.filter((wish) => ask.getAll("id").includes(wish.id) && wish.reward === one.id && wish.status === "UNFULFILLED"); if (!some.length) return no(404, "no such wish");
    some.forEach((wish) => { wish.status = body.status; }); return data(some);
  }
  /** Somebody pays with channel points. */
  wish(login, reward) { const id = "w" + ++this.number; this.wished.push({ id, reward: reward.id, status: "UNFULFILLED" }); this.say("channel.channel_points_custom_reward_redemption.add", { id, ...this.who(login), reward: { id: reward.id, title: reward.title, cost: reward.cost } }); return this.wished.at(-1); }
}
