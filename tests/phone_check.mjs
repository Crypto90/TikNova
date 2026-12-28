// What stands where the program stands on a phone (static/js/alone/phone.js, levels.js, ed25519.js): run by tests/test_phone.py.
//   node tests/phone_check.mjs signatures < cases        one answer for every case: [key, text, signature] in hexadecimal
//   node tests/phone_check.mjs trade <the constants>     the levels that are sold. One step a line comes in, how it stands after it goes out;
//                                                        a small shell stands in for the phone and really asks the shop it is given
//   node tests/phone_check.mjs first <folder> < cases    the first page: what it says to a device, and where it goes on. One answer for every case
// The page of the game itself, with fingers and a TV, is in tests/menu_check.mjs (phone).
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const JS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "static/js/alone/");
const load = (names, more) => { const box = vm.createContext({ crypto: globalThis.crypto, TextEncoder, TextDecoder, Uint8Array, atob, btoa, console, URLSearchParams, setTimeout, setInterval: () => 0, Response, ...more }); box.window = box; names.forEach((name) => vm.runInContext(fs.readFileSync(path.join(JS, name), "utf8"), box, { filename: name })); return box; };
const hex = (text) => new Uint8Array(Buffer.from(text, "hex"));

/** What a phone does for the page, with everything in memory. */
class Shell {
  constructor() { this.kept = {}; this.packs = {}; this.files = {}; this.aside = null; this.told = 0; this.ahead = 0; this.off = false; this.spoil = null; this.pulled = []; this.during = {}; this.full = false; this.leafed = 0; }
  async reach(address, fields, get) {
    if (this.off === true || this.off === "shop" && !address.includes("/media/")) throw new Error("no connection");
    const response = await fetch(get ? address + "?" + new URLSearchParams(fields) : address, { headers: { "User-Agent": "VacuumAdventure/phone" }, ...(get ? {} : { method: "POST", body: new URLSearchParams(fields) }) });
    return { status: response.status, type: response.headers.get("Content-Type") || "", raw: Buffer.from(await response.arrayBuffer()) };
  }
  async http(address, fields, get) { const it = await this.reach(address, fields, get); return { status: it.status, type: it.type, text: it.raw.toString("utf8") }; }
  async pull(address, fields, most) {
    this.pulled.push(fields.id); const happens = this.during[this.pulled.length]; if (happens) await happens(); if (this.full === "at once") throw new Error("write failed: ENOSPC (No space left on device)");
    const it = await this.reach(address, fields);
    if (it.status !== 200 || it.type.includes("json")) return { status: it.status, type: it.type, text: it.raw.toString("utf8") };
    this.aside = it.raw.subarray(0, most + 1); if (this.spoil) this.aside = this.spoil(this.aside);
    return { status: it.status, type: it.type, size: this.aside.length, sha256: crypto.createHash("sha256").update(this.aside).digest("hex") };
  }
  inside() {                                                       // the packs of the made-up shop are stored as they are: name after name, no compression
    const out = {}, raw = this.aside; let at = 0;
    while (raw.readUInt32LE(at) === 0x04034b50) { const size = raw.readUInt32LE(at + 18), long = raw.readUInt16LE(at + 26), from = at + 30 + long + raw.readUInt16LE(at + 28); out[raw.toString("utf8", at + 30, at + 30 + long)] = raw.subarray(from, from + size); at = from + size; }
    return out;
  }
  names() { return Object.entries(this.inside()).map(([name, file]) => [name, file.length]); }
  unpack(level, text) { if (this.full) throw new Error("No space left on device"); const before = level in this.packs; this.packs[level] = text; this.files[level] = Object.fromEntries(Object.entries(this.inside()).map(([name, file]) => [name, file.toString("utf8")])); return before; }
  drop() { this.packs = {}; this.files = {}; }
  file(level, name) { this.leafed += 1; return (this.files[level] || {})[name] || ""; }
}

const modes = {
  async first() {
    const info = fs.readFileSync(path.join(process.argv[3], "info.js"), "utf8"), code = fs.readFileSync(path.join(process.argv[3], "static/js/alone/first.js"), "utf8");
    for (const { start, old, flat } of JSON.parse(fs.readFileSync(0, "utf8"))) {
      const parts = { h1: {}, p: {}, button: { hidden: true, focus() {} } }, went = []; class HTMLScriptElement {} HTMLScriptElement.supports = () => !old;
      const page = { HTMLScriptElement, CSS: { supports: () => true }, Object, location: { replace: (address) => went.push(address) }, SHELL_START: { kept: {}, packs: {}, memory: 4000, ...start },
        document: { documentElement: {}, body: {}, querySelector: (name) => parts[name], createElement: () => ({ getContext: () => (flat ? null : {}) }) } };
      page.window = page; vm.createContext(page); vm.runInContext(info + code, page);
      const said = went.length ? null : { title: parts.h1.textContent, text: parts.p.textContent, on: !parts.button.hidden }; if (said && said.on) parts.button.onclick();
      console.log(JSON.stringify({ to: went[0] || "", said }));
    }
  },
  async signatures() {
    const { SIGNED } = load(["ed25519.js"]);
    for (const [key, text, signature] of JSON.parse(fs.readFileSync(0, "utf8"))) console.log(JSON.stringify(signature === null ? SIGNED.b64(await SIGNED.half(hex(key))) : await SIGNED.verify(hex(key), hex(text), hex(signature))));
  },
  async trade() {
    const INFO = JSON.parse(process.argv[3]), shell = new Shell(); let language = "en", levels = null;
    const start = async () => { const { LEVELS } = load(["ed25519.js", "levels.js"]); levels = await LEVELS.open(INFO, {
      clock: () => Date.now() / 1000 + shell.ahead, language: () => language, read: (name) => (name in shell.kept ? shell.kept[name] : null), keep: (name, text) => { shell.kept[name] = text; }, packs: { ...shell.packs }, tell: () => { shell.told += 1; },
      post: (address, fields) => shell.http(address, fields), ask: (address, fields) => shell.http(address, fields, true), pull: (address, fields, most) => shell.pull(address, fields, most), names: async () => shell.names(), unpack: async (level, text) => shell.unpack(level, text), drop: async () => shell.drop(), file: async (level, name) => shell.file(level, name),
    }); };
    await start();
    for await (const line of readline.createInterface({ input: process.stdin })) {
      const step = JSON.parse(line); let answer = null;
      if (step.do === "act") { answer = await levels.act(step.action, step.data); await levels.rest(); await levels.rest(!step.leaves); }      // leaves: the website is not waited for
      else if (step.do === "again") { shell.leafed = shell.told = 0; await start(); await levels.rest(); answer = { ...levels.known(), leafed: shell.leafed, told: shell.told }; }      // leafed: how many cards it has read out of the packs, before any level was played
      else if (step.do === "ahead") shell.ahead = step.seconds;
      else if (step.do === "off") shell.off = step.on;
      else if (step.do === "keepUp") answer = await levels.keepUp();
      else if (step.do === "language") language = step.code;
      else if (step.do === "game") INFO.game = step.number;
      else if (step.do === "forge") shell.kept[step.name] = step.text;
      else if (step.do === "lose") delete shell.kept[step.name];
      else if (step.do === "full") shell.full = step.on;
      else if (step.do === "during") shell.during[step.pack] = async () => { shell.said = await levels.act(step.action, step.data); };      // while the shop gives the n-th pack from now on, the player does this
      else if (step.do === "pulled") { answer = shell.pulled; shell.pulled = []; shell.during = {}; }
      else if (step.do === "spoil") shell.files[step.level][step.name] = step.text;
      else if (step.do === "told") { answer = shell.told; shell.told = 0; }
      else if (step.do === "kept") answer = JSON.parse(shell.kept[step.name] || "null");
      else if (step.do === "file") answer = (shell.files[step.level] || {})[step.name] || null;
      else if (step.do === "offer") answer = levels.offer(step.what);
      const scripts = {}; for (const level of levels.known().known) scripts[level] = await levels.scripts(level);
      console.log(JSON.stringify({ answer, known: levels.known(), scripts }));
    }
  },
};
await modes[process.argv[2]]();
