import { describe, expect, it } from "vitest";

import {
  effectiveEntryRule,
  effectiveFieldColor,
  emptySectionItem,
  entryArrangements,
  type EntryItem,
  type EntryLayouts,
  entryLayoutsDraftSchema,
  entryLayoutsSchema,
  type EntryLine,
  type EntryRule,
  entryRuleError,
  findPlacement,
  hasEntryArrangements,
  type LinkAppearance,
  linkGapSchema,
  moveEntryField,
  moveEntryItem,
  scopeFieldColor,
  sectionKeep,
  setFieldColor,
  setFieldWeight,
  setSectionKeep,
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
import { outputFingerprint } from "@/lib/career/output";
import {
  formatResumeDate,
  resolveResumeOutput,
} from "@/lib/career/render-input";
import { buildResumeComparison } from "@/lib/career/resume-comparison";
import {
  copyResume,
  createResume,
  resumeWordingGroups,
  updateEntryChoices,
} from "@/lib/career/resumes";
import {
  captureStarter,
  detailsForNewEntries,
  prepareStarterResume,
} from "@/lib/career/starters";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type {
  CareerDocument,
  CareerSection,
} from "@/types-and-constants/career";
import { CURRENT_ROLE_WORDING } from "@/types-and-constants/career";
import { LINK_GAP } from "@/types-and-constants/layout";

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

describe("field weights", () => {
  it("inherits section weights in Standard and carries entry weights through a separate restyled arrangement", () => {
    const { document, entry, resume, section, field } = fixture("experience");
    field("organization", "Northwind");
    const scope = { sectionId: section.id };
    const own = { ...scope, entryId: entry.id };
    let layout = setFieldWeight(undefined, scope, "organization", "light")!;
    layout = setFieldWeight(layout, own, "organization", "semibold")!;
    layout = setFieldColor(layout, scope, "organization", "dark-navy")!;
    resume.layout.entryLayouts = layout;
    expect(output(document)[0]).toMatchObject({
      subtitle: "Northwind",
      subtitleColor: "#1E3A5F",
      subtitleWeight: "semibold",
    });

    const rule = moveEntryField(
      entryArrangements("experience").standard,
      "organization",
      { type: "new-line", lineId: "company" },
    );
    const at = findPlacement(rule, "organization")!;
    at.slot.style = "secondary";
    layout.entries.push({ ...own, rule });
    const fieldOnRow = () =>
      output(document)[0]
        .rows!.flatMap((row) => (row.type === "inline" ? row.start.fields : []))
        .find(({ text }) => text === "Northwind");
    expect(fieldOnRow()).toEqual({
      text: "Northwind",
      style: "secondary",
      color: "#1E3A5F",
      weight: "semibold",
    });
    resume.layout.entryLayouts = setFieldWeight(
      layout,
      own,
      "organization",
      undefined,
    );
    expect(fieldOnRow()?.weight).toBe("light");
    expect(resume.layout.entryLayouts?.entryWeights).toBeUndefined();
    resume.layout.entryLayouts = setFieldWeight(
      resume.layout.entryLayouts,
      scope,
      "organization",
      undefined,
    );
    expect(fieldOnRow()).not.toHaveProperty("weight");
    expect(fieldOnRow()?.color).toBe("#1E3A5F");
  });

  it("copies section weights through presets, resume defaults and starters", () => {
    const { document, resume, section, entry } = fixture("experience");
    resume.layout.entryTitleWeight = "extra-light";
    resume.layout.entryLayouts = setFieldWeight(
      setFieldWeight(undefined, { sectionId: section.id }, "title", "light"),
      { sectionId: section.id, entryId: entry.id },
      "title",
      "black",
    );
    document.defaults = layoutAppearance(resume.layout, document.sections);
    expect(document.defaults.entryRules?.rules[0]?.weights).toEqual({
      title: "light",
    });
    const blank = createResume(document, resume.language);
    expect(blank.layout.entryTitleWeight).toBe("extra-light");
    expect(blank.layout.entryLayouts?.sections[0]).toMatchObject({
      weights: { title: "light" },
      defaultWeights: { title: "light" },
    });
    expect(blank.layout.entryLayouts?.entryWeights).toBeUndefined();
    expect(
      layoutFromPreset(document.defaults, document.sections, resume.layout)
        .entryLayouts?.entryWeights,
    ).toEqual(resume.layout.entryLayouts?.entryWeights);

    const starter = captureStarter(document, resume);
    expect(starter.sections[0].entryRule?.weights).toEqual({ title: "light" });
    const started = prepareStarterResume(
      document,
      starter,
      ["new"],
      resume.language,
    );
    expect(started.resume.layout.entryTitleWeight).toBe("extra-light");
    expect(started.resume.layout.entryLayouts?.sections[0]).toMatchObject({
      weights: { title: "light" },
      defaultWeights: { title: "light" },
    });
    expect(started.resume.layout.entryLayouts?.entryWeights).toBeUndefined();
  });

  it("projects a Standard language-name override separately from Title weight", () => {
    const { document, section, resume } = fixture("languages");
    resume.layout.entryTitleWeight = "extra-light";
    expect(output(document)[0]).toMatchObject({ lead: "Example title" });
    expect(output(document)[0]).not.toHaveProperty("leadWeight");
    resume.layout.entryLayouts = setFieldWeight(
      undefined,
      { sectionId: section.id },
      "title",
      "light",
    );
    expect(output(document)[0]).toMatchObject({ leadWeight: "light" });
  });
});

describe("link appearance", () => {
  const optedIn = { icons: "on", arrangement: "side-by-side" } as const;
  const chain = ["FontAwesome5Free-Solid-900", 0xf0c1];
  const brand = ["FontAwesome6Brands-Regular-400", 0xf09b];
  const standardItem = (sectionId: string) => ({
    sectionId,
    rule: "standard" as const,
    defaults: "standard" as const,
  });

  it.each<{ appearance?: LinkAppearance }>([
    {},
    { appearance: { icons: "on" } },
    { appearance: { arrangement: "side-by-side" } },
    { appearance: optedIn },
  ])("renders the saved links in order with $appearance", ({ appearance }) => {
    const { document, resume, section, entry } = fixture("projects", "pt-BR");
    section.name = "Showcase";
    entry.links = [
      {
        id: "website",
        archived: false,
        url: "https://example.com/showcase",
        label: { "pt-BR": "Site" },
      },
      {
        id: "github",
        archived: false,
        url: "https://github.com/example/showcase",
        label: { "pt-BR": "GitHub" },
      },
    ];
    resume.selection[0].linkIds = ["github", "website"];
    if (appearance)
      resume.layout.entryLayouts = {
        version: 1,
        sections: [{ ...standardItem(section.id), linkAppearance: appearance }],
        entries: [],
      };
    const input = resolveResumeOutput(document, resume.id, 5).input!;
    expect(input.sections[0].linkArrangement).toBe(appearance?.arrangement);
    expect(input.sections[0].entries[0].links).toEqual([
      {
        url: entry.links[1].url,
        label: "GitHub",
        ...(appearance?.icons && { glyph: brand }),
      },
      {
        url: entry.links[0].url,
        label: "Site",
        ...(appearance?.icons && { glyph: chain }),
      },
    ]);
  });

  it("keeps the scalar Website in its field slot until a localized Links-block item takes precedence", () => {
    const { document, resume, section, entry, field } = fixture(
      "projects",
      "pt-BR",
    );
    const url = "https://example.com/";
    field("url", url);
    entry.links = [
      {
        id: "website",
        archived: false,
        url: "https://EXAMPLE.com:443",
        label: { "pt-BR": "Site" },
        icon: "github",
      },
      {
        id: "github",
        archived: false,
        url: "https://github.com/example",
        label: {},
        icon: "website",
      },
      {
        id: "duplicate",
        archived: false,
        url,
        label: { "pt-BR": "Duplicado" },
      },
    ];
    resume.layout.entryLayouts = {
      version: 1,
      sections: [{ ...standardItem(section.id), linkAppearance: optedIn }],
      entries: [
        {
          sectionId: section.id,
          entryId: entry.id,
          rule: [
            { id: "link-block", type: "block", block: "links" },
            {
              id: "url-field",
              type: "line",
              start: [{ fieldKey: "url", style: "secondary" }],
              end: [],
              separator: "space",
            },
          ],
        },
      ],
    };
    const rendered = () =>
      resolveResumeOutput(document, resume.id, 5).input!.sections[0];
    expect(rendered().linkArrangement).toBeUndefined();
    expect(rendered().entries[0].rows?.[0]).toMatchObject({
      type: "inline",
      start: { fields: [{ text: url, url }] },
    });
    resume.selection[0].linkIds = ["website", "github", "duplicate"];
    expect(rendered().linkArrangement).toBe("side-by-side");
    expect(rendered().entries[0].rows?.[0]).toEqual({
      type: "links",
      items: [
        { label: "Site", url: entry.links[0].url, glyph: brand },
        { label: "", url: entry.links[1].url, glyph: chain },
      ],
    });
    expect(rendered().entries[0].rows).toHaveLength(2); // Links, then the unplaced title.
  });

  it("carries Standard section settings through presets, workspace defaults, starters, backups and recovery", () => {
    const { document, resume, section } = fixture("projects");
    section.name = "Showcase";
    const older = layoutAppearance(resume.layout, document.sections);
    const envelope = {
      format: "verso.workspace",
      schemaVersion: 2,
      template: document.template,
      workspaceId: "workspace",
      exportedAt: new Date().toISOString(),
      document,
    };
    expect(parsePortable(JSON.stringify(envelope), "workspace")).toEqual(
      envelope,
    );
    resume.layout.entryLayouts = {
      version: 1,
      sections: [{ ...standardItem(section.id), linkAppearance: optedIn }],
      entries: [],
    };
    const preset = layoutAppearance(resume.layout, document.sections);
    expect(preset.entryRules?.rules).toEqual([
      {
        kind: "projects",
        label: "Showcase",
        rule: "standard",
        linkAppearance: optedIn,
      },
    ]);
    const bound = layoutFromPreset(preset, document.sections, resume.layout);
    const expected = {
      ...standardItem(section.id),
      linkAppearance: optedIn,
      defaultLinkAppearance: optedIn,
    };
    const scope = `resume-layout/${resume.id}` as const;
    const saved = applyScope(document, scope, bound);
    expect(saved.resumes[0].layout.entryLayouts?.sections).toEqual([expected]);
    expect(
      layoutFromPreset(older, document.sections, bound).entryLayouts,
    ).toBeUndefined();
    document.defaults = preset;
    expect(
      createResume(document, resume.language).layout.entryLayouts?.sections,
    ).toEqual([expected]);
    const starter = captureStarter(document, resume);
    const prepared = prepareStarterResume(
      document,
      starter,
      ["new"],
      resume.language,
    );
    expect(starter.sections[0].entryRule).toEqual({
      version: 1,
      rule: "standard",
      linkAppearance: optedIn,
    });
    expect(prepared.resume.layout.entryLayouts?.sections).toEqual([
      { ...expected, sectionId: prepared.sections[0].id },
    ]);
    const frozen = {
      ...standardItem(section.id),
      defaultLinkAppearance: optedIn,
    };
    expect(emptySectionItem(frozen)).toBe(false);
    const cleared = {
      ...bound,
      entryLayouts: { version: 1, sections: [frozen], entries: [] },
    };
    const values = applyScope(saved, scope, cleared);
    expect(
      parsePortable(
        JSON.stringify({ ...envelope, document: values }),
        "workspace",
      ),
    ).toMatchObject({ document: { resumes: [{ layout: cleared }] } });
    const draft = {
      draftId: "draft",
      draftVersion: 1,
      workspaceId: "workspace",
      generation: 0,
      baselineRevision: 1,
      scope,
      baseline: bound,
      values: cleared,
    };
    expect(
      parsePortable(
        JSON.stringify({
          format: "verso.recovery",
          schemaVersion: 1,
          template: document.template,
          exportedAt: envelope.exportedAt,
          sourceWorkspaceId: "workspace",
          drafts: [draft],
        }),
        "recovery",
      ),
    ).toMatchObject({ drafts: [draft] });
  });

  it("rejects non-opt-in values during Save and import", () => {
    const { document, resume, section } = fixture("projects");
    for (const record of [
      { ...standardItem(section.id), linkAppearance: { icons: "off" } },
      {
        ...standardItem(section.id),
        linkAppearance: { arrangement: "stacked" },
      },
      { ...standardItem(section.id), linkAppearance: {} },
    ]) {
      const layout = {
        ...resume.layout,
        entryLayouts: { version: 1, sections: [record], entries: [] },
      };
      expect(() =>
        applyScope(document, `resume-layout/${resume.id}`, layout),
      ).toThrow();
      expect(() =>
        parsePortable(
          JSON.stringify({
            format: "verso.workspace",
            schemaVersion: 2,
            template: document.template,
            workspaceId: "workspace",
            exportedAt: new Date().toISOString(),
            document: { ...document, resumes: [{ ...resume, layout }] },
          }),
          "workspace",
        ),
      ).toThrow();
    }
  });

  it.each(["experience", "custom", "certifications", "languages"] as const)(
    "accepts and renders link settings in a %s section",
    (kind) => {
      const { document, resume, section, entry } = fixture(kind);
      entry.links = ["website", "github"].map((id) => ({
        id,
        archived: false,
        url: `https://example.com/${id}`,
        label: { "en-US": id },
      }));
      resume.selection[0].linkIds = ["website", "github"];
      // A language's own links print once its items are chosen explicitly.
      if (kind === "languages")
        resume.selection[0].languageItemsExplicit = true;
      const appearance = { ...optedIn, gapPt: 6 } as const;
      const layout = {
        ...resume.layout,
        entryLayouts: {
          version: 1 as const,
          sections: [
            {
              ...standardItem(section.id),
              linkAppearance: appearance,
              defaultLinkAppearance: { icons: "on" as const },
            },
          ],
          entries: [],
        },
      };
      const saved = applyScope(document, `resume-layout/${resume.id}`, layout);
      expect(saved.resumes.at(-1)!.layout.entryLayouts).toEqual(
        layout.entryLayouts,
      );
      const output = resolveResumeOutput(saved, resume.id, 5).input!;
      const [printed] = output.sections;
      expect(printed).toMatchObject({
        linkArrangement: "side-by-side",
        linkGapPt: 6,
      });
      expect(printed.entries[0].links).toEqual([
        { url: entry.links[0].url, label: "website", glyph: chain },
        { url: entry.links[1].url, label: "github", glyph: chain },
      ]);

      const rule = {
        kind,
        label: section.name,
        rule: "standard",
        linkAppearance: appearance,
      };
      expect(() =>
        applyScope(document, "defaults", {
          ...layoutAppearance(resume.layout),
          entryRules: { version: 1, rules: [rule] },
        }),
      ).not.toThrow();
      const starter = captureStarter(document, resume);
      expect(() =>
        validateDocument({
          ...document,
          starters: [
            {
              ...starter,
              sections: [
                {
                  ...starter.sections[0],
                  kind,
                  entryRule: {
                    version: 1,
                    rule: "standard",
                    linkAppearance: appearance,
                  },
                },
              ],
            },
          ],
        }),
      ).not.toThrow();
    },
  );
});

describe("link gap", () => {
  const projectsItem = (sectionId: string, extra: object = {}) => ({
    sectionId,
    rule: "standard" as const,
    defaults: "standard" as const,
    ...extra,
  });
  const linked = (language = "en-US") => {
    const context = fixture("projects", language);
    context.section.name = "Showcase";
    context.entry.links = ["website", "github", "repeat"].map((id) => ({
      id,
      archived: false,
      url: `https://example.com/${id === "repeat" ? "website" : id}`,
      label: { [language]: id },
    }));
    context.resume.selection[0].linkIds = ["website", "github"];
    return context;
  };

  it("shares its bounds between the editor and saved schema", () => {
    expect(LINK_GAP).toEqual({
      min: 1.5,
      max: 24,
      increment: 0.5,
      starting: 6,
    });
    for (const gap of [LINK_GAP.min, 1.55, LINK_GAP.starting, LINK_GAP.max])
      expect(linkGapSchema.safeParse(gap).success).toBe(true);
    for (const gap of [LINK_GAP.min - 0.01, 0, LINK_GAP.max + 0.01, "6"])
      expect(linkGapSchema.safeParse(gap).success).toBe(false);
    // Only the current draft gap may hold unfinished text.
    const item = projectsItem("projects", {
      linkAppearance: { arrangement: "side-by-side", gapPt: "1." },
      defaultLinkAppearance: { gapPt: 6 },
    });
    const draft = { version: 1, sections: [item], entries: [] };
    expect(entryLayoutsDraftSchema.safeParse(draft).success).toBe(true);
    expect(entryLayoutsSchema.safeParse(draft).success).toBe(false);
    expect(
      entryLayoutsDraftSchema.safeParse({
        ...draft,
        sections: [{ ...item, defaultLinkAppearance: { gapPt: "1." } }],
      }).success,
    ).toBe(false);
  });

  it("emits the gap only for side-by-side blocks with two visible links, in Standard and custom rows", () => {
    const { document, resume, section, entry } = linked();
    const sectionOutput = () =>
      resolveResumeOutput(document, resume.id, 1).input!.sections[0];
    const store = (linkAppearance: LinkAppearance, separate = false) => {
      resume.layout.entryLayouts = {
        version: 1,
        sections: [projectsItem(section.id, { linkAppearance })],
        entries: separate
          ? [
              {
                sectionId: section.id,
                entryId: entry.id,
                rule: [{ id: "links", type: "block", block: "links" }],
              },
            ]
          : [],
      };
    };
    // An omitted gap is Auto.
    store({ arrangement: "side-by-side" });
    expect(sectionOutput()).toMatchObject({ linkArrangement: "side-by-side" });
    expect(sectionOutput()).not.toHaveProperty("linkGapPt");
    store({ arrangement: "side-by-side", gapPt: 6.5 });
    expect(sectionOutput().linkGapPt).toBe(6.5);
    store({ arrangement: "side-by-side", gapPt: 6.5 }, true);
    expect(sectionOutput().entries[0].rows?.[0]).toMatchObject({
      type: "links",
      items: [{ label: "website" }, { label: "github" }],
    });
    expect(sectionOutput().linkGapPt).toBe(6.5);
    // Stacked keeps the gap without using it.
    store({ gapPt: 6.5 });
    expect(sectionOutput()).not.toHaveProperty("linkGapPt");
    store({ arrangement: "side-by-side", gapPt: 6.5 });
    // A duplicate destination leaves one visible link.
    resume.selection[0].linkIds = ["website", "repeat"];
    expect(sectionOutput().entries[0].links).toHaveLength(1);
    expect(sectionOutput()).not.toHaveProperty("linkGapPt");
    resume.selection[0].linkIds = ["github"];
    expect(sectionOutput()).not.toHaveProperty("linkGapPt");
  });

  it("validates the gap during Save and import, even while Stacked", () => {
    const { document, resume, section } = linked();
    const scope = `resume-layout/${resume.id}` as const;
    const layoutWith = (item: object) => ({
      ...resume.layout,
      entryLayouts: { version: 1, sections: [item], entries: [] },
    });
    const valid = layoutWith(
      projectsItem(section.id, { linkAppearance: { gapPt: 6 } }),
    );
    expect(
      applyScope(document, scope, valid).resumes[0].layout.entryLayouts,
    ).toEqual(valid.entryLayouts);
    for (const item of [
      projectsItem(section.id, { linkAppearance: { gapPt: "1." } }),
      projectsItem(section.id, { linkAppearance: { gapPt: 1 } }),
      projectsItem(section.id, { linkAppearance: { gapPt: 24.5 } }),
      projectsItem(section.id, { defaultLinkAppearance: { gapPt: 1 } }),
    ]) {
      const layout = layoutWith(item);
      expect(() => applyScope(document, scope, layout)).toThrow();
      expect(() =>
        previewResumeScope(document, resume, "resume-layout", layout),
      ).toThrow();
      expect(() =>
        validateDocument({
          ...document,
          resumes: [{ ...resume, layout }],
        }),
      ).toThrow();
    }
  });

  it("captures the committed gap in presets, defaults, starters and copies while Stacked, freezing it when bound", () => {
    const { document, resume, section, entry } = linked();
    const stacked = { icons: "on", gapPt: 6 } as const;
    resume.layout.entryLayouts = {
      version: 1,
      sections: [projectsItem(section.id, { linkAppearance: stacked })],
      entries: [],
    };
    const preset = layoutAppearance(resume.layout, document.sections);
    expect(preset.entryRules?.rules).toEqual([
      {
        kind: "projects",
        label: "Showcase",
        rule: "standard",
        linkAppearance: stacked,
      },
    ]);
    const separate = {
      sectionId: section.id,
      entryId: entry.id,
      rule: "standard" as const,
    };
    const bound = layoutFromPreset(preset, document.sections, {
      entryLayouts: { version: 1, sections: [], entries: [separate] },
    });
    const expected = projectsItem(section.id, {
      linkAppearance: stacked,
      defaultLinkAppearance: stacked,
    });
    expect(bound.entryLayouts).toEqual({
      version: 1,
      sections: [expected],
      entries: [separate],
    });
    document.defaults = preset;
    expect(
      createResume(document, resume.language).layout.entryLayouts?.sections,
    ).toEqual([expected]);
    resume.layout = bound;
    const starter = captureStarter(document, resume);
    expect(starter.sections[0].entryRule).toEqual({
      version: 1,
      rule: "standard",
      linkAppearance: stacked,
    });
    const prepared = prepareStarterResume(
      document,
      starter,
      ["new"],
      resume.language,
    );
    expect(prepared.resume.layout.entryLayouts?.sections).toEqual([
      { ...expected, sectionId: prepared.sections[0].id },
    ]);
    expect(
      prepareStarterResume(document, starter, [section.id], resume.language)
        .resume.layout.entryLayouts?.sections,
    ).toEqual([expected]);
    resume.layout.entryLayouts!.sections[0].linkAppearance = { gapPt: 8 };
    expect(copyResume(resume).layout.entryLayouts?.sections[0]).toEqual({
      ...expected,
      linkAppearance: { gapPt: 8 },
    });
  });
});

describe("current Experience dates", () => {
  it.each([false, true])(
    "prints only the selected current endpoints with custom layout %s",
    (custom) => {
      const { document, entry, resume, field, arrange } = fixture("experience");
      const start = field("start", "2025-08");
      const end = field("end", "2024-10");
      resume.layout.dateFormat = "month-first";
      entry.ongoing = true;
      if (custom) arrange(entryArrangements("experience").choices[0].rule);
      const dates = () => {
        const rendered = output(document)[0];
        const values = custom
          ? rendered.rows!.flatMap((row) =>
              row.type === "inline"
                ? [...row.start.fields, ...(row.end?.fields ?? [])]
                : [],
            )
          : (rendered.details ?? []);
        return values
          .map(({ text }) => text)
          .filter((text) => text !== "Example title");
      };
      expect(dates()).toEqual(["08/2025"]);
      resume.overrides[CURRENT_ROLE_WORDING] = "Present";
      expect(dates()).toEqual(["08/2025 – Present"]);
      resume.overrides[CURRENT_ROLE_WORDING] = "   ";
      expect(dates()).toEqual(["08/2025"]);
      resume.overrides[CURRENT_ROLE_WORDING] = "Present";
      field("start", "");
      expect(dates()).toEqual(["Present"]);
      field("start", "2025-08");
      resume.selection[0].fieldIds = resume.selection[0].fieldIds.filter(
        (id) => id !== start,
      );
      expect(dates()).toEqual(["Present"]);
      resume.selection[0].fieldIds = resume.selection[0].fieldIds.filter(
        (id) => id !== end,
      );
      expect(dates()).toEqual([]);
    },
  );

  it("keeps label wording resume-local and fingerprints only visible output", async () => {
    const { document, section, entry, resume, field } = fixture("experience");
    field("start", "2025-08");
    const end = field("end", "2024-10");
    entry.ongoing = true;
    document.languages.push({ tag: "pt-BR", active: true });
    document.profile.fields[0].wording["pt-BR"] = "Alex Example";
    entry.fields[0].wording["pt-BR"] = "Engenheira";
    section.heading["pt-BR"] = "Experiência";
    resume.layout.dateFormat = "month-first";
    resume.overrides[CURRENT_ROLE_WORDING] = "Present";
    const portuguese = copyResume(resume, "pt-BR");
    portuguese.layout.dateFormat = "day-first";
    document.resumes.push(portuguese);
    const resolve = (id = resume.id) => resolveResumeOutput(document, id, 1);
    const fingerprint = () => {
      const { input, packs } = resolve();
      return outputFingerprint(input!, packs, rendererLock);
    };
    expect(
      resolve(portuguese.id).input?.sections[0].entries[0].details?.[0].text,
    ).toBe("08/2025");
    portuguese.overrides[CURRENT_ROLE_WORDING] = "Atual";
    expect(
      resolve(portuguese.id).input?.sections[0].entries[0].details?.[0].text,
    ).toBe("08/2025 – Atual");
    expect(
      resumeWordingGroups(document, portuguese).find(
        ({ label }) => label === "Experience dates",
      )?.rows[0].id,
    ).toBe(CURRENT_ROLE_WORDING);
    const compare = () =>
      buildResumeComparison(document, [resume, portuguese]).find(
        ({ id }) => id === `section:${section.id}`,
      )!.entries[0].rows;
    expect(compare()).toContainEqual(
      expect.objectContaining({
        label: "Current role label",
        cells: [
          { value: "Present", included: true, source: "custom" },
          { value: "Atual", included: true, source: "custom" },
        ],
      }),
    );
    expect(compare().some(({ label }) => label === "End date")).toBe(false);
    const original = await fingerprint();
    field("end", "2025-10");
    expect(await fingerprint()).toBe(original);
    resume.overrides[CURRENT_ROLE_WORDING] = "Now";
    expect(await fingerprint()).not.toBe(original);
    resume.selection[0].fieldIds = resume.selection[0].fieldIds.filter(
      (id) => id !== end,
    );
    const excluded = await fingerprint();
    resume.overrides[CURRENT_ROLE_WORDING] = "🛸";
    expect(await fingerprint()).toBe(excluded);
    expect(compare()).toContainEqual(
      expect.objectContaining({
        label: "Current role label",
        cells: [
          expect.objectContaining({ included: false }),
          expect.objectContaining({ included: true }),
        ],
      }),
    );
    expect(() => validateDocument(document)).not.toThrow();
  });
});

describe("resume date formatting", () => {
  it.each([
    ["year-first", "2024-04-09", "2024-04"],
    ["day-first", "09/04/2024", "04/2024"],
    ["month-first", "04/09/2024", "04/2024"],
  ] as const)("formats each precision with %s", (dateFormat, full, month) => {
    expect(formatResumeDate("2024-04-09", { dateFormat })).toBe(full);
    expect(
      formatResumeDate("2024-04-09", { dateFormat, showDateDay: "off" }),
    ).toBe(month);
    expect(formatResumeDate("2024-04", { dateFormat })).toBe(month);
    expect(formatResumeDate("2024", { dateFormat })).toBe("2024");
    expect(formatResumeDate("", { dateFormat })).toBe("");
  });

  it("defaults independently to year first and showing the day", () => {
    expect(formatResumeDate("2024-04-09", {})).toBe("2024-04-09");
    expect(formatResumeDate("2024-04-09", { showDateDay: "off" })).toBe(
      "2024-04",
    );
  });
});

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
      const issued = { text: "2025-06", caption: caption1, direction: "ltr" };
      const expires = { text: "2028", caption: caption2, direction: "ltr" };
      expect(output(document)[0].details).toMatchObject([
        { text: "AT-4821" },
        issued,
        expires,
        { text: "94/100" },
      ]);
      arrange(entryArrangements("certifications").choices[1].rule);
      const fields = () =>
        output(document)[0].rows!.flatMap((row) =>
          row.type === "inline"
            ? [...row.start.fields, ...(row.end?.fields ?? [])]
            : [],
        );
      expect(fields()).toEqual(
        expect.arrayContaining([
          expect.objectContaining(issued),
          expect.objectContaining(expires),
        ]),
      );
      resume.selection[0].fieldIds = resume.selection[0].fieldIds.filter(
        (id) => id !== issue,
      );
      expect(fields()).not.toContainEqual(
        expect.objectContaining({ text: "2025-06" }),
      );
      resume.overrides["@credential-expires"] = "Validity";
      expect(fields()).toContainEqual(
        expect.objectContaining({ ...expires, caption: "Validity" }),
      );
      resume.layout.credentialDateCaptions = "off";
      const uncaptioned = fields().find(({ text }) => text === "2028");
      expect(uncaptioned?.direction).toBe("ltr");
      expect(uncaptioned).not.toHaveProperty("caption");
    },
  );

  it("prints dates for uncatalogued tags while caption wording is empty", () => {
    const { document, field, resume } = fixture("certifications", "x-work");
    resume.layout.credentialDateCaptions = "on";
    field("issued", "2025-06-09");
    field("expires", "2026");
    expect(output(document)[0].details).toEqual([
      { text: "2025-06-09", direction: "ltr", keepTogether: true },
      { text: "2026", direction: "ltr", keepTogether: true },
    ]);
    resume.overrides["@credential-issued"] = "Awarded";
    expect(output(document)[0].details).toEqual([
      {
        text: "2025-06-09",
        caption: "Awarded",
        direction: "ltr",
        keepTogether: true,
      },
      { text: "2026", direction: "ltr", keepTogether: true },
    ]);
  });

  it("omits empty slots, uses a lone end group’s alignment and places unassigned selected values once in order", () => {
    const { document, entry, resume, field, arrange } = fixture("custom");
    field("start", "2021-04");
    field("end", "2024-07-12");
    resume.layout.dateFormat = "day-first";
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
              text: "04/2021 – 12/07/2024",
              direction: "ltr",
              keepTogether: true,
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

  it("styles suggested arrangements by position and keeps a moved field's style", () => {
    const styled = (kind: CareerSection["kind"], id: string) =>
      entryArrangements(kind)
        .choices.find((choice) => choice.id === id)!
        .rule.flatMap((item) =>
          item.type === "line" ? [...item.start, ...item.end] : [],
        )
        .filter(({ style }) => style !== "secondary")
        .map(({ fieldKey, style }) => [fieldKey, style]);
    expect(styled("experience", "role-first")).toEqual([
      ["title", "title"],
      ["organization", "subtitle"],
    ]);
    expect(styled("experience", "company-first")).toEqual([
      ["organization", "title"],
      ["title", "subtitle"],
    ]);
    expect(styled("education", "school-first")).toEqual([
      ["institution", "title"],
      ["degree", "subtitle"],
    ]);
    expect(styled("certifications", "issuer-first")).toEqual([
      ["organization", "title"],
      ["title", "subtitle"],
    ]);
    const company = entryArrangements("experience").choices.find(
      (choice) => choice.id === "company-first",
    )!.rule;
    const moved = moveEntryField(company, "organization", {
      type: "line",
      lineId: "subheading",
      side: "start",
    });
    expect(findPlacement(moved, "organization")?.slot.style).toBe("title");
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

describe("field colors", () => {
  /** An experience entry with every scalar field filled, and a second entry. */
  function colorFixture() {
    const base = fixture("experience");
    base.field("organization", "Northwind");
    base.field("location", "Recife");
    base.field("start", "2021-04");
    base.field("end", "2024-07");
    const second = createEntry("experience");
    second.fields[0].wording["en-US"] = "Second role";
    base.section.entries.push(second);
    base.resume.selection[0].entryIds.push(second.id);
    base.resume.selection[0].fieldIds.push(second.fields[0].id);
    return { ...base, second };
  }

  const strip = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value, (key, item) =>
        ["color", "titleColor", "subtitleColor", "leadColor"].includes(key)
          ? undefined
          : item,
      ),
    );

  it("resolves the entry color before the section color and clears each scope independently", () => {
    const section = { sectionId: "work" };
    const entry = { sectionId: "work", entryId: "acme" };
    let layouts = setFieldColor(
      undefined,
      section,
      "organization",
      "dark-navy",
    );
    layouts = setFieldColor(layouts, entry, "organization", "#115e59");
    expect(
      effectiveFieldColor(layouts, "work", "acme", "organization"),
    ).toEqual({ value: "#115e59", source: "entry" });
    expect(
      effectiveFieldColor(layouts, "work", "other", "organization"),
    ).toEqual({ value: "dark-navy", source: "section" });
    expect(scopeFieldColor(layouts, entry, "location")).toBeUndefined();
    layouts = setFieldColor(layouts, entry, "organization", undefined);
    expect(layouts).toEqual({
      version: 1,
      sections: [
        {
          sectionId: "work",
          rule: "standard",
          defaults: "standard",
          colors: { organization: "dark-navy" },
        },
      ],
      entries: [],
    });
    expect(
      setFieldColor(layouts, section, "organization", undefined),
    ).toBeUndefined();
    // A section item with a custom rule or frozen colors survives its last color.
    const custom = entryArrangements("experience").choices[0].rule;
    const arranged = setFieldColor(
      {
        version: 1,
        sections: [{ sectionId: "work", rule: custom, defaults: "standard" }],
        entries: [],
      },
      section,
      "title",
      "black",
    );
    expect(setFieldColor(arranged, section, "title", undefined)).toEqual({
      version: 1,
      sections: [{ sectionId: "work", rule: custom, defaults: "standard" }],
      entries: [],
    });
    const frozen = setFieldColor(
      {
        version: 1,
        sections: [
          {
            sectionId: "work",
            rule: "standard",
            defaults: "standard",
            colors: { title: "black" },
            defaultColors: { title: "black" },
          },
        ],
        entries: [],
      },
      section,
      "title",
      undefined,
    );
    expect(frozen?.sections[0]).not.toHaveProperty("colors");
    expect(frozen?.sections[0].defaultColors).toEqual({ title: "black" });
  });

  it("rejects link, unknown, foreign, duplicate and malformed colors without adopting them", () => {
    const { document, resume, section, entry } = colorFixture();
    const attempt = (entryLayouts: unknown) => () =>
      previewResumeScope(document, resume, "resume-layout", {
        ...resume.layout,
        entryLayouts,
      });
    const sectionColors = (colors: Record<string, string>) => ({
      version: 1,
      sections: [
        {
          sectionId: section.id,
          rule: "standard",
          defaults: "standard",
          colors,
        },
      ],
      entries: [],
    });
    expect(attempt(sectionColors({ url: "black" }))).toThrow(/Link color/);
    expect(attempt(sectionColors({ details: "black" }))).toThrow(
      /can't color details/,
    );
    expect(attempt(sectionColors({ title: "#12345" }))).toThrow();
    expect(attempt(sectionColors({ title: "template-default" }))).toThrow();
    const entryColors = (items: { entryId: string }[]) => ({
      version: 1,
      sections: [],
      entries: [],
      entryColors: items.map(({ entryId }) => ({
        sectionId: section.id,
        entryId,
        colors: { title: "black" },
      })),
    });
    expect(attempt(entryColors([{ entryId: "foreign" }]))).toThrow(
      /owning section/,
    );
    expect(
      attempt(entryColors([{ entryId: entry.id }, { entryId: entry.id }])),
    ).toThrow(/distinct entries/);
    expect(resume.layout.entryLayouts).toBeUndefined();
    expect(
      attempt(entryColors([{ entryId: entry.id }]))().layout?.entryLayouts
        ?.entryColors,
    ).toHaveLength(1);
  });

  it("colors Standard headings and single detail runs without changing the Standard structure", () => {
    const { document, resume, section, entry, second } = colorFixture();
    const uncolored = output(document);
    expect(JSON.stringify(uncolored)).not.toMatch(/[cC]olor/);
    let layouts = setFieldColor(
      undefined,
      { sectionId: section.id },
      "organization",
      "dark-navy",
    );
    layouts = setFieldColor(
      layouts,
      { sectionId: section.id },
      "location",
      "#115e59",
    );
    layouts = setFieldColor(
      layouts,
      { sectionId: section.id, entryId: entry.id },
      "title",
      "dark-burgundy",
    );
    resume.layout.entryLayouts = layouts;
    const colored = output(document);
    expect(strip(colored)).toEqual(uncolored);
    expect(colored[0]).toMatchObject({
      title: "Example title",
      titleColor: "#701A32",
      subtitle: "Northwind",
      subtitleColor: "#1E3A5F",
      details: [
        { text: "Recife", color: "#115E59" },
        { text: "2021-04", direction: "ltr" },
        { text: "2024-07", direction: "ltr" },
      ],
    });
    expect(colored[0].details?.[1]).not.toHaveProperty("color");
    // The second entry inherits only the section colors.
    expect(colored[1]).toEqual({ title: "Second role" });
    expect(second.id).not.toBe(entry.id);
  });

  it("colors custom rows and the date range, and keeps deselected colors dormant", () => {
    const { document, resume, section, entry } = colorFixture();
    const rule = entryArrangements("experience").choices[0].rule;
    let layouts: EntryLayouts | undefined = {
      version: 1,
      sections: [{ sectionId: section.id, rule, defaults: "standard" }],
      entries: [],
    };
    layouts = setFieldColor(
      layouts,
      { sectionId: section.id },
      "dateRange",
      "dark-teal",
    );
    layouts = setFieldColor(
      layouts,
      { sectionId: section.id, entryId: entry.id },
      "organization",
      "black",
    );
    resume.layout.entryLayouts = layouts;
    const fields = output(document)[0].rows!.flatMap((row) =>
      row.type === "inline"
        ? [...row.start.fields, ...(row.end?.fields ?? [])]
        : [],
    );
    expect(fields).toContainEqual({
      text: "2021-04 – 2024-07",
      direction: "ltr",
      style: "secondary",
      color: "#115E59",
      keepTogether: true,
    });
    expect(fields).toContainEqual({
      text: "Northwind",
      style: "subtitle",
      color: "#000000",
    });
    expect(fields.find((item) => item.text === "Recife")).not.toHaveProperty(
      "color",
    );
    // Deselecting the dates keeps their color stored but prints nothing.
    const dates = entry.fields
      .filter((item) => item.key === "start" || item.key === "end")
      .map((item) => item.id);
    resume.selection[0].fieldIds = resume.selection[0].fieldIds.filter(
      (id) => !dates.includes(id),
    );
    expect(JSON.stringify(output(document))).not.toMatch(/115E59/);
    expect(
      scopeFieldColor(
        resume.layout.entryLayouts,
        { sectionId: section.id },
        "dateRange",
      ),
    ).toBe("dark-teal");
  });

  it("keeps colors on their key through moves, style changes and arrangement switches", () => {
    const { document, resume, section } = colorFixture();
    const custom = entryArrangements("experience").choices[1].rule;
    const colors = { location: "dark-navy" } as const;
    const printed = (rule: EntryRule) => {
      resume.layout.entryLayouts = {
        version: 1,
        sections: [
          { sectionId: section.id, rule, defaults: "standard", colors },
        ],
        entries: [],
      };
      return JSON.stringify(output(document));
    };
    expect(printed("standard")).toMatch(/"Recife","color":"#1E3A5F"/);
    expect(printed(custom)).toMatch(
      /"Recife","color":"#1E3A5F","style":"secondary"/,
    );
    const moved = moveEntryField(custom, "location", { type: "tray" });
    expect(printed(moved)).toMatch(/"Recife","color":"#1E3A5F"/);
    const restyled = structuredClone(custom);
    const at = findPlacement(restyled, "location")!;
    (restyled[at.itemIndex] as EntryLine)[at.side][at.index].style = "title";
    expect(printed(restyled)).toMatch(
      /"Recife","color":"#1E3A5F","style":"title"/,
    );
  });

  it("counts arrangements, not colors, when deciding whether output is Standard", () => {
    const { section, entry } = colorFixture();
    const colored = setFieldColor(
      undefined,
      { sectionId: section.id, entryId: entry.id },
      "title",
      "black",
    );
    expect(colored).toEqual({
      version: 1,
      sections: [],
      entries: [],
      entryColors: [
        {
          sectionId: section.id,
          entryId: entry.id,
          colors: { title: "black" },
        },
      ],
    });
    expect(hasEntryArrangements(colored)).toBe(false);
    expect(
      hasEntryArrangements(
        setFieldColor(undefined, { sectionId: section.id }, "title", "black"),
      ),
    ).toBe(false);
    expect(
      hasEntryArrangements({
        version: 1,
        sections: [{ sectionId: section.id, rule: "standard", defaults: [] }],
        entries: [],
      }),
    ).toBe(true);
    expect(
      hasEntryArrangements({
        ...colored!,
        entries: [
          { sectionId: section.id, entryId: entry.id, rule: "standard" },
        ],
      }),
    ).toBe(true);
  });
});

describe("page breaks", () => {
  it("stores only kept sections and prunes an item once nothing else remains", () => {
    const section = { sectionId: "work" };
    expect(setSectionKeep(undefined, "work", undefined)).toBeUndefined();
    let layouts = setSectionKeep(undefined, "work", "entries");
    expect(layouts).toEqual({
      version: 1,
      sections: [
        {
          sectionId: "work",
          rule: "standard",
          defaults: "standard",
          keep: "entries",
        },
      ],
      entries: [],
    });
    expect(sectionKeep(layouts, "work")).toBe("entries");
    expect(sectionKeep(layouts, "other")).toBeUndefined();
    // Automatic is absence: the item disappears with its last setting.
    expect(setSectionKeep(layouts, "work", undefined)).toBeUndefined();
    layouts = setFieldColor(layouts, section, "title", "black");
    expect(setSectionKeep(layouts, "work", undefined)?.sections).toEqual([
      {
        sectionId: "work",
        rule: "standard",
        defaults: "standard",
        colors: { title: "black" },
      },
    ]);
    // A frozen default survives clearing, so Reset can restore it.
    const frozen = setSectionKeep(
      {
        version: 1,
        sections: [
          {
            sectionId: "work",
            rule: "standard",
            defaults: "standard",
            keep: "section",
            defaultKeep: "section",
          },
        ],
        entries: [],
      },
      "work",
      undefined,
    );
    expect(frozen?.sections[0]).not.toHaveProperty("keep");
    expect(sectionKeep(frozen, "work", true)).toBe("section");
    expect(
      hasEntryArrangements(setSectionKeep(undefined, "work", "entries")),
    ).toBe(false);
  });

  it("sends keep to the renderer only when set, leaving Automatic input and fingerprint unchanged", async () => {
    const { document, resume, section } = fixture("experience");
    const input = () => resolveResumeOutput(document, resume.id, 1).input!;
    const automatic = input();
    expect(automatic.sections[0]).not.toHaveProperty("keep");
    const fingerprint = await outputFingerprint(
      automatic,
      [],
      rendererLock as never,
    );
    resume.layout.entryLayouts = setSectionKeep(
      undefined,
      section.id,
      "section",
    );
    expect(input().sections[0].keep).toBe("section");
    expect(
      await outputFingerprint(input(), [], rendererLock as never),
    ).not.toBe(fingerprint);
    resume.layout.entryLayouts = setSectionKeep(
      resume.layout.entryLayouts,
      section.id,
      undefined,
    );
    expect(resume.layout.entryLayouts).toBeUndefined();
    expect(input()).toEqual(automatic);
    expect(await outputFingerprint(input(), [], rendererLock as never)).toBe(
      fingerprint,
    );
  });

  it("captures page breaks in presets and starters, binds them as defaults and returns uncovered sections to Automatic", () => {
    const { document, resume, section } = fixture("experience");
    section.name = "Work";
    resume.layout.entryLayouts = setSectionKeep(
      undefined,
      section.id,
      "entries",
    );
    const preset = layoutAppearance(resume.layout, document.sections);
    expect(preset.entryRules?.rules).toEqual([
      expect.objectContaining({ rule: "standard", keep: "entries" }),
    ]);
    const other = { ...section, id: "other", name: "Projects", entries: [] };
    const sections = [...document.sections, other];
    const bound = layoutFromPreset(preset, sections, resume.layout, [
      section.id,
    ]);
    expect(bound.entryLayouts?.sections).toEqual([
      expect.objectContaining({
        sectionId: section.id,
        keep: "entries",
        defaultKeep: "entries",
      }),
    ]);
    // A section the preset does not cover is Automatic after loading.
    const kept = {
      ...resume.layout,
      entryLayouts: setSectionKeep(undefined, "other", "section"),
    };
    expect(
      sectionKeep(
        layoutFromPreset(preset, sections, kept, [section.id]).entryLayouts,
        "other",
      ),
    ).toBeUndefined();
    expect(unboundEntryRules(preset, [])).toEqual(["Work"]);
    const prepared = prepareStarterResume(
      document,
      captureStarter(document, resume),
      ["new"],
      resume.language,
    );
    expect(
      prepared.resume.layout.entryLayouts?.sections.map(
        ({ keep, defaultKeep }) => ({ keep, defaultKeep }),
      ),
    ).toEqual([{ keep: "entries", defaultKeep: "entries" }]);
    expect(copyResume(resume).layout.entryLayouts?.sections[0].keep).toBe(
      "entries",
    );
  });

  it("rejects unknown page-break values without adopting them", () => {
    const { document, resume, section } = fixture("experience");
    const values = {
      ...resume.layout,
      entryLayouts: {
        version: 1,
        sections: [
          {
            sectionId: section.id,
            rule: "standard",
            defaults: "standard",
            keep: "page",
          },
        ],
        entries: [],
      },
    };
    expect(() =>
      previewResumeScope(document, resume, "resume-layout", values),
    ).toThrow();
    expect(resume.layout.entryLayouts).toBeUndefined();
    const draft = {
      draftId: "draft",
      draftVersion: 1,
      workspaceId: "workspace",
      generation: 0,
      baselineRevision: 1,
      scope: `resume-layout/${resume.id}`,
      baseline: null,
      values,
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
    ).toThrow();
  });
});
