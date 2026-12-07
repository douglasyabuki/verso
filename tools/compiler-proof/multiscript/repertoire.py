"""Intersect the Latin and Cyrillic coverage of every core text face.

Usage: python tools/compiler-proof/multiscript/repertoire.py FACES_DIRECTORY

Spawned by repertoire.mjs. Needs fontTools. Prints the shared code points as JSON.
"""

import json
from pathlib import Path
import sys

from fontTools.ttLib import TTFont


def span(*ranges):
    return {code for low, high in ranges for code in range(low, high + 1)}


WANTED = span(
    (0x21, 0x7E),
    (0xA1, 0xAC),
    (0xAE, 0x17F),
    (0x218, 0x21B),
    (0x1E80, 0x1E85),
    (0x1E9E, 0x1E9E),
    (0x1EA0, 0x1EF9),
    (0x300, 0x304),
    (0x306, 0x308),
    (0x30A, 0x30C),
    (0x323, 0x323),
    (0x327, 0x328),
    (0x400, 0x45F),
    (0x490, 0x491),
    (0x2010, 0x2015),
    (0x2018, 0x201E),
    (0x2020, 0x2022),
    (0x2026, 0x2026),
    (0x2030, 0x2030),
    (0x2039, 0x203A),
    (0x20AC, 0x20AC),
    (0x2116, 0x2116),
    (0x2122, 0x2122),
    (0x2212, 0x2212),
)
faces = [set(TTFont(path, lazy=True).getBestCmap()) for path in sorted(Path(sys.argv[1]).glob("*.otf"))]
print(json.dumps(sorted(WANTED.intersection(*faces))))
