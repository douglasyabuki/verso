"""Build reproducible variable font packs and their verified repertoire.

Usage: python tools/compiler-proof/multiscript/packs.py SOURCE OUTPUT SCRIPT SOURCE_SHA256

Spawned by packs.mjs. Needs fontTools and Brotli.
"""

import hashlib
import io
import json
from pathlib import Path
import sys

import brotli
from fontTools import subset, version as fonttools_version
from fontTools.ttLib import TTFont


def span(*ranges):
    return {code for low, high in ranges for code in range(low, high + 1)}


PUNCTUATION = span((0x20, 0x7E), (0xA0, 0xA0), (0xAB, 0xAB), (0xBB, 0xBB), (0xB7, 0xB7), (0x2010, 0x2015), (0x2018, 0x201F), (0x2026, 0x2026), (0x2030, 0x2030))
CJK_PUNCTUATION = span((0x3000, 0x301F), (0x30FB, 0x30FC), (0xFF01, 0xFFEE), (0x2460, 0x2473), (0x203B, 0x203B), (0x25CB, 0x25CF))
HAN = span((0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0x3005, 0x3007))
KANA = span((0x3041, 0x3096), (0x3099, 0x309F), (0x30A0, 0x30FF), (0x31F0, 0x31FF))
WANTED = {
    "arabic": span((0x60C, 0x60C), (0x61B, 0x61B), (0x61F, 0x61F), (0x621, 0x63A), (0x640, 0x655), (0x660, 0x66C), (0x670, 0x670)) | PUNCTUATION,
    "sc": HAN | KANA | CJK_PUNCTUATION | PUNCTUATION,
    "tc": HAN | KANA | CJK_PUNCTUATION | PUNCTUATION,
    "jp": HAN | KANA | CJK_PUNCTUATION | PUNCTUATION,
    "kr": HAN | KANA | CJK_PUNCTUATION | PUNCTUATION | span((0x1100, 0x11FF), (0x3131, 0x318E), (0xAC00, 0xD7A3)),
}
FEATURES = ["ccmp", "locl", "kern", "mark", "mkmk", "init", "medi", "fina", "isol", "rlig", "calt", "ljmo", "vjmo", "tjmo", "curs"]


def ranges(codes):
    result = []
    for code in sorted(codes):
        if result and code == result[-1][1] + 1:
            result[-1][1] = code
        else:
            result.append([code, code])
    return [f"{low:04X}" if low == high else f"{low:04X}-{high:04X}" for low, high in result]


source, output, script, expected = sys.argv[1:]
data = Path(source).read_bytes()
digest = hashlib.sha256(data).hexdigest()
if digest != expected:
    raise SystemExit(f"Unexpected SHA-256 for {source}: {digest}")
font = TTFont(io.BytesIO(data), recalcTimestamp=False)
covered = set(font.getBestCmap()) & WANTED[script]
options = subset.Options()
options.layout_features = FEATURES
options.hinting = False
options.notdef_outline = True
options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
options.drop_tables += ["vhea", "vmtx", "VORG", "BASE", "VVAR", "DSIG", "STAT", "MVAR"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=covered)
subsetter.subset(font)
axes = {axis.axisTag: [axis.minValue, axis.defaultValue, axis.maxValue] for axis in font["fvar"].axes}
buffer = io.BytesIO()
font.save(buffer, reorderTables=True)
packed = buffer.getvalue()
verified = set(TTFont(io.BytesIO(packed)).getBestCmap())
if verified != covered:
    raise SystemExit(f"{script} lost {len(covered - verified)} characters")
compressed = brotli.compress(packed, quality=11, lgwin=24)
Path(output, f"{script}.font.br").write_bytes(compressed)
entry = {
    "path": f"packs/{script}.font.br",
    "bytes": len(compressed),
    "sha256": hashlib.sha256(compressed).hexdigest(),
    "fontBytes": len(packed),
    "fontSha256": hashlib.sha256(packed).hexdigest(),
    "source": Path(source).name,
    "sourceSha256": digest,
    "axes": axes,
    "weights": {"regular": 400, "bold": 700, "heavy": 900},
    "tools": f"fontTools {fonttools_version}, Brotli {brotli.__version__} quality 11",
    "codePoints": ranges(verified),
    "absent": ranges(WANTED[script] - verified),
}
Path(output, f"{script}.json").write_text(json.dumps(entry, indent=2) + "\n", encoding="utf-8", newline="\n")
print(script, len(packed), len(compressed), len(verified), entry["absent"][:8])
