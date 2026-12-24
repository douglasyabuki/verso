import { describe, expect, it } from "vitest";

import { draftChanges } from "@/lib/career/draft-changes";
import { type EntryLayouts, sectionKeep } from "@/lib/career/entry-layout";
import {
  createCareerDocument,
  createEntry,
  parsePortable,
  previewResumeScope,
} from "@/lib/career/model";
import {
  draftAge,
  hasDraftChanges,
  newestFirst,
  recoveryForScope,
} from "@/lib/career/recovery";
import { createResume } from "@/lib/career/resumes";
import type { CareerDraft } from "@/types-and-constants/career";

const now = Date.parse("2026-11-20T12:00:00.000Z");

it("recovers malformed colors for correction and omits case-only color diffs", () => {
  const document = createCareerDocument();
  const resume = createResume(document, "en-US");
  const baseline = { ...resume.layout, linkColor: "#225ea8" };
  const values = { ...baseline, linkColor: "#225EA8", bodyColor: "#123" };
  const saved = {
    ...draft("color-draft", `resume-layout/${resume.id}`),
    baseline,
    values,
  };
  const recovery = parsePortable(
    JSON.stringify({
      format: "verso.recovery",
      schemaVersion: 1,
      template: document.template,
      exportedAt: new Date(now).toISOString(),
      sourceWorkspaceId: saved.workspaceId,
      drafts: [saved],
    }),
    "recovery",
  );
  expect(recovery).toMatchObject({ drafts: [saved] });
  expect(draftChanges(saved, { language: "en-US" })).toEqual([
    {
      label: "Body text color",
      kind: "Changed",
      before: "template-default",
      after: "#123",
    },
  ]);
  expect(() =>
    previewResumeScope(document, resume, "resume-layout", values),
  ).toThrow();
  expect(
    previewResumeScope(document, resume, "resume-layout", {
      ...values,
      bodyColor: "#252525",
    }).layout,
  ).toMatchObject({ bodyColor: "#252525", linkColor: "#225EA8" });
});

it("omits field color diffs that differ only in letter case", () => {
  const document = createCareerDocument();
  const resume = createResume(document, "en-US");
  const section = document.sections[0];
  const layout = (hex: string) => ({
    ...resume.layout,
    entryLayouts: {
      version: 1,
      sections: [
        {
          sectionId: section.id,
          rule: "standard",
          defaults: "standard",
          colors: { organization: hex },
          defaultColors: { organization: hex },
        },
      ],
      entries: [],
      entryColors: [
        { sectionId: section.id, entryId: "entry", colors: { title: hex } },
      ],
    },
  });
  const saved = {
    ...draft("field-colors", `resume-layout/${resume.id}`),
    baseline: layout("#1e3a5f"),
    values: layout("#1E3A5F"),
  };
  expect(draftChanges(saved, { language: "en-US" })).toEqual([]);
  expect(
    draftChanges({ ...saved, values: layout("#115E59") }, { language: "en-US" })
      .length,
  ).toBeGreaterThan(0);
  // Draft bytes are compared, never rewritten.
  expect(saved.baseline.entryLayouts.sections[0].colors.organization).toBe(
    "#1e3a5f",
  );
});

function draft(
  draftId: string,
  scope: string,
  updatedAt?: string,
): CareerDraft {
  return {
    draftId,
    draftVersion: 2,
    workspaceId: "workspace",
    scope,
    baseline: null,
    baselineRevision: 1,
    generation: 0,
    values: null,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

describe("draft age", () => {
  it("describes recent, older, and unknown write times", () => {
    expect(draftAge("2026-11-20T11:59:30.000Z", now, "en")).toBe("just now");
    expect(draftAge("2026-11-20T11:55:00.000Z", now, "en")).toBe(
      "5 minutes ago",
    );
    expect(draftAge("2026-11-19T12:00:00.000Z", now, "en")).toBe("yesterday");
    expect(draftAge(undefined, now, "en")).toBe("time unknown");
    expect(draftAge("not a date", now, "en")).toBe("time unknown");
  });
});

describe("recovery changes", () => {
  const labels = { language: "en-US", sectionKind: "experience" } as const;

  it("shows a bold-only change in the summary recovery review", () => {
    const wording = { text: "Delivery", emphasis: false, href: "" };
    expect(
      draftChanges(
        {
          scope: "summary",
          baseline: { wording: { "en-US": [wording] } },
          values: { wording: { "en-US": [{ ...wording, bold: true }] } },
        },
        labels,
      ),
    ).toEqual([
      {
        label: "Summary",
        kind: "Changed",
        before: "Delivery",
        after: "Bold: Delivery",
      },
    ]);
  });

  it("shows a changed field using its editor label and a clear as an explicit value", () => {
    const baseline = createEntry("experience");
    baseline.fields[0].wording["en-US"] = "Engineer";
    baseline.fields[1].wording["en-US"] = "CSG";
    const values = structuredClone(baseline);
    values.fields[0].wording["en-US"] = "Senior Engineer";
    expect(
      draftChanges({ scope: "entry/role", baseline, values }, labels),
    ).toEqual([
      {
        label: "Title",
        kind: "Changed",
        before: "Engineer",
        after: "Senior Engineer",
      },
    ]);
    values.fields[0].wording["en-US"] = "";
    expect(
      draftChanges({ scope: "entry/role", baseline, values }, labels),
    ).toEqual([
      { label: "Title", kind: "Cleared", before: "Engineer", after: "Cleared" },
    ]);
  });

  it("identifies additions and removals without relisting unchanged collection items", () => {
    const unchanged = {
      id: "unchanged",
      name: "General",
      url: "https://example.com",
    };
    const baseline = {
      links: [unchanged, { id: "old", name: "Retired link" }],
    };
    const values = { links: [{ id: "new", name: "Portfolio" }, unchanged] };
    expect(
      draftChanges({ scope: "profile", baseline, values }, labels),
    ).toEqual([
      {
        label: "Links",
        kind: "Removed",
        before: "Retired link",
        after: "Removed",
      },
      {
        label: "Links",
        kind: "Added",
        before: "Not present",
        after: "Portfolio",
      },
    ]);
  });

  it("summarizes reordered entries without exposing IDs or shifted neighbors", () => {
    const names = { a: "Alpha", b: "Beta", c: "Gamma" } as Record<
      string,
      string
    >;
    expect(
      draftChanges(
        {
          scope: "entries/experience",
          baseline: ["a", "b", "c"],
          values: ["c", "a", "b"],
        },
        { ...labels, reference: (id) => names[id] },
      ),
    ).toEqual([
      {
        label: "Entry order",
        kind: "Reordered",
        before: "Gamma (position 3)",
        after: "Gamma (position 1)",
      },
    ]);
  });

  it("omits reverted wording and draft metadata", () => {
    const baseline = {
      id: "entry",
      fields: [],
      updatedAt: "old",
      name: "Same",
    };
    const values = { ...baseline, updatedAt: "new", operationId: "prepared" };
    expect(
      draftChanges({ scope: "entry/role", baseline, values }, labels),
    ).toEqual([]);
    expect(
      draftChanges(
        {
          scope: "summary",
          baseline: { wording: { "en-US": "Same" } },
          values: {
            wording: { "en-US": [{ text: "Same", emphasis: false, href: "" }] },
          },
        },
        labels,
      ),
    ).toEqual([]);
  });
});

describe("unchanged drafts", () => {
  const baseline = { heading: {}, wording: { "en-US": "Saved" } };
  const changed = (
    values: unknown,
    scope = "summary",
    from: unknown = baseline,
  ) => hasDraftChanges({ scope, baseline: from, values });

  it("ignores reverted values and blank wording but keeps real edits", () => {
    expect(changed(structuredClone(baseline))).toBe(false);
    expect(changed({ ...baseline, heading: { "en-US": "" } })).toBe(false);
    expect(changed({ ...baseline, wording: { "en-US": "" } })).toBe(true);
    expect(changed({ ...baseline, wording: { "en-US": "Edited" } })).toBe(true);
    expect(changed({ name: "" }, "new-entry/a/b", null)).toBe(true);
    expect(changed({ title: "" }, "resume-wording/a", {})).toBe(true);
  });

  it("keeps a prepared Save whose outcome can be unknown", () => {
    expect(
      hasDraftChanges({
        scope: "summary",
        baseline,
        values: baseline,
        operationId: "prepared",
      }),
    ).toBe(true);
  });
});

describe("recovery ordering", () => {
  it("lists newest writes first and untimed drafts last", () => {
    const old = draft("old", "profile", "2026-11-20T10:00:00.000Z");
    const untimed = draft("untimed", "profile");
    const recent = draft("recent", "summary", "2026-11-20T11:00:00.000Z");
    expect(
      newestFirst([old, untimed, recent]).map((item) => item.draftId),
    ).toEqual(["recent", "old", "untimed"]);
  });

  it("offers the newest other draft for the open scope only", () => {
    const old = draft("old", "profile", "2026-11-20T10:00:00.000Z");
    const recent = draft("recent", "profile", "2026-11-20T11:00:00.000Z");
    const other = draft("other", "summary", "2026-11-20T11:30:00.000Z");
    expect(recoveryForScope([old, recent, other], "profile")?.draftId).toBe(
      "recent",
    );
    expect(
      recoveryForScope([old, recent, other], "profile", "recent")?.draftId,
    ).toBe("old");
    expect(recoveryForScope([other], "profile")).toBeNull();
  });
});

describe("page breaks in backups and recovery", () => {
  const layout = (
    sectionId: string,
    keep?: "entries" | "section",
  ): EntryLayouts => ({
    version: 1,
    sections: [
      {
        sectionId,
        rule: "standard",
        defaults: "standard",
        colors: { title: "black" },
        ...(keep && { keep }),
      },
    ],
    entries: [],
  });

  it("loads a backup without page breaks as Automatic, unchanged, and round-trips a kept section", () => {
    const document = createCareerDocument();
    const section = document.sections[0];
    const resume = createResume(document, "en-US");
    resume.layout.entryLayouts = layout(section.id);
    document.resumes = [resume];
    const envelope = {
      format: "verso.workspace",
      template: document.template,
      schemaVersion: 2,
      workspaceId: "workspace",
      exportedAt: new Date(now).toISOString(),
      document,
    };
    const load = () => {
      const loaded = parsePortable(JSON.stringify(envelope), "workspace");
      if (!("document" in loaded)) throw new Error("Expected a workspace.");
      return loaded;
    };
    expect(load()).toEqual(envelope);
    const kept = load().document.resumes[0].layout.entryLayouts;
    expect(sectionKeep(kept, section.id)).toBeUndefined();
    expect(kept?.sections[0]).not.toHaveProperty("keep");

    resume.layout.entryLayouts = layout(section.id, "section");
    expect(
      sectionKeep(load().document.resumes[0].layout.entryLayouts, section.id),
    ).toBe("section");
  });

  it("recovers a page-break draft and lists Automatic as the cleared value", () => {
    const document = createCareerDocument();
    const section = document.sections[0];
    const resume = createResume(document, "en-US");
    const saved = {
      ...draft("page-breaks", `resume-layout/${resume.id}`),
      baseline: { ...resume.layout, entryLayouts: layout(section.id) },
      values: {
        ...resume.layout,
        entryLayouts: layout(section.id, "entries"),
      },
    };
    const recovery = parsePortable(
      JSON.stringify({
        format: "verso.recovery",
        schemaVersion: 1,
        template: document.template,
        exportedAt: new Date(now).toISOString(),
        sourceWorkspaceId: saved.workspaceId,
        drafts: [saved],
      }),
      "recovery",
    );
    expect(recovery).toMatchObject({ drafts: [saved] });
    expect(draftChanges(saved, { language: "en-US" })).toEqual([
      expect.objectContaining({
        label: expect.stringMatching(/· Page breaks$/),
        kind: "Changed",
        before: "Automatic",
        after: "Keep each entry together",
      }),
    ]);
    expect(
      draftChanges(
        { ...saved, baseline: saved.values, values: saved.baseline },
        { language: "en-US" },
      ),
    ).toEqual([
      expect.objectContaining({
        before: "Keep each entry together",
        after: "Automatic",
      }),
    ]);
    expect(
      previewResumeScope(document, resume, "resume-layout", saved.values).layout
        ?.entryLayouts?.sections[0].keep,
    ).toBe("entries");
  });
});

describe("project link gaps in backups and recovery", () => {
  const projects = (gapPt?: number | string, defaultGapPt?: number) => ({
    version: 1,
    sections: [
      {
        sectionId: "projects",
        rule: "standard",
        defaults: "standard",
        ...(gapPt !== undefined && { linkAppearance: { gapPt } }),
        ...(defaultGapPt !== undefined && {
          defaultLinkAppearance: {
            arrangement: "side-by-side",
            gapPt: defaultGapPt,
          },
        }),
      },
    ],
    entries: [],
  });
  const setup = () => {
    const document = createCareerDocument();
    const section = document.sections.find(({ kind }) => kind === "projects")!;
    section.id = "projects";
    const resume = createResume(document, "en-US");
    document.resumes = [resume];
    return { document, resume };
  };

  it("round-trips a gap kept while Stacked in the current workspace format", () => {
    const { document, resume } = setup();
    resume.layout.entryLayouts = projects(6, 8) as EntryLayouts;
    const envelope = {
      format: "verso.workspace",
      template: document.template,
      schemaVersion: 2,
      workspaceId: "workspace",
      exportedAt: new Date(now).toISOString(),
      document,
    };
    expect(parsePortable(JSON.stringify(envelope), "workspace")).toEqual(
      envelope,
    );
  });

  it("recovers an unfinished gap for correction and lists current and frozen changes", () => {
    const { document, resume } = setup();
    const saved = {
      ...draft("link-gap", `resume-layout/${resume.id}`),
      baseline: { ...resume.layout, entryLayouts: projects(6) },
      values: { ...resume.layout, entryLayouts: projects("1.", 8) },
    };
    const exported = (drafts: unknown[]) =>
      JSON.stringify({
        format: "verso.recovery",
        schemaVersion: 1,
        template: document.template,
        exportedAt: new Date(now).toISOString(),
        sourceWorkspaceId: saved.workspaceId,
        drafts,
      });
    expect(parsePortable(exported([saved]), "recovery")).toMatchObject({
      drafts: [saved],
    });
    expect(draftChanges(saved, { language: "en-US" })).toEqual([
      expect.objectContaining({
        label: expect.stringMatching(/· Between links \(pt\)$/),
        before: "6",
        after: "1.",
      }),
      expect.objectContaining({
        label: expect.stringMatching(/· Default Link arrangement$/),
      }),
      expect.objectContaining({
        label: expect.stringMatching(/· Default Between links \(pt\)$/),
        before: "Auto",
        after: "8",
      }),
    ]);
    expect(() =>
      previewResumeScope(document, resume, "resume-layout", saved.values),
    ).toThrow();
    // A committed baseline never holds unfinished input.
    expect(() =>
      parsePortable(
        exported([{ ...saved, baseline: saved.values }]),
        "recovery",
      ),
    ).toThrow();
  });
});
