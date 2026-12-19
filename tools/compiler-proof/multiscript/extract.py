"""Extract logical reading text independently and rasterize every proof page.

Pass --targets with a colored geometry twin to print the painted extent of each
selection target. The twin's text encoding is never used as evidence. Pass
--glyphs to list every painted glyph with its text fill, origin, and page.
Pass --link-geometry to inspect annotation rectangles and colored vector paths.
Pass --weight-ink with a single-letter PDF and its decoded Arabic pack to
compare the embedded outline against the variable font's upright instances.

Usage: python tools/compiler-proof/multiscript/extract.py PDF
       python tools/compiler-proof/multiscript/extract.py --targets PDF
       python tools/compiler-proof/multiscript/extract.py --fills PDF
       python tools/compiler-proof/multiscript/extract.py --glyphs PDF
       python tools/compiler-proof/multiscript/extract.py --link-geometry PDF
       python tools/compiler-proof/multiscript/extract.py --weight-ink PDF FONT

Spawned by the proof runners. Needs PyMuPDF and, for --weight-ink, fontTools.
Prints JSON and writes
PDF.page-N.png renders beside the PDF.
"""

import json
from pathlib import Path
import re
import sys

import pymupdf


def weight_ink(path, source):
    """Inspect the embedded glyph and independently resolve the same source letter."""
    from fontTools.cffLib import CFFFontSet
    from fontTools.pens.boundsPen import BoundsPen
    from fontTools.pens.recordingPen import RecordingPen
    from fontTools.ttLib import TTFont
    from io import BytesIO

    def dimensions(bounds, em):
        left, bottom, right, top = bounds
        return [(right - left) / em, (top - bottom) / em]

    with pymupdf.open(path) as pdf:
        (font,) = pdf[0].get_fonts()
        cff = CFFFontSet()
        cff.decompile(BytesIO(pdf.extract_font(font[0])[-1]), None)
        top = cff[cff.fontNames[0]]
        (name,) = [name for name in top.charset if name != ".notdef"]
        char = top.CharStrings[name]
        outline = RecordingPen()
        char.draw(outline)
        bounds = BoundsPen(None)
        outline.replay(bounds)
        actual = dimensions(bounds.bounds, 1000)
        # The exporter narrows single-letter RTL CFF glyphs and compensates
        # with the text matrix. Compare the painted dimensions to the source.
        ((scale_x, scale_y),) = re.findall(
            rb"([\d.]+) 0 0 ([\d.]+) [-\d.]+ [-\d.]+ Tm",
            pdf[0].read_contents(),
        )
        actual = [actual[0] * float(scale_x), actual[1] * float(scale_y)]

    with TTFont(source) as variable:
        name = variable.getBestCmap()[0x627]
        em = variable["head"].unitsPerEm
        reference = {}
        for weight in (400, 600, 700):
            glyphs = variable.getGlyphSet(location={"wght": weight})
            bounds = BoundsPen(glyphs)
            glyphs[name].draw(bounds)
            reference[weight] = dimensions(bounds.bounds, em)
    return {"outline": outline.value, "ink": actual, "reference": reference}


def describe(path):
    with pymupdf.open(path) as pdf:
        pages = []
        lines = []
        for page in pdf:
            page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5)).save(
                path.with_suffix(f".page-{page.number + 1}.png")
            )
            pages.append(page.get_text())
            ink = [
                char[3]
                for span in page.get_texttrace()
                for char in span["chars"]
                if char[3][2] - char[3][0] > 0.01
            ]
            lines.append(
                {
                    "width": page.rect.width,
                    "height": page.rect.height,
                    "left": min((box[0] for box in ink), default=None),
                    "right": max((box[2] for box in ink), default=None),
                    "top": min((box[1] for box in ink), default=None),
                    "bottom": max((box[3] for box in ink), default=None),
                }
            )
        language_type, language_value = pdf.xref_get_key(pdf.pdf_catalog(), "Lang")
        fonts = sorted({font[3] for page in pdf for font in page.get_fonts()})
        return {
            "extractor": f"PyMuPDF {pymupdf.__version__} / MuPDF {pymupdf.mupdf_version}",
            "language": language_value if language_type == "string" else None,
            "producer": pdf.metadata.get("producer"),
            "pages": pages,
            "extents": lines,
            "fonts": fonts,
        }


def targets(path):
    found = {}
    with pymupdf.open(path) as pdf:
        for page in pdf:
            for span in page.get_texttrace():
                color = span["color"]
                if len(color) != 3:
                    continue
                key = "".join(f"{round(value * 255):02X}" for value in color)
                for char in span["chars"]:
                    box = char[3]
                    if box[2] - box[0] < 0.01:
                        continue
                    entry = found.setdefault(
                        key,
                        {
                            "page": page.number + 1,
                            "left": box[0],
                            "right": box[2],
                            "baseline": char[2][1],
                        },
                    )
                    entry["left"] = min(entry["left"], box[0])
                    entry["right"] = max(entry["right"], box[2])
    return found


def glyphs(path):
    """Return each painted glyph in content order with its sRGB text fill and origin."""
    found = []
    with pymupdf.open(path) as pdf:
        for page in pdf:
            for span in page.get_texttrace():
                color = span["color"]
                fill = (
                    "#" + "".join(f"{round(value * 255):02X}" for value in color)
                    if len(color) == 3
                    else None
                )
                for char in span["chars"]:
                    if char[3][2] - char[3][0] < 0.01:
                        continue
                    found.append(
                        {
                            "page": page.number + 1,
                            "char": chr(char[0]) if char[0] >= 0 else "",
                            "fill": fill,
                            "x": round(char[2][0], 3),
                            "baseline": round(char[2][1], 3),
                        }
                    )
    return found


def fills(path):
    """Return the sRGB fills of the PDF's vector paths, including icon outlines."""
    with pymupdf.open(path) as pdf:
        return sorted({
            "#" + "".join(f"{round(channel * 255):02X}" for channel in drawing["fill"])
            for page in pdf
            for drawing in page.get_drawings()
            if drawing.get("fill") is not None
        })


def link_geometry(path):
    """Return annotations and vector paths in bottom-left PDF coordinates."""
    with pymupdf.open(path) as pdf:
        return [
            {
                "links": [
                    {"url": link["uri"], "rect": pdf_rect(page, link["from"])}
                    for link in page.get_links()
                    if "uri" in link
                ],
                "paths": [
                    {
                        "fill": "#" + "".join(
                            f"{round(value * 255):02X}" for value in draw["fill"]
                        ),
                        "rect": pdf_rect(page, draw["rect"]),
                    }
                    for draw in page.get_drawings()
                    if draw.get("fill") is not None
                ],
            }
            for page in pdf
        ]


def pdf_rect(page, rect):
    return list(rect * ~page.transformation_matrix)


if __name__ == "__main__":
    # The Windows console encoding can omit code points present in a failed PDF.
    if sys.argv[1] == "--targets":
        print(json.dumps(targets(Path(sys.argv[2]))))
    elif sys.argv[1] == "--weight-ink":
        print(json.dumps(weight_ink(Path(sys.argv[2]), Path(sys.argv[3]))))
    elif sys.argv[1] == "--glyphs":
        print(json.dumps(glyphs(Path(sys.argv[2]))))
    elif sys.argv[1] == "--fills":
        print(json.dumps(fills(Path(sys.argv[2]))))
    elif sys.argv[1] == "--link-geometry":
        print(json.dumps(link_geometry(Path(sys.argv[2]))))
    else:
        print(json.dumps(describe(Path(sys.argv[1]))))
