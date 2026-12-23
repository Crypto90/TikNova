"""Ed25519 signatures (RFC 8032), enough to check what the project signed: supporter keys, proofs of a purchase and level packs.

TikNova checks a handful of short texts now and then, so a few milliseconds each are fine and no compiled library has to be
shipped for it. Signing is only here for the tests and for scripts/home_levels.py, which runs on the owner's computer; this is
not written to withstand somebody who can measure how long it takes."""
import base64
import binascii
import hashlib
import os
import re

P = 2 ** 255 - 19
Q = 2 ** 252 + 27742317777372353535851937790883648493
D = -121665 * pow(121666, P - 2, P) % P
I = pow(2, (P - 1) // 4, P)
_TEXT = re.compile(r"[A-Za-z0-9_-]+\Z")


def _add(a, b):
    e, f = (a[1] - a[0]) * (b[1] - b[0]) % P, (a[1] + a[0]) * (b[1] + b[0]) % P
    g, h = 2 * a[3] * b[3] * D % P, 2 * a[2] * b[2] % P
    m, n, o, p = f - e, h - g, h + g, f + e
    return m * n % P, o * p % P, n * o % P, m * p % P


def _times(number, point):
    out = (0, 1, 1, 0)
    while number:
        if number & 1:
            out = _add(out, point)
        point = _add(point, point)
        number >>= 1
    return out


def _x(y, sign):
    if y >= P:
        return None
    square = (y * y - 1) * pow(D * y * y + 1, P - 2, P) % P
    if not square:
        return None if sign else 0
    x = pow(square, (P + 3) // 8, P)
    if (x * x - square) % P:
        x = x * I % P
    if (x * x - square) % P:
        return None
    return P - x if x & 1 != sign else x


_BY = 4 * pow(5, P - 2, P) % P
_BX = _x(_BY, 0)
_BASE = (_BX, _BY, 1, _BX * _BY % P)


def _pack(point) -> bytes:
    inverse = pow(point[2], P - 2, P)
    x, y = point[0] * inverse % P, point[1] * inverse % P
    return (y | (x & 1) << 255).to_bytes(32, "little")


def _unpack(raw: bytes):
    y = int.from_bytes(raw, "little")
    sign, y = y >> 255, y & (1 << 255) - 1
    x = _x(y, sign)
    return None if x is None else (x, y, 1, x * y % P)


def _hash(*parts: bytes) -> int:
    return int.from_bytes(hashlib.sha512(b"".join(parts)).digest(), "little")


def _expand(seed: bytes):
    half = hashlib.sha512(seed).digest()
    return int.from_bytes(half[:32], "little") & (1 << 254) - 8 | 1 << 254, half[32:]


def new_seed() -> bytes:
    return os.urandom(32)


def public(seed: bytes) -> bytes:
    return _pack(_times(_expand(seed)[0], _BASE))


def sign(seed: bytes, text: bytes) -> bytes:
    secret, prefix = _expand(seed)
    own = _pack(_times(secret, _BASE))
    once = _hash(prefix, text) % Q
    first = _pack(_times(once, _BASE))
    return first + ((once + _hash(first, own, text) % Q * secret) % Q).to_bytes(32, "little")


def verify(key: bytes, text: bytes, signature: bytes) -> bool:
    """Whether the owner of this public key signed exactly this text."""
    if len(key) != 32 or len(signature) != 64:
        return False
    own, first, number = _unpack(key), _unpack(signature[:32]), int.from_bytes(signature[32:], "little")
    if own is None or first is None or number >= Q:
        return False
    left, right = _times(number, _BASE), _add(first, _times(_hash(signature[:32], key, text) % Q, own))
    return not (left[0] * right[2] - right[0] * left[2]) % P and not (left[1] * right[2] - right[1] * left[2]) % P


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def unb64(text) -> bytes | None:
    """Base64url without padding, or None for anything else."""
    if not isinstance(text, str) or not _TEXT.match(text):
        return None
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (binascii.Error, ValueError):
        return None
