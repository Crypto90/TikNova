"""A QR code for a short text, made without any package.

Only what the Companion needs (tiknova/companion.py): the address of this computer in the network and a code, some fifty
letters. So there are the six smallest sizes, bytes as they are and the correction level M, which still reads when about
fifteen percent of the picture are covered or reflect the light.

The words follow the standard (ISO/IEC 18004): the text becomes bytes, the bytes are cut into blocks, every block gets
correction bytes (Reed-Solomon), and everything is laid into the square in a zigzag. One of eight patterns (masks) is
laid over it, the one that leaves the picture the most even.
"""

# Size -> (how many blocks, bytes of text in one, bytes of correction in one). All blocks of these sizes are alike.
_SIZES = {1: (1, 16, 10), 2: (1, 28, 16), 3: (1, 44, 26), 4: (2, 32, 18), 5: (2, 43, 24), 6: (4, 27, 16)}
_LEVEL = 0b00                    # what stands for level M in the format

_MASKS = (
    lambda row, column: (row + column) % 2 == 0,
    lambda row, column: row % 2 == 0,
    lambda row, column: column % 3 == 0,
    lambda row, column: (row + column) % 3 == 0,
    lambda row, column: (row // 2 + column // 3) % 2 == 0,
    lambda row, column: row * column % 2 + row * column % 3 == 0,
    lambda row, column: (row * column % 2 + row * column % 3) % 2 == 0,
    lambda row, column: ((row + column) % 2 + row * column % 3) % 2 == 0,
)

# ── Correction: numbers of the field GF(256) as powers of two ────────────────

_POWER, _LOG = [1] * 512, [0] * 256
for _step in range(1, 512):
    _POWER[_step] = _POWER[_step - 1] << 1 ^ (0x11D if _POWER[_step - 1] & 0x80 else 0)
for _step in range(255):
    _LOG[_POWER[_step]] = _step


def _times(one: int, other: int) -> int:
    return _POWER[_LOG[one] + _LOG[other]] if one and other else 0


def _correction(block: list[int], count: int) -> list[int]:
    """The bytes that let a reader repair the block: what is left when it is divided by (x - 1)(x - 2)(x - 4) …"""
    divisor = [1]
    for step in range(count):
        divisor = [left ^ _times(right, _POWER[step]) for left, right in zip(divisor + [0], [0] + divisor)]
    rest = list(block) + [0] * count
    for at in range(len(block)):
        factor = rest[at]
        for offset, part in enumerate(divisor):
            rest[at + offset] ^= _times(part, factor)
    return rest[len(block):]


# ── Text to bytes ────────────────────────────────────────────────────────────

def _bytes(text: bytes) -> tuple[int, list[int]]:
    """The smallest size the text fits into, and all its bytes in the order in which they are laid."""
    size = next((size for size, (blocks, each, _) in _SIZES.items() if len(text) <= blocks * each - 2), 0)      # the kind and the length take twelve bits
    if not size:
        raise ValueError("The text is too long for a small QR code.")
    blocks, each, correction = _SIZES[size]
    bits = "0100" + format(len(text), "08b") + "".join(format(byte, "08b") for byte in text)
    bits += "0000"                                                       # there is always room for the end: 2 bytes were kept, 12 bits are used
    data = [int(bits[at:at + 8].ljust(8, "0"), 2) for at in range(0, len(bits), 8)]
    data += [(0xEC, 0x11)[at % 2] for at in range(blocks * each - len(data))]
    parts = [data[at * each:(at + 1) * each] for at in range(blocks)]
    repair = [_correction(part, correction) for part in parts]
    return size, [part[at] for at in range(each) for part in parts] + [part[at] for at in range(correction) for part in repair]


# ── Bytes to a picture ───────────────────────────────────────────────────────

def _frame(size: int) -> list[list[int | None]]:
    """The square with everything that is the same in every code of this size; None where the text goes."""
    width = 17 + 4 * size
    square: list[list[int | None]] = [[None] * width for _ in range(width)]

    def rings(row: int, column: int, reach: int, light: tuple) -> None:
        """Squares in each other around a middle; ``light`` names the rings that are not dark."""
        for down in range(-reach, reach + 1):
            for right in range(-reach, reach + 1):
                if 0 <= row + down < width and 0 <= column + right < width:
                    square[row + down][column + right] = int(max(abs(down), abs(right)) not in light)

    for row, column in ((3, 3), (3, width - 4), (width - 4, 3)):         # the three eyes, with a light edge around them
        rings(row, column, 4, (2, 4))
    if size > 1:
        rings(width - 7, width - 7, 2, (1,))
    for at in range(8, width - 8):                                       # the two dotted lines
        square[6][at] = square[at][6] = int(at % 2 == 0)
    for at in range(9):                                                  # kept free for the format
        for row, column in ((8, at), (at, 8)):
            if square[row][column] is None:
                square[row][column] = 0
    for at in range(8):
        square[8][width - 1 - at] = 0
        square[width - 1 - at][8] = 0
    square[width - 8][8] = 1
    return square


def _format(square: list[list[int]], mask: int) -> None:
    """Which level and which mask, twice, with a correction of its own."""
    word = _LEVEL << 3 | mask
    rest = word << 10
    for shift in range(4, -1, -1):
        if rest >> shift + 10 & 1:
            rest ^= 0x537 << shift
    bits = (word << 10 | rest) ^ 0x5412
    width = len(square)
    beside = [(8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8), (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8)]
    apart = [(width - 1 - at, 8) for at in range(7)] + [(8, width - 8 + at) for at in range(8)]
    for at in range(15):
        for row, column in (beside[at], apart[at]):
            square[row][column] = bits >> 14 - at & 1


def _unrest(square: list[list[int]]) -> int:
    """How hard the picture is to read: long lines, blocks, what looks like an eye, too much of one shade."""
    width, points = len(square), 0
    for lines in (square, list(zip(*square))):
        for line in lines:
            row = "".join(map(str, line))
            for shade in "01":
                points += sum(len(run) - 2 for run in row.replace("1" if shade == "0" else "0", " ").split() if len(run) >= 5)
            points += 40 * sum(row.startswith(eye, at) for eye in ("10111010000", "00001011101") for at in range(width - 10))
    points += 3 * sum(square[row][column] == square[row][column + 1] == square[row + 1][column] == square[row + 1][column + 1]
                      for row in range(width - 1) for column in range(width - 1))
    dark = sum(map(sum, square)) * 100 / width ** 2
    return points + 10 * int(abs(dark - 50) // 5)


def rows(text: str) -> list[str]:
    """The code as rows of "1" (dark) and "0" (light), without the light edge of four that has to be around it."""
    size, data = _bytes(text.encode("utf-8"))
    frame = _frame(size)
    width = len(frame)
    places, column, up = [], width - 1, True
    while column > 0:                                                    # two columns at a time, up and down in turns
        if column == 6:                                                  # the dotted line has a column of its own
            column -= 1
        for row in (range(width - 1, -1, -1) if up else range(width)):
            places += [(row, side) for side in (column, column - 1) if frame[row][side] is None]
        column, up = column - 2, not up
    bits = "".join(format(byte, "08b") for byte in data).ljust(len(places), "0")
    best, least = [], None
    for mask, covers in enumerate(_MASKS):
        square = [[value or 0 for value in row] for row in frame]
        for (row, side), bit in zip(places, bits):
            square[row][side] = int(bit) ^ int(covers(row, side))
        _format(square, mask)
        points = _unrest(square)
        if least is None or points < least:
            best, least = square, points
    return ["".join(map(str, row)) for row in best]
