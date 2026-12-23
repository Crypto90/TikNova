"""Whether an update was signed by the owner of TikNova: Ed25519 (RFC 8032), only the part that checks a signature.

Written out here so that the app needs no further library for it. Nothing secret is handled, so it need not be protected against
somebody who measures its time. scripts/sign_release.py makes the signatures; tests/test_round2_app.py compares both with the
examples of the standard."""
import hashlib

P = 2 ** 255 - 19
ORDER = 2 ** 252 + 27742317777372353535851937790883648493
D = -121665 * pow(121666, -1, P) % P
ROOT = pow(2, (P - 1) // 4, P)             # a square root of -1


def add(one, two):
    """Two points of the curve in extended coordinates (X, Y, Z, T)."""
    a, b = (one[1] - one[0]) * (two[1] - two[0]) % P, (one[1] + one[0]) * (two[1] + two[0]) % P
    c, d = 2 * one[3] * two[3] * D % P, 2 * one[2] * two[2] % P
    e, f, g, h = b - a, d - c, d + c, b + a
    return e * f % P, g * h % P, f * g % P, e * h % P


def times(number: int, point):
    total = (0, 1, 1, 0)
    while number:
        if number & 1:
            total = add(total, point)
        point = add(point, point)
        number >>= 1
    return total


def _x(y: int, odd: int) -> int | None:
    if y >= P:
        return None
    square = (y * y - 1) * pow(D * y * y + 1, -1, P) % P
    x = pow(square, (P + 3) // 8, P)
    if (x * x - square) % P:
        x = x * ROOT % P
    if (x * x - square) % P or (x == 0 and odd):
        return None
    return P - x if x & 1 != odd else x


def point_of(data: bytes):
    number = int.from_bytes(data, "little")
    y = number & ((1 << 255) - 1)
    x = _x(y, number >> 255)
    return None if x is None else (x, y, 1, x * y % P)


def bytes_of(point) -> bytes:
    inverse = pow(point[2], -1, P)
    x, y = point[0] * inverse % P, point[1] * inverse % P
    return (y | ((x & 1) << 255)).to_bytes(32, "little")


_Y = 4 * pow(5, -1, P) % P
BASE = (_x(_Y, 0), _Y, 1, _x(_Y, 0) * _Y % P)


def number_from(*parts: bytes) -> int:
    return int.from_bytes(hashlib.sha512(b"".join(parts)).digest(), "little") % ORDER


def is_signed(public_key: str, message: bytes, signature: bytes) -> bool:
    """Whether ``signature`` was made for exactly this message by whoever holds the secret half of ``public_key`` (64 hex digits)."""
    if len(signature) != 64:
        return False
    key, begin, s = point_of(bytes.fromhex(public_key)), point_of(signature[:32]), int.from_bytes(signature[32:], "little")
    if key is None or begin is None or s >= ORDER:
        return False
    right = add(begin, times(number_from(signature[:32], bytes.fromhex(public_key), message), key))
    return bytes_of(times(s, BASE)) == bytes_of(right)


def statement(name: str, version: str, checksum: str) -> bytes:
    """What is signed for a download. Name and version are in it, so an older download cannot be offered as a newer one."""
    return f"TikNova\n{name}\n{version}\n{checksum}\n".encode()
