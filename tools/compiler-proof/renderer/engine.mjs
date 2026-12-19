import { DocumentJob, fixtureSource, pageSize } from "./document.mjs";
import { exportPdf } from "./export.mjs";
import { buildResume } from "./resume.mjs";
import { harfBuzzVersion, ProofFace } from "./shaping.mjs";

const weights = { r: 400, b: 700, k: 900 };
const extraWeights = { el: 200, l: 300, sb: 600 };
const latinFiles = {
  r: "Regular",
  b: "Bold",
  k: "Black",
  ri: "Italic",
  bi: "BoldItalic",
  ki: "BlackItalic",
};

/** Load faces on first use and share them across jobs on the same worker. */
function lazyFaces(spec, load) {
  const faces = {};
  for (const [style, source] of Object.entries(spec)) {
    let face;
    Object.defineProperty(faces, style, {
      get: () => (face ??= load(source)),
    });
  }
  return faces;
}

/** Own the fonts and the one job between preparation and export. */
export class Engine {
  constructor() {
    this.files = new Map();
    this.faces = {};
    this.icons = new Map();
    this.version = harfBuzzVersion();
  }

  addFiles(files) {
    for (const [name, data] of files)
      this.files.set(name, new Uint8Array(data));
  }

  /** Fonts a document needs before shaping. */
  addPack(script, bytes) {
    const face = ProofFace.load(bytes);
    this.faces[script] = lazyFaces(
      script === "arabic"
        ? { ...weights, sb: 600 }
        : { ...weights, ...extraWeights },
      (weight) => new ProofFace(`Noto-${script}-${weight}`, face, weight),
    );
  }

  latin(family) {
    this.families ??= {};
    this.families[family] ??= lazyFaces(
      {
        ...latinFiles,
        el: "ExtraLight",
        l: "Light",
        sb: family === "Inter" ? "SemiBold" : "Semibold",
      },
      (suffix) => {
        const name = `${family}-${suffix}`;
        return new ProofFace(name, this.files.get(`${name}.otf`));
      },
    );
    return this.families[family];
  }

  /** Decorative icon faces. Icons are painted as outlines and carry no text. */
  iconFace(name) {
    if (!this.icons.has(name)) {
      const bytes = this.files.get(`${name}.otf`);
      if (!bytes) throw new Error(`Unknown icon face ${name}`);
      this.icons.set(
        name,
        new ProofFace(name.replace(/[^A-Za-z0-9]/g, ""), bytes),
      );
    }
    return this.icons.get(name);
  }

  prepare(request) {
    if (request.document) {
      const fixture = request.document;
      this.job = new DocumentJob({
        language: fixture.tag,
        form: fixture.form,
        direction: fixture.tag.startsWith("ar") ? "rtl" : "ltr",
        page: pageSize("a4"),
        metadata: { title: fixture.title, author: fixture.author },
        faces: { ...this.faces, latin: this.latin("Inter") },
        iconFace: (name) => this.iconFace(name),
      });
      return fixtureSource(this.job, fixture);
    }
    const { job, source } = buildResume(
      request.resume,
      (family) => ({ ...this.faces, latin: this.latin(family) }),
      (name) => this.iconFace(name),
    );
    this.job = job;
    return source;
  }

  async export(dvi, diagnostics) {
    const job = this.job;
    try {
      return await exportPdf(dvi, job, diagnostics);
    } finally {
      this.job = null;
    }
  }
}
