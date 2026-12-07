"""Locate every painted glyph, including text painted as outlines.

Prints glyphs in content order: text glyphs with their source character, and
outline fills without one. Invisible carriers are left out. Each box is checked
against the rasterized page, so a position without ink is never a drag target.

Usage: python tools/compiler-proof/multiscript/adjacency.py PDF

Spawned by adjacency.mjs. Needs PyMuPDF. Prints JSON and writes a PNG render
beside the PDF.
"""

import json
from pathlib import Path
import sys

import pymupdf

scale = 6


def describe(path):
    with pymupdf.open(path) as pdf:
        page = pdf[0]
        pixels = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)

        def inked(box):
            for y in range(int(box[1] * scale), int(box[3] * scale) + 1):
                for x in range(int(box[0] * scale), int(box[2] * scale) + 1):
                    if 0 <= x < pixels.width and 0 <= y < pixels.height:
                        if min(pixels.pixel(x, y)) < 128:
                            return True
            return False

        text = []
        for span in page.get_texttrace():
            for code, _, origin, box in span["chars"]:
                # Specks and marks are carriers: their ink is painted with the base.
                if box[2] - box[0] < 0.3 or not chr(code).strip():
                    continue
                text.append(
                    {"character": chr(code), "box": box, "baseline": origin[1]}
                )
        outlines = [{"box": list(item["rect"])} for item in page.get_drawings()]
        for glyph in text + outlines:
            glyph["inked"] = inked(glyph["box"])
        pixels.save(path.with_suffix(".png"))
        return {
            "extractor": f"PyMuPDF {pymupdf.__version__} / MuPDF {pymupdf.mupdf_version}",
            "pages": len(pdf),
            "text": page.get_text(),
            "glyphs": text,
            "outlines": outlines,
        }


if __name__ == "__main__":
    print(json.dumps(describe(Path(sys.argv[1]))))
