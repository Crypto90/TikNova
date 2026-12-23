"""Signs the downloads of a release with a key that never leaves the owner's computer.

    python scripts/sign_release.py key                       # once: makes the key and says what to put into tiknova/updater.py
    python scripts/sign_release.py 2.3.0 downloads/TikNova-*    # writes a .sig file next to every download

docs/signing.md has the whole way. The key lies in ~/.tiknova-release-key (another place: TIKNOVA_RELEASE_KEY). Whoever has it
can sign updates, and without it nobody can: keep a copy somewhere safe, and never in the repository or on GitHub."""
import hashlib
import os
import secrets
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tiknova.signature import BASE, ORDER, bytes_of, is_signed, number_from, statement, times  # noqa: E402

KEY_FILE = os.environ.get("TIKNOVA_RELEASE_KEY") or os.path.expanduser("~/.tiknova-release-key")


def halves(secret: bytes) -> tuple[int, bytes]:
    digest = hashlib.sha512(secret).digest()
    number = int.from_bytes(digest[:32], "little") & ((1 << 254) - 8) | (1 << 254)
    return number, digest[32:]


def public_of(secret: bytes) -> bytes:
    return bytes_of(times(halves(secret)[0], BASE))


def sign(secret: bytes, message: bytes) -> bytes:
    number, prefix = halves(secret)
    once = number_from(prefix, message)
    begin = bytes_of(times(once, BASE))
    return begin + ((once + number_from(begin, public_of(secret), message) * number) % ORDER).to_bytes(32, "little")


def read_key() -> bytes:
    with open(KEY_FILE, encoding="ascii") as handle:
        return bytes.fromhex(handle.read().strip())


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    if sys.argv[1] == "key":
        if not os.path.exists(KEY_FILE):
            with os.fdopen(os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="ascii") as handle:
                handle.write(secrets.token_bytes(32).hex() + "\n")
            print(f"The new key is in {KEY_FILE}. Keep a copy of it somewhere safe.")
        print(f'Put this into tiknova/updater.py:\nPUBLIC_KEY = "{public_of(read_key()).hex()}"')
        return
    version, secret = sys.argv[1].lstrip("vV"), read_key()
    for path in sys.argv[2:]:
        if path.endswith((".sha256", ".sig")):
            continue
        name = os.path.basename(path)
        with open(path, "rb") as handle:
            message = statement(name, version, hashlib.file_digest(handle, "sha256").hexdigest() if hasattr(hashlib, "file_digest") else hashlib.sha256(handle.read()).hexdigest())
        signature = sign(secret, message)
        if not is_signed(public_of(secret).hex(), message, signature):
            raise SystemExit(f"The signature of {name} does not fit. Nothing was written.")
        with open(path + ".sig", "w", encoding="ascii") as handle:
            handle.write(signature.hex() + "\n")
        print(f"{name}.sig")


if __name__ == "__main__":
    main()
