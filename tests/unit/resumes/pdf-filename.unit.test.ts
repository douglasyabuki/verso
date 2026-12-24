import { expect, it } from "vitest";

import {
  commitScopeRequest,
  type CommittedHead,
  sameScopedValues,
} from "@/lib/career/commit";
import { draftChanges } from "@/lib/career/draft-changes";
import {
  applyScope,
  readScope,
  resumeDetailsDraftSchema,
  validateDocument,
} from "@/lib/career/model";
import {
  automaticPdfBase,
  customPdfBase,
  PDF_BASE_BYTES,
  pdfBaseProblem,
  pdfBaseSchema,
  resumePdfBase,
  versionPdfFilename,
} from "@/lib/career/pdf-filename";
import {
  previewCheckpoint,
  projectPreview,
} from "@/lib/career/preview-projection";
import { snapshotPdfBase } from "@/lib/career/versions";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";

const size = (value: string) => new TextEncoder().encode(value).byteLength;
const character = String.fromCodePoint;

it("joins the profile and resume names, keeping case and every script", () => {
  expect(automaticPdfBase("Douglas Yabuki", "Resume")).toBe(
    "Douglas-Yabuki-Resume",
  );
  expect(automaticPdfBase("  José  O'Brien ", "Front/End: 2026")).toBe(
    "José-O-Brien-Front-End-2026",
  );
  expect(automaticPdfBase("山田 太郎", "履歴書")).toBe("山田-太郎-履歴書");
  expect(automaticPdfBase("محمد علي", "سيرة")).toBe("محمد-علي-سيرة");
  // Decomposed input is stored composed.
  expect(automaticPdfBase(`Jose${character(0x301)}`, "CV")).toBe(
    `Jos${character(0xe9)}-CV`,
  );
  expect(automaticPdfBase("", "Backend")).toBe("Backend");
  expect(automaticPdfBase("Ana", "…")).toBe("Ana-Resume");
  // A variation selector without its emoji is not a word.
  expect(automaticPdfBase("", `${character(0x2764, 0xfe0f)} CV`)).toBe("CV");
  for (const name of ["", "?!", "CON", "nul", "LPT1"])
    expect(automaticPdfBase("", name)).toBe("Resume");
});

it("shortens long names between characters and within the byte limit", () => {
  const long = automaticPdfBase("名".repeat(200), "Resume");
  expect(long).toBe("名".repeat(60));
  expect(size(long)).toBe(PDF_BASE_BYTES);
  // The cut lands on a hyphen, which is dropped.
  expect(automaticPdfBase("a".repeat(179), "Resume")).toBe("a".repeat(179));
  // A letter that would lose its mark is left out.
  const marked = `q${character(0x323)}`;
  const cut = automaticPdfBase("a".repeat(179) + marked, "Resume");
  expect(cut).toBe("a".repeat(179));
  // Astral letters are never split into surrogates.
  const astral = automaticPdfBase(character(0x20000).repeat(100), "");
  expect(astral).toBe(character(0x20000).repeat(45));
  expect(astral.isWellFormed()).toBe(true);
  // One letter with more marks than fit has no usable prefix.
  expect(automaticPdfBase("", `q${character(0x323).repeat(200)}`)).toBe(
    "Resume",
  );
  for (const base of [long, cut, astral])
    expect(pdfBaseProblem(base)).toBeUndefined();
});

it("accepts one custom .pdf and rejects unsafe names", () => {
  expect(customPdfBase("  Ana.PDF ")).toBe("Ana");
  expect(customPdfBase("Ana v1.2")).toBe("Ana v1.2");
  expect(pdfBaseProblem(customPdfBase("Ana.pdf"))).toBeUndefined();
  const unsafe = [
    "",
    "   ",
    ".pdf",
    ".",
    "...",
    "Ana.",
    "Ana.pdf.",
    "a/b",
    "a\\b",
    ...'<>:"|?*'.split("").map((char) => `a${char}b`),
    "con",
    "CON.final",
    "Com1",
    "lpt²",
    "NUL .x",
    `a${character(9)}b`,
    `a${character(0x202e)}fdp`,
    `a${character(0x200f)}b`,
    `a${character(0x2066)}b`,
    `a${character(0xd800)}b`,
    "Ana.pdf.pdf",
    "Ana.PDF .pdf",
    "é".repeat(91),
  ];
  for (const entered of unsafe)
    expect(pdfBaseProblem(customPdfBase(entered)), entered).toBeTruthy();
  for (const entered of ["é".repeat(90), "Console", "COM10", "👩‍💻 CV"])
    expect(pdfBaseProblem(customPdfBase(entered)), entered).toBeUndefined();
  // Stored names are already normalized.
  for (const stored of ["Ana.pdf", " Ana", `Jose${character(0x301)}`])
    expect(pdfBaseSchema.safeParse(stored).success).toBe(false);
});

it("dates version downloads by the UTC day on every device", () => {
  const near = "2026-12-24T23:59:59.999Z";
  const zone = process.env.TZ;
  try {
    for (const next of ["Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = next;
      expect(versionPdfFilename("Ana-Resume", near, true)).toBe(
        "Ana-Resume-2026-12-24.pdf",
      );
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  expect(versionPdfFilename("Ana-Resume", near)).toBe("Ana-Resume.pdf");
  const longest = versionPdfFilename("é".repeat(90), near, true);
  expect(size(longest)).toBeLessThanOrEqual(255);
});

it("names older versions from their frozen snapshot", () => {
  const input = { language: "en-US", name: "Ana Souza" };
  expect(snapshotPdfBase({ name: "Application", input })).toBe(
    "Ana-Souza-Application",
  );
  expect(snapshotPdfBase({})).toBe("Resume");
});

function workspace() {
  const { document, resume } = showcaseWorkspace();
  const head: CommittedHead = {
    workspaceId: "workspace",
    revision: 1,
    generation: 0,
    document,
  };
  const scope = `resume-details/${resume.id}`;
  return { head, resume, scope, baseline: readScope(document, scope) };
}

it("saves a normalized filename, clears it on Undo and fences older drafts", () => {
  const { head, resume, scope, baseline } = workspace();
  expect(baseline).not.toHaveProperty("pdfFilename");
  expect(baseline).not.toHaveProperty("appendVersionCaptureDate");
  const values = {
    ...(baseline as object),
    pdfFilename: { mode: "custom", base: " Ana.pdf " },
    appendVersionCaptureDate: true,
  };
  const request = {
    workspaceId: "workspace",
    generation: 0,
    scope,
    baseline,
    values,
  };
  const decision = commitScopeRequest(head, request);
  if (!decision.ok) throw new Error(decision.message);
  const saved = decision.head.document;
  expect(saved.resumes[0].pdfFilename).toEqual({ mode: "custom", base: "Ana" });
  expect(resumePdfBase(saved, saved.resumes[0])).toBe("Ana");
  // History keeps the entered values, which still match what was saved.
  expect(sameScopedValues(scope, readScope(saved, scope), values)).toBe(true);
  // An older draft has no filename in its baseline, so it cannot clear one.
  expect(
    commitScopeRequest(decision.head, { ...request, values: baseline }),
  ).toMatchObject({ ok: false, reason: "conflict" });
  const undone = applyScope(saved, scope, baseline);
  expect(undone).toEqual(applyScope(head.document, scope, baseline));
  expect(undone.resumes[0]).not.toHaveProperty("pdfFilename");
  // Older drafts still save over a resume without filename settings.
  expect(
    commitScopeRequest(head, {
      ...request,
      values: { ...(baseline as object), name: "Renamed" },
    }),
  ).toMatchObject({ ok: true });
  expect(resume.name).not.toBe("Renamed");
});

it("rejects an unsafe filename on Save while the form still shows it", () => {
  const { head, scope, baseline } = workspace();
  const values = {
    ...(baseline as object),
    pdfFilename: { mode: "custom", base: "a/b" },
  };
  expect(() => applyScope(head.document, scope, values)).toThrow(
    /Remove these characters/,
  );
  expect(resumeDetailsDraftSchema.safeParse(values).success).toBe(true);
  const document = structuredClone(head.document);
  document.resumes[0].pdfFilename = { mode: "custom", base: "Ana.pdf" };
  expect(() => validateDocument(document)).toThrow();
});

it("treats omitted filename settings as Automatic and unchecked", () => {
  const { scope, baseline } = workspace();
  const explicit = {
    ...(baseline as object),
    pdfFilename: { mode: "automatic" },
    appendVersionCaptureDate: false,
  };
  expect(sameScopedValues(scope, baseline, explicit)).toBe(true);
  const labels = { language: "en-US" };
  expect(draftChanges({ scope, baseline, values: explicit }, labels)).toEqual(
    [],
  );
  const values = {
    ...explicit,
    pdfFilename: { mode: "custom", base: "Ana" },
    appendVersionCaptureDate: true,
  };
  expect(draftChanges({ scope, baseline, values }, labels)).toEqual([
    {
      label: "PDF filename",
      kind: "Changed",
      before: "Automatic",
      after: "Custom: Ana.pdf",
    },
    {
      label: "Add capture date to version downloads",
      kind: "Changed",
      before: "No",
      after: "Yes",
    },
  ]);
});

it("keeps filename settings out of the renderer projection", async () => {
  const { head, resume } = workspace();
  const project = async () =>
    projectPreview(
      structuredClone(head.document),
      structuredClone(resume),
      null,
      null,
      previewCheckpoint(() => true),
    );
  const before = await project();
  resume.pdfFilename = { mode: "custom", base: "Ana" };
  resume.appendVersionCaptureDate = true;
  const after = await project();
  expect([...after.keys()]).toEqual([...before.keys()]);
  // Their bytes still count toward the workspace limit.
  expect(Number(after.get("outsideBytes"))).toBeGreaterThan(
    Number(before.get("outsideBytes")),
  );
});
