"""Crop the top of verified integration PDFs into the Welcome page's static examples.

Usage: python tools/compiler-proof/multiscript/welcome-examples.py <app.mjs run directory>

The run directory is an output of app.mjs with 0 failures. Each image
is the header and first section of one language's PDF, rendered by PyMuPDF.
Needs PyMuPDF. Writes public/welcome/resume-<tag>.png and public/welcome/SOURCES.json.
"""

import hashlib
import json
from pathlib import Path
import sys

import pymupdf

TAGS = ["en-US", "ar-SA", "ja-JP", "zh-Hant-TW", "ko-KR", "ru-RU"]
OUTPUT = Path("public/welcome")


def main(run):
    run = Path(run)
    results = json.loads((run / "results.json").read_text(encoding="utf8"))
    if results["failures"]:
        raise SystemExit("The integration run has failures; images are not verified.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    sources = {}
    for tag in TAGS:
        path = run / f"{tag}.pdf"
        data = path.read_bytes()
        with pymupdf.open(path) as pdf:
            page = pdf[0]
            width = page.rect.width
            clip = pymupdf.Rect(0, 0, width, width * 0.62)
            scale = 640 / width
            pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=clip, alpha=False)
            pixmap.save(OUTPUT / f"resume-{tag}.png")
        sources[tag] = hashlib.sha256(data).hexdigest()
    (OUTPUT / "SOURCES.json").write_text(
        json.dumps({"run": run.name, "pdfSha256": sources}, indent=2) + "\n", encoding="utf8"
    )
    print(json.dumps(sources, indent=2))


if __name__ == "__main__":
    main(sys.argv[1])
