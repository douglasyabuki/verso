"""Prepare the pinned pdfTeX layout engine, its LaTeX sources, and font metrics.

Usage: python tools/compiler-proof/multiscript/engine.py DOWNLOADS FACES OUTPUT

Spawned by packs.mjs. Reads archive hashes from ../resources.lock.json and needs
fontTools.
"""

import hashlib
import json
from pathlib import Path
import struct
import sys
import tarfile
import zipfile

from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
UNICODE_DATA = "f02921270fc834dcbd0a455e777f6381c2a5dc58b076cbf5c343f9636ba5b596"
downloads, faces, output = (Path(value) for value in sys.argv[1:])
lock = json.loads((HERE.parent / "resources.lock.json").read_text(encoding="utf8"))
hashes = {asset["name"]: asset["sha256"] for asset in lock["archives"]}


def archive(name):
    path = downloads / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != hashes[name]:
        raise SystemExit(f"Invalid SHA-256 for {name}")
    return path


def member(name, suffixes):
    with tarfile.open(archive(name)) as source:
        for item in source.getmembers():
            if item.isfile() and item.name.startswith("tex/") and item.name.endswith(suffixes):
                yield Path(item.name).name, source.extractfile(item).read()


# These engine limits are XeTeX-era defaults compiled into the module. Layout
# loads empty metric files, so a fraction of each array is enough.
LIMITS = {
    "main_memory": (5_000_000, 1_500_000),
    "pool_size": (6_250_000, 3_000_000),
    "max_strings": (500_000, 200_000),
    "font_mem_size": (8_000_000, 500_000),
    "hash_extra": (600_000, 300_000),
}


def constant(value, length=None):
    encoded = bytearray([0x41])
    remaining = value
    while True:
        byte = remaining & 0x7F
        remaining >>= 7
        done = remaining == 0 and not byte & 0x40 and (length is None or len(encoded) + 1 == length)
        encoded.append(byte if done else byte | 0x80)
        if done:
            return bytes(encoded)


def limit(wasm):
    """Patch in place, without moving an offset, inside the one setup routine."""
    anchor = wasm.index(constant(LIMITS["font_mem_size"][0]) + b"!")
    start, end = anchor - 600, anchor + 600
    setup = wasm[start:end]
    for name, (current, smaller) in LIMITS.items():
        pattern = constant(current) + b"!"
        if setup.count(pattern) != 1:
            raise SystemExit(f"Expected one {name} default, found {setup.count(pattern)}")
        setup = setup.replace(pattern, constant(smaller, len(pattern) - 1) + b"!")
    return wasm[:start] + setup + wasm[end:]


def localize(text):
    """Resolve only preloaded files and return the DVI instead of a PDF."""
    start = text.index("function kpse_find_file_impl(")
    end = text.index("var moduleOverrides=", start)
    text = (
        text[:start]
        + """function kpse_find_file_impl(nameptr,format,_mustexist){
const name=UTF8ToString(nameptr);
if(!name || name.includes("/") || name.includes("\\\\")) return 0;
for(const candidate of [name,name+".tfm"]){
  const path="/tex/"+candidate;
  if(FS.analyzePath(path).exists) return allocate(intArrayFromString(path),ALLOC_NORMAL);
}
if(!self.missingResources)self.missingResources={};
self.missingResources[name]=format;
return 0;
}
function kpse_find_pk_impl(){return 0;}
"""
        + text[end:]
    )
    text = text.replace("https://texlive2.swiftlatex.com/", "/disabled-package-endpoint/")
    text = text.replace("_compileBibtex();", "")
    pdf = 'self.mainfile.substr(0,self.mainfile.length-4)+".pdf"'
    if text.count(pdf) != 1:
        raise SystemExit("Unexpected pdfTeX output path")
    text = text.replace(pdf, pdf.replace(".pdf", ".dvi"))
    text += """
const upstreamMessage=self.onmessage;
self.onmessage=function(event){
  if(event.data.cmd==="bundle"){
    for(const [name,data] of event.data.files){FS.writeFile("/tex/"+name,new Uint8Array(data),{canOwn:true});}
    self.postMessage({cmd:"bundle",result:"ok"});
  }else{upstreamMessage(event);}
};
"""
    if "new XMLHttpRequest" in text[: text.index("var moduleOverrides=")]:
        raise SystemExit("Package networking was not fully removed")
    return text


def tfm(space, xheight):
    """A metric file with dimensions and no characters. Design size is 10pt."""
    fix = lambda value: round(value * (1 << 20))
    # Picture and math fonts are asked for as many as 22 parameters.
    params = [0, space, space / 2, space / 3, xheight, 1, space / 3] + [0.04] * 15
    header = struct.pack(">Ii", 0, 10 << 20)
    words = [0, 2, 1, 0, 1, 1, 1, 1, 0, 0, 0, len(params)]
    words[0] = 6 + 2 + 0 + 1 + 1 + 1 + 1 + len(params)
    body = struct.pack(">12H", *words) + header + b"\0" * 16
    return body + b"".join(struct.pack(">i", fix(value)) for value in params)


output.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(archive("swiftlatex-release.zip")) as release:
    script = localize(release.read("swiftlatexpdftex.js").decode("utf8"))
    module = limit(release.read("swiftlatexpdftex.wasm"))
(output / "layout.js").write_text(
    script.replace("swiftlatexpdftex.wasm", "layout.wasm"), encoding="utf8", newline="\n"
)
(output / "layout.wasm").write_bytes(module)

sources = output / "sources"
sources.mkdir(exist_ok=True)
for name in ("latex.tar.xz", "l3kernel.tar.xz", "l3backend.tar.xz", "lm.tar.xz"):
    for file, data in member(name, (".ltx", ".cfg", ".def", ".fd", ".tex", ".sty", ".cls", ".clo")):
        (sources / file).write_bytes(data)
# expl3 reads these tables only while the format is built.
unicode_data = output.parent / "unicode-data.tar.xz"
if hashlib.sha256(unicode_data.read_bytes()).hexdigest() != UNICODE_DATA:
    raise SystemExit("Invalid SHA-256 for unicode-data.tar.xz")
with tarfile.open(unicode_data) as source:
    for item in source.getmembers():
        if item.isfile() and item.name.endswith(".txt"):
            (sources / Path(item.name).name).write_bytes(source.extractfile(item).read())
(sources / "hyphen.cfg").write_text(
    "\\language=0 \\lefthyphenmin=2 \\righthyphenmin=3\n", encoding="ascii", newline="\n"
)
# DVI layout writes no PDF text, so pdfTeX's glyph table is unused.
(sources / "glyphtounicode").write_text("%\n", encoding="ascii", newline="\n")
for name in ("pdflatex.ini", "latex.ini"):
    (sources / name).write_text(
        "\\pdfoutput=0 \\input latex.ltx\n", encoding="ascii", newline="\n"
    )

runtime = output / "runtime"
runtime.mkdir(exist_ok=True)
for name, wanted in {
    "graphics-def.tar.xz": ("/dvips.def",),
    "graphics.tar.xz": ("/color.sty", "/dvipsnam.def", "/keyval.sty", "/graphics.cfg", "/color.cfg"),
    "l3backend.tar.xz": ("/l3backend-dvips.def",),
}.items():
    for file, data in member(name, wanted):
        (runtime / file).write_bytes(data)
(runtime / "color.cfg").write_text("\\ExecuteOptions{dvips}\n", encoding="ascii", newline="\n")
# expl3 stores integer arrays in font dimensions of any loadable font.
# The format also names picture and math fonts that no resume uses.
PRELOADED = ("cmex10", "line10", "linew10", "lcircle10", "lcirclew10", *(f"{base}{size}" for base in ("cmr", "cmmi", "cmsy") for size in (5, 7, 10)))
for name in PRELOADED:
    for folder in (sources, runtime):
        (folder / f"{name}.tfm").write_bytes(tfm(0.333, 0.431))
for path in sorted(faces.glob("*.otf")):
    if path.name.startswith("FontAwesome"):
        continue
    font = TTFont(path, lazy=True)
    upem = font["head"].unitsPerEm
    space = font["hmtx"][font.getBestCmap()[0x20]][0] / upem
    xheight = font["OS/2"].sxHeight / upem
    (runtime / f"verso-{path.stem}.tfm").write_bytes(tfm(space, xheight))
print(hashlib.sha256(module).hexdigest(), len(module))
