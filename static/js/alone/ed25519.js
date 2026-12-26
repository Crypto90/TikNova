/* Ed25519 signatures (RFC 8032) in the page: the same as tiknova/ed25519.py, for devices on which no Python runs. Enough to check what the
   project signed (supporter keys, proofs of a purchase, the list of the levels), and to know the public half of this installation's own key.

     SIGNED.verify(key, text, signature)     a promise: did the owner of this public key sign exactly this text (all of them bytes)
     SIGNED.half(seed)                       a promise: the public half that belongs to a seed
     SIGNED.b64(bytes) · SIGNED.unb64(text)  base64url without padding; null for anything else

   Whoever changes one of the two changes the other; tests/test_phone.py lets both check the same signatures. */
(function () {
  "use strict";
  const P = 2n ** 255n - 19n, Q = 2n ** 252n + 27742317777372353535851937790883648493n, LOW = (1n << 255n) - 1n;
  const mod = function (value) { const rest = value % P; return rest < 0n ? rest + P : rest; };
  const power = function (base, by) { let out = 1n; base = mod(base); while (by) { if (by & 1n) out = out * base % P; base = base * base % P; by >>= 1n; } return out; };
  const D = mod(-121665n * power(121666n, P - 2n)), ROOT = power(2n, (P - 1n) / 4n);

  const add = function (a, b) {
    const e = mod((a[1] - a[0]) * (b[1] - b[0])), f = mod((a[1] + a[0]) * (b[1] + b[0])), g = mod(2n * a[3] * b[3] % P * D), h = mod(2n * a[2] * b[2]), m = f - e, n = h - g, o = h + g, p = f + e;
    return [mod(m * n), mod(o * p), mod(n * o), mod(m * p)];
  };
  const times = function (number, point) { let out = [0n, 1n, 1n, 0n]; while (number) { if (number & 1n) out = add(out, point); point = add(point, point); number >>= 1n; } return out; };
  const across = function (y, sign) {                              // the x that belongs to a y, or null
    if (y >= P) return null;
    const square = mod((y * y - 1n) * power(D * y * y + 1n, P - 2n));
    if (!square) return sign ? null : 0n;
    let x = power(square, (P + 3n) / 8n);
    if (mod(x * x - square)) x = x * ROOT % P;
    if (mod(x * x - square)) return null;
    return (x & 1n) !== sign ? P - x : x;
  };
  const BY = mod(4n * power(5n, P - 2n)), BX = across(BY, 0n), BASE = [BX, BY, 1n, BX * BY % P];

  const number = function (bytes) { let out = 0n; for (let n = bytes.length - 1; n >= 0; n--) out = out << 8n | BigInt(bytes[n]); return out; };      // the smallest part comes first
  const bytes = function (value) { const out = new Uint8Array(32); for (let n = 0; n < 32; n++) { out[n] = Number(value & 255n); value >>= 8n; } return out; };
  const unpack = function (raw) { const all = number(raw), y = all & LOW, x = across(y, all >> 255n); return x === null ? null : [x, y, 1n, x * y % P]; };
  const pack = function (point) { const back = power(point[2], P - 2n), x = point[0] * back % P, y = point[1] * back % P; return bytes(y | (x & 1n) << 255n); };
  const hash = async function (parts) {
    const all = new Uint8Array(parts.reduce(function (sum, part) { return sum + part.length; }, 0)); let at = 0;
    parts.forEach(function (part) { all.set(part, at); at += part.length; });
    return new Uint8Array(await crypto.subtle.digest("SHA-512", all));
  };

  const SIGNED = window.SIGNED = {
    verify: async function (key, text, signature) {
      if (!key || !signature || key.length !== 32 || signature.length !== 64) return false;
      const own = unpack(key), first = unpack(signature.subarray(0, 32)), said = number(signature.subarray(32));
      if (!own || !first || said >= Q) return false;
      const left = times(said, BASE), right = add(first, times(number(await hash([signature.subarray(0, 32), key, text])) % Q, own));
      return !mod(left[0] * right[2] - right[0] * left[2]) && !mod(left[1] * right[2] - right[1] * left[2]);
    },
    half: async function (seed) {
      if (!seed || seed.length !== 32) return null;
      const half = (await hash([seed])).subarray(0, 32);
      return pack(times(number(half) & (1n << 254n) - 8n | 1n << 254n, BASE));
    },
    b64: function (raw) { let out = ""; raw.forEach(function (one) { out += String.fromCharCode(one); }); return btoa(out).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
    unb64: function (text) {
      if (typeof text !== "string" || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
      return SIGNED.bytes(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - text.length % 4) % 4));
    },
    bytes: function (base64) { const said = atob(base64), out = new Uint8Array(said.length); for (let n = 0; n < said.length; n++) out[n] = said.charCodeAt(n); return out; },
  };
})();
