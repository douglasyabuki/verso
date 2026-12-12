import { describe, expect, it } from "vitest";

import {
  effectiveEntryRule,
  entryArrangements,
  type EntryItem,
  type EntryLine,
  entryRuleError,
  findPlacement,
  moveEntryField,
  moveEntryItem,
} from "@/lib/career/entry-layout";
import {
  entryRuleMappings,
  layoutAppearance,
  layoutFromPreset,
  unboundEntryRules,
} from "@/lib/career/layout";
import {
  applyScope,
  createCareerDocument,
  createEntry,
  parsePortable,
  previewResumeScope,
  validateDocument,
} from "@/lib/career/model";
import { resolveResumeOutput } from "@/lib/career/render-input";
import {
  copyResume,
  createResume,
  updateEntryChoices,
} from "@/lib/career/resumes";
import {
  captureStarter,
  detailsForNewEntries,
  prepareStarterResume,
} from "@/lib/career/starters";
import type {
  CareerDocument,
  CareerSection,
} from "@/types-and-constants/career";

function fixture(kind: CareerSection["kind"], language = "en-US") {
  const document = createCareerDocument(language);
  document.profile.fields[0].wording[language] = "Alex Example";
  const section: CareerSection =
    document.sections.find((section) => section.kind === kind) ??
    ({
      id: "new-section",
      name: "Example section",
      kind,
      icon: "languages",
      archived: false,
      heading: {},
      entries: [],
    } satisfies CareerSection);
  if (!document.sections.includes(section)) document.sections.push(section);
  section.heading[language] = "Example";
  const entry = createEntry(kind);
  const field = (key: string, value: string) => {
    const field = entry.fields.find((field) => field.key === key)!;
    if (field.type === "text") field.wording[language] = value;
    else field.fact = value;
    return field.id;
  };
  field(kind === "education" ? "degree" : "title", "Example title");
  section.entries.push(entry);
  const resume = createResume(document, language);
  document.resumes.push(resume);
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map((field) => field.id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  const arrange = (rule: EntryItem[]) => {
    resume.layout.entryLayouts = {
      version: 1,
      sections: [{ sectionId: section.id, rule, defaults: "standard" }],
      entries: [],
    };
  };
  return { document, section, entry, resume, field, arrange };
}

function output(document: CareerDocument) {
  const result = resolveResumeOutput(document, document.resumes[0].id, 1);
  expect(result.issues).toEqual([]);
  return result.input!.sections[0].entries;
}

describe("entry arrangements", () => {
  it("does not revive dormant language selections in either layout, and replaces both lists across all entries on first inclusion", () => {
    const { document, section, entry, resume, arrange } = fixture("languages");
    const second = createEntry("languages");
    second.fields[0].wording["en-US"] = "Second language";
    section.entries.push(second);
    for (const [index, item] of [entry, second].entries()) {
      item.achievements.push({
        id: `detail-${index}`,
        wording: { "en-US": `Detail ${index}` },
        archived: false,
      });
      item.links.push({
        id: `link-${index}`,
        label: { "en-US": `Link ${index}` },
        url: `https://example.com/${index}`,
        archived: false,
      });
    }
    const current = resume.selection[0];
    current.entryIds.push(second.id);
    current.fieldIds.push(second.fields[0].id);
    current.achievementIds = ["detail-0", "detail-1"];
    current.linkIds = ["link-0", "link-1"];
    second.achievements[0].archived = true;
    expect(output(document)).toEqual([
      { lead: "Example title" },
      { lead: "Second language" },
    ]);
    arrange(entryArrangements("languages").choices[0].rule);
    expect(
      output(document).flatMap((entry) => entry.rows?.map((row) => row.type)),
    ).toEqual(["inline", "inline"]);
    const optedIn = updateEntryChoices(
      current,
      "languages",
      "achievementIds",
      new Set(["detail-0"]),
      ["detail-0"],
    );
    const scope = `resume-content/${resume.id}`;
    const saved = applyScope(document, scope, { selection: [optedIn] });
    expect(saved.resumes[0].selection[0]).toMatchObject({
      languageItemsExplicit: true,
      achievementIds: ["detail-0"],
      linkIds: [],
    });
    expect(
      output(saved).map((entry) => entry.rows?.map((row) => row.type)),
    ).toEqual([["inline", "details"], ["inline"]]);
    const undone = applyScope(saved, scope, { selection: [current] });
    expect(
      undone.resumes[0].selection[0].languageItemsExplicit,
    ).toBeUndefined();
    expect(undone.resumes[0].selection[0].achievementIds).toEqual([
      "detail-0",
      "detail-1",
    ]);
    expect(
      output(undone).flatMap((entry) => entry.rows?.map((row) => row.type)),
    ).toEqual(["inline", "inline"]);
    const pickedLink = updateEntryChoices(
      optedIn,
      "languages",
      "linkIds",
      new Set(["link-1"]),
      ["link-1"],
    );
    saved.resumes[0].selection = [pickedLink];
    delete saved.resumes[0].layout.entryLayouts;
    expect(output(saved)).toEqual([
      { lead: "Example title", achievements: ["Detail 0"] },
      {
        lead: "Second language",
        links: [{ label: "Link 1", url: "https://example.com/1" }],
      },
    ]);
    const removed = updateEntryChoices(
      optedIn,
      "languages",
      "achievementIds",
      new Set(["detail-0"]),
      [],
    );
    expect(removed.languageItemsExplicit).toBe(true);
    expect(
      detailsForNewEntries(section, { ...removed, entryIds: [entry.id] }, [
        entry.id,
        second.id,
      ]),
    ).toMatchObject({ achievementIds: [], linkIds: [] });
  });

  it.each([
    ["en-US", "Issued", "Expires"],
    ["pt-BR", "Emitido em", "Expira em"],
    ["ar-SA", "صدر في", "ينتهي في"],
  ])(
    "labels credential dates for %s in either arrangement only when Layout turns labels on",
    (tag, caption1, caption2) => {
      const { document, resume, field, arrange } = fixture(
        "certifications",
        tag,
      );
      const issue = field("issued", "2025-06");
      field("expires", "2028");
      field("score", "94/100");
      field("credential", "AT-4821");
      expect(output(document)[0].details?.map(({ text }) => text)).toEqual([
        "AT-4821",
        "2025-06",
        "2028",
        "94/100",
      ]);
      resume.layout.credentialDateCaptions = "on";
      expect(output(document)[0].details?.map(({ text }) => text)).toEqual([
        "AT-4821",
        `${caption1} 2025-06`,
        `${caption2} 2028`,
        "94/100",
      ]);
      arrange(entryArrangements("certifications").choices[1].rule);
      expect(JSON.stringify(output(document))).toContain(`${caption2} 2028`);
      resume.selection[0].fieldIds = resume.selection[0].fieldIds.filter(
        (id) => id !== issue,
      );
      expect(JSON.stringify(output(document))).not.toContain(caption1);
      resume.overrides["@credential-expires"] = "Validity";
      expect(JSON.stringify(output(document))).toContain("Validity 2028");
      resume.layout.credentialDateCaptions = "off";
      expect(JSON.stringify(output(document))).not.toContain("Validity");
    },
  );

  it("prints dates for uncatalogued tags while caption wording is empty", () => {
    const { document, field, resume } = fixture("certifications", "x-work");
    resume.layout.credentialDateCaptions = "on";
    field("issued", "2025-06-09");
    field("expires", "2026");
    expect(output(document)[0].details?.map(({ text }) => text)).toEqual([
      "2025-06-09",
      "2026",
    ]);
    resume.overrides["@credential-issued"] = "Awarded";
    expect(output(document)[0].details?.map(({ text }) => text)).toEqual([
      "Awarded 2025-06-09",
      "2026",
    ]);
  });

  it("omits empty slots, uses a lone end group’s alignment and places unassigned selected values once in order", () => {
    const { document, entry, resume, field, arrange } = fixture("custom");
    field("start", "2021-04");
    field("end", "2024-07-12");
    field("organization", "Community Lab");
    field("url", "https://example.com/program");
    entry.links.push({
      id: "program",
      url: "https://example.com/program",
      label: { "en-US": "Program website" },
      archived: false,
    });
    resume.selection[0].linkIds = ["program"];
    arrange([
      {
        id: "example",
        type: "line",
        separator: "comma",
        start: [{ fieldKey: "location", style: "secondary" }],
        end: [
          { fieldKey: "title", style: "title" },
          { fieldKey: "url", style: "secondary" },
          { fieldKey: "dateRange", style: "secondary" },
        ],
      },
      {
        id: "empty",
        type: "line",
        separator: "dot",
        start: [],
        end: [],
        centered: true,
      },
    ]);
    expect(output(document)[0].rows).toEqual([
      {
        type: "inline",
        alignment: "end",
        start: {
          separator: "comma",
          fields: [
            { style: "title", text: "Example title" },
            {
              style: "secondary",
              text: "2021-04 – 2024-07-12",
              direction: "ltr",
            },
          ],
        },
      },
      {
        type: "inline",
        alignment: "start",
        start: {
          separator: "space",
          fields: [{ style: "subtitle", text: "Community Lab" }],
        },
      },
      {
        type: "links",
        items: [
          { url: "https://example.com/program", label: "Program website" },
        ],
      },
    ]);
    const scope = `resume-layout/${resume.id}`;
    const saved = applyScope(document, scope, resume.layout);
    expect(saved.resumes[0].layout.entryLayouts?.sections[0].rule).toHaveLength(
      1,
    );
  });

  it("retains independent overrides through preset remapping, duplication and starter creation", () => {
    const { document, resume, section, entry, arrange } = fixture("custom");
    section.name = "Volunteering";
    const sectionRule = entryArrangements("custom").choices[1].rule;
    arrange(sectionRule);
    resume.layout.entryLayouts!.entries.push({
      sectionId: section.id,
      entryId: entry.id,
      rule: "standard",
    });
    const preset = layoutAppearance(resume.layout, document.sections);
    expect(
      entryRuleMappings(preset, [
        { ...section, id: "other", name: "Community Service" },
      ]),
    ).toEqual([""]);
    expect(
      unboundEntryRules(preset, [
        { ...section, id: "other", name: "Community Service" },
      ]),
    ).toEqual(["Volunteering"]);
    const mapped = layoutFromPreset(
      preset,
      [
        ...document.sections,
        { ...section, id: "other", name: "Community Service", entries: [] },
      ],
      resume.layout,
      ["other"],
    );
    expect(effectiveEntryRule(mapped.entryLayouts, "other")).toEqual(
      sectionRule,
    );
    expect(mapped.entryLayouts?.sections[0].defaults).toEqual(sectionRule);
    expect(mapped.entryLayouts?.entries).toEqual(
      resume.layout.entryLayouts?.entries,
    );
    const copy = copyResume(resume);
    copy.layout.entryLayouts!.entries.length = 0;
    expect(resume.layout.entryLayouts?.entries).toHaveLength(1);
    const prepared = prepareStarterResume(
      document,
      captureStarter(document, resume),
      ["new"],
      resume.language,
    );
    expect(
      effectiveEntryRule(
        prepared.resume.layout.entryLayouts,
        prepared.sections[0].id,
      ),
    ).toEqual(sectionRule);
    expect(prepared.resume.layout.entryLayouts?.entries).toHaveLength(0);
  });

  it("rejects foreign owners, duplicate slots and unknown imported versions", () => {
    const { document, resume, section, arrange } = fixture("experience");
    arrange([
      {
        id: "row",
        type: "line",
        separator: "dot",
        start: [{ fieldKey: "title", style: "title" }],
        end: [{ fieldKey: "title", style: "secondary" }],
      },
    ]);
    expect(() =>
      previewResumeScope(document, resume, "resume-layout", resume.layout),
    ).toThrow(/one line only/);
    arrange([]);
    resume.layout.entryLayouts!.entries.push({
      sectionId: section.id,
      entryId: "foreign",
      rule: "standard",
    });
    expect(() => validateDocument(document)).toThrow(/owning section/);
    const draft = {
      draftId: "draft",
      draftVersion: 1,
      workspaceId: "workspace",
      generation: 0,
      baselineRevision: 1,
      scope: `resume-layout/${resume.id}`,
      baseline: null,
      values: {
        ...resume.layout,
        entryLayouts: { version: 2, sections: [], entries: [] },
      },
    };
    expect(() =>
      parsePortable(
        JSON.stringify({
          format: "verso.recovery",
          schemaVersion: 1,
          template: document.template,
          exportedAt: "2026-12-11T00:00:00.000Z",
          sourceWorkspaceId: "workspace",
          drafts: [draft],
        }),
        "recovery",
      ),
    ).toThrow(/expected 1/);
  });

  it("binds preset arrangements by name, then by the only section of a kind", () => {
    const { document, resume, section, arrange } = fixture("experience");
    section.name = "Work";
    arrange(entryArrangements("experience").choices[1].rule);
    const preset = layoutAppearance(resume.layout, document.sections);
    const renamed = { ...section, name: "Employment" };
    expect(entryRuleMappings(preset, [renamed])).toEqual([section.id]);
    expect(
      entryRuleMappings(preset, [renamed, { ...renamed, id: "second" }]),
    ).toEqual([""]);
    expect(
      entryRuleMappings(preset, [{ ...renamed, id: "second" }, section]),
    ).toEqual([section.id]);
  });

  it("moves lines and fields with the same operations for drag and buttons, treating invalid moves as no-ops", () => {
    const items = entryArrangements("experience").choices[1].rule;
    expect(items.map(({ id }) => id)).toEqual([
      "heading",
      "subheading",
      "details",
      "links",
    ]);
    expect(moveEntryItem(items, "heading", 0)).toBe(items);
    expect(moveEntryItem(items, "heading", 9)).toBe(items);
    expect(moveEntryItem(items, "subheading", 0)[0].id).toBe("subheading");
    const moved = moveEntryField(items, "location", {
      type: "line",
      lineId: "subheading",
      side: "end",
      index: 0,
    });
    expect(moved[1]).toMatchObject({
      end: [
        { fieldKey: "location", style: "secondary" },
        { fieldKey: "dateRange" },
      ],
    });
    expect(moved[0]).toMatchObject({ id: "heading", end: [] });
    for (const target of [
      { type: "line", lineId: "subheading", side: "end", index: 0 },
      { type: "line", lineId: "details", side: "start" },
      { type: "line", lineId: "missing", side: "start" },
    ] as const)
      expect(moveEntryField(moved, "location", target)).toBe(moved);
    expect(
      moveEntryField(moved, "organization", {
        type: "new-line",
        lineId: "new",
      }),
    ).toBe(moved);
    const split = moveEntryField(moved, "location", {
      type: "new-line",
      lineId: "new",
      at: 2,
    });
    expect(split[2]).toMatchObject({
      id: "new",
      start: [{ fieldKey: "location" }],
    });
    const emptied = moveEntryField(moved, "organization", { type: "tray" });
    expect(emptied.map(({ id }) => id)).toEqual([
      "subheading",
      "details",
      "links",
    ]);
    expect(findPlacement(emptied, "organization")).toBeUndefined();
    expect(moveEntryField(emptied, "organization", { type: "tray" })).toBe(
      emptied,
    );
    const placed = moveEntryField(emptied, "organization", {
      type: "line",
      lineId: "subheading",
      side: "start",
      index: 0,
    });
    expect(findPlacement(placed, "organization")?.slot).toEqual({
      fieldKey: "organization",
      style: "subtitle",
    });
  });

  it("drops centering when a line gains a second side and rejects stored centered pairs", () => {
    const centered: EntryLine = {
      id: "line",
      type: "line",
      separator: "dot",
      start: [
        { fieldKey: "title", style: "title" },
        { fieldKey: "location", style: "secondary" },
      ],
      end: [],
      centered: true,
    };
    const next = moveEntryField([centered], "location", {
      type: "line",
      lineId: "line",
      side: "end",
    });
    expect(next[0]).not.toHaveProperty("centered");
    expect(
      entryRuleError("experience", [
        { ...centered, end: [{ fieldKey: "dateRange", style: "secondary" }] },
      ]),
    ).toMatch(/centered/);
  });
});
