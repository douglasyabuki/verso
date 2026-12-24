import { describe, expect, it } from "vitest";

import { commitScopeRequest, scopeFingerprint } from "@/lib/career/commit";
import {
  layoutAppearance,
  layoutFromPreset,
  layoutScopeComparison,
  sameAppearance,
  sameLayout,
  templateSettings,
} from "@/lib/career/layout";
import {
  applyScope,
  createCareerDocument,
  createEntry,
  layoutSchema,
  parsePortable,
  readScope,
  resumeLayoutSchema,
  validateDocument,
} from "@/lib/career/model";
import {
  copyResume,
  createResume,
  detailsForNewEntries,
} from "@/lib/career/resumes";

function fixture() {
  const document = createCareerDocument();
  document.profile.fields[0].wording["en-US"] = "Alex";
  document.profile.fields[1].fact = "alex@example.com";
  document.profile.fields[2].fact = "5550100";
  document.profile.fields[3].wording["en-US"] = "Example City";
  const entry = createEntry("experience");
  entry.fields[0].wording["en-US"] = "Engineer";
  entry.fields[1].wording["en-US"] = "Organization";
  entry.achievements = [
    {
      id: "achievement",
      archived: false,
      wording: { "en-US": "Delivered value" },
    },
  ];
  document.sections[0].entries = [entry];
  const resume = createResume(document, "en-US");
  resume.name = "Application";
  resume.profileSelection = document.profile.fields
    .slice(1)
    .map((field) => field.id);
  resume.selection = [
    {
      sectionId: document.sections[0].id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map((field) => field.id),
      achievementIds: ["achievement"],
      linkIds: [],
    },
  ];
  document.resumes = [resume];
  return { document, resume, entry };
}
describe("frozen layout defaults", () => {
  it("round-trips hex appearance and freezes it through existing copy paths", () => {
    const { document, resume } = fixture();
    document.defaults.linkColor = "#225ea8";
    resume.layout = layoutFromPreset(document.defaults);
    resume.layout.bodyColor = "#252525";
    document.presets = [
      {
        id: "print",
        name: "Print",
        template: resume.template,
        layout: layoutAppearance(resume.layout),
      },
    ];
    const backup = () =>
      parsePortable(
        JSON.stringify({
          format: "verso.workspace",
          template: document.template,
          schemaVersion: 2,
          exportedAt: "2026-01-01T00:00:00.000Z",
          workspaceId: "workspace",
          document,
        }),
        "workspace",
      );
    expect(backup()).toMatchObject({ document });
    expect(createResume(document, "en-US").layout.defaults?.linkColor).toBe(
      "#225ea8",
    );
    expect(document.presets[0].layout.bodyColor).toBe("#252525");
    Object.assign(resume.layout.defaults!, { linkColor: "#225ea8ff" });
    expect(backup).toThrow();
  });

  it("ignores hex case in appearance and scope comparison while binding exact Save bytes", () => {
    const { document, resume } = fixture();
    resume.layout = layoutFromPreset({
      ...document.defaults,
      linkColor: "#225ea8",
    });
    const baseline = structuredClone(resume.layout);
    baseline.linkColor = "#225EA8";
    baseline.defaults!.linkColor = "#225EA8";
    expect(sameLayout(resume.layout, baseline)).toBe(true);
    expect(sameAppearance(resume.layout, baseline)).toBe(true);
    expect(
      sameLayout(resume.layout, {
        ...baseline,
        defaults: { ...baseline.defaults, linkColor: "dark-navy" },
      }),
    ).toBe(false);
    const request = {
      workspaceId: "workspace",
      generation: 0,
      scope: `resume-layout/${resume.id}`,
      baseline,
      values: { ...baseline, linkColor: "#225ea8", bodyColor: "#252525" },
    } as const;
    const fingerprint = scopeFingerprint(request);
    expect(
      scopeFingerprint({
        ...request,
        values: { ...request.values, linkColor: "#225EA8" },
      }),
    ).not.toBe(fingerprint);
    const result = commitScopeRequest(
      { workspaceId: "workspace", generation: 0, revision: 1, document },
      request,
    );
    expect(result).toMatchObject({
      ok: true,
      head: {
        document: {
          resumes: [{ layout: { linkColor: "#225ea8", bodyColor: "#252525" } }],
        },
      },
    });
    expect(scopeFingerprint(request)).toBe(fingerprint);
  });

  it.each([
    "#123",
    "#225EA8FF",
    "225EA8",
    "#225EA8 ",
    "#225EA8\n",
    "#225EG8",
    "red",
    "constructor",
  ])("rejects unsupported color %j on Save", (linkColor) => {
    const { document, resume } = fixture();
    expect(() =>
      applyScope(document, `resume-layout/${resume.id}`, {
        ...resume.layout,
        linkColor,
      }),
    ).toThrow();
  });

  it("copies preset defaults independently and captures appearance without baseline metadata", () => {
    const { document, resume } = fixture();
    const preset = { ...document.defaults, marginLeft: 18, fontSize: 9 };
    const loaded = layoutFromPreset(preset);
    resume.layout = loaded;
    loaded.marginLeft = 20;
    preset.marginLeft = 24;
    expect(loaded.defaults?.marginLeft).toBe(18);
    expect(loaded.defaults?.fontSize).toBe(9);
    expect(layoutAppearance(loaded)).not.toHaveProperty("defaults");
    const copy = copyResume(resume);
    copy.layout.defaults!.marginLeft = 22;
    expect(resume.layout.defaults!.marginLeft).toBe(18);
    expect(copyResume(resume, "pt-BR").layout.defaults?.fontSize).toBe(9);
  });

  it("round-trips frozen defaults in workspace backups and rejects recursive defaults", () => {
    const { document, resume } = fixture();
    resume.layout = layoutFromPreset({ ...document.defaults, marginLeft: 18 });
    resume.layout.marginLeft = 20;
    const portable = {
      format: "verso.workspace",
      template: "yabuki-reference@2.0.0",
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      workspaceId: "workspace",
      document,
    };
    const parsed = parsePortable(JSON.stringify(portable), "workspace");
    expect(parsed).toMatchObject({
      document: {
        resumes: [{ layout: { marginLeft: 20, defaults: { marginLeft: 18 } } }],
      },
    });
    expect(
      resumeLayoutSchema.safeParse({
        ...resume.layout,
        defaults: resume.layout,
      }).success,
    ).toBe(false);
  });
});

describe("independent appearance and reusable structure", () => {
  it("accepts omitted date options and freezes reused settings for each resume", () => {
    const { document, resume } = fixture();
    delete resume.layout.dateFormat;
    delete resume.layout.showDateDay;
    const stored = validateDocument(document).resumes[0].layout;
    expect(stored).not.toHaveProperty("dateFormat");
    expect(stored).not.toHaveProperty("showDateDay");
    expect(
      sameAppearance(stored, {
        ...stored,
        dateFormat: "year-first",
        showDateDay: "on",
      }),
    ).toBe(true);
    expect(
      resumeLayoutSchema.safeParse({ ...stored, dateFormat: "locale" }).success,
    ).toBe(false);
    expect(
      resumeLayoutSchema.safeParse({ ...stored, showDateDay: false }).success,
    ).toBe(false);

    const settings = { dateFormat: "day-first", showDateDay: "off" } as const;
    Object.assign(resume.layout, settings);
    const appearance = layoutAppearance(resume.layout);
    expect(appearance).toMatchObject(settings);
    expect(layoutFromPreset(appearance)).toMatchObject({
      ...settings,
      defaults: settings,
    });
    document.defaults = appearance;
    const next = createResume(document, "en-US");
    document.defaults = {
      ...appearance,
      dateFormat: "month-first",
      showDateDay: "on",
    };
    expect(next.layout).toMatchObject({ ...settings, defaults: settings });
  });

  it("loads layouts without contact spacing overrides and round-trips custom values", () => {
    const { document, resume } = fixture();
    const backup = () =>
      parsePortable(
        JSON.stringify({
          format: "verso.workspace",
          template: document.template,
          schemaVersion: 2,
          exportedAt: "2026-01-01T00:00:00.000Z",
          workspaceId: "workspace",
          document,
        }),
        "workspace",
      );
    const matching = {
      ...resume.layout,
      contactAlignment: "match-name",
      contactItemGap: "template-default",
    };
    expect(backup()).toMatchObject({
      document: { resumes: [{ layout: resume.layout }] },
    });
    expect(sameLayout(resume.layout, matching)).toBe(true);
    expect(sameAppearance(resume.layout, matching)).toBe(true);

    const preset = {
      ...document.defaults,
      headerAlignment: "right",
      contactAlignment: "space-between",
      contactItemGap: 3.5,
    } as const;
    resume.layout = layoutFromPreset(preset);
    expect(layoutAppearance(resume.layout)).toMatchObject(preset);
    expect(backup()).toMatchObject({
      document: { resumes: [{ layout: { ...preset, defaults: preset } }] },
    });
    for (const contactItemGap of [-0.1, 24.1, "12"]) {
      expect(
        resumeLayoutSchema.safeParse({ ...preset, contactItemGap }).success,
      ).toBe(false);
    }
  });

  it("treats omitted WhatsApp as off and carries enabled WhatsApp into reusable layouts", () => {
    const { document, resume } = fixture();
    const off = { ...resume.layout, phoneWhatsApp: "off" };
    expect(resume.layout).not.toHaveProperty("phoneWhatsApp");
    expect(sameAppearance(resume.layout, off)).toBe(true);
    expect(sameLayout(resume.layout, off)).toBe(true);
    const enabled = layoutFromPreset({
      ...document.defaults,
      phoneWhatsApp: "on",
    });
    expect(sameLayout(resume.layout, enabled)).toBe(false);
    resume.layout = enabled;
    expect(layoutAppearance(resume.layout).phoneWhatsApp).toBe("on");
    expect(copyResume(resume).layout.defaults?.phoneWhatsApp).toBe("on");
    expect(validateDocument(document).resumes[0].layout.phoneWhatsApp).toBe(
      "on",
    );
  });

  it("treats omitted contact color as Automatic and carries an explicit one into reusable layouts", () => {
    const { document, resume } = fixture();
    const automatic = { ...resume.layout, contactColor: "template-default" };
    expect(resume.layout).not.toHaveProperty("contactColor");
    expect(sameAppearance(resume.layout, automatic)).toBe(true);
    expect(sameLayout(resume.layout, automatic)).toBe(true);
    const colored = layoutFromPreset({
      ...document.defaults,
      contactColor: "#225ea8",
    });
    expect(sameLayout(resume.layout, colored)).toBe(false);
    expect(
      sameLayout(colored, {
        ...colored,
        contactColor: "#225EA8",
        defaults: { ...colored.defaults, contactColor: "#225EA8" },
      }),
    ).toBe(true);
    resume.layout = colored;
    expect(layoutAppearance(resume.layout).contactColor).toBe("#225ea8");
    expect(copyResume(resume).layout.defaults?.contactColor).toBe("#225ea8");
    expect(validateDocument(document).resumes[0].layout.contactColor).toBe(
      "#225ea8",
    );
    for (const contactColor of ["#123", "red", null])
      expect(
        resumeLayoutSchema.safeParse({ ...resume.layout, contactColor })
          .success,
      ).toBe(false);
  });

  it("validates boundaries without truncating or coercing drafts", () => {
    const { resume } = fixture();
    expect(
      resumeLayoutSchema.safeParse({ ...resume.layout, marginLeft: 9 }).success,
    ).toBe(false);
    expect(
      resumeLayoutSchema.safeParse({ ...resume.layout, contactRowSizes: [0] })
        .success,
    ).toBe(false);
    expect(
      resumeLayoutSchema.safeParse({ ...resume.layout, fontSize: "10" })
        .success,
    ).toBe(false);
    expect(
      resumeLayoutSchema.safeParse({ ...resume.layout, fontSize: 10.375 })
        .success,
    ).toBe(true);
    expect(
      templateSettings({
        ...resume.layout,
        paper: "letter",
        font: "source-serif",
      }),
    ).toMatchObject({ pageSize: "letter", fontFamily: "source-serif-4" });
  });
  it("changes layout without overwriting concurrent content, name, wording or contact selection", () => {
    const { document, resume } = fixture();
    const next = applyScope(document, `resume-layout/${resume.id}`, {
      ...resume.layout,
      contactRows: "3",
      paper: "letter",
    });
    expect(next.resumes[0]).toEqual({
      ...resume,
      layout: { ...resume.layout, contactRows: "3", paper: "letter" },
    });
    expect(next.sections).toEqual(document.sections);
    expect(document.resumes[0].layout.paper).toBe("a4");
    expect(readScope(next, `resume-content/${resume.id}`)).toEqual(
      readScope(document, `resume-content/${resume.id}`),
    );
  });
  it("copies presets without live inheritance or content-bearing properties", () => {
    const { document, resume } = fixture();
    const preset = {
      id: "preset",
      name: "Compact",
      template: resume.template,
      layout: { ...layoutAppearance(resume.layout), fontSize: 9 },
    };
    const saved = applyScope(document, "preset/preset", preset);
    const applied = applyScope(
      saved,
      `resume-layout/${resume.id}`,
      saved.presets[0].layout,
    );
    const removed = applyScope(applied, "preset/preset", null);
    expect(removed.resumes[0].layout.fontSize).toBe(9);
    expect(removed.resumes[0].selection).toEqual(resume.selection);
    expect(() =>
      applyScope(document, "preset/preset", {
        ...preset,
        selection: resume.selection,
      }),
    ).toThrow();
  });
  describe("details for newly selected entries", () => {
    function detailed() {
      const { document, entry } = fixture();
      entry.achievements = [
        { id: "a1", archived: false, wording: { "en-US": "First" } },
        { id: "a2", archived: true, wording: { "en-US": "Archived" } },
        { id: "a3", archived: false, wording: {} },
      ];
      entry.links = [
        { id: "l1", archived: true, url: "https://a.example", label: {} },
        { id: "l2", archived: false, url: "https://b.example", label: {} },
      ];
      const selection = {
        sectionId: document.sections[0].id,
        entryIds: [] as string[],
        fieldIds: [] as string[],
        achievementIds: [] as string[],
        linkIds: [] as string[],
      };
      return { section: document.sections[0], entry, selection };
    }

    it("includes every field and non-archived achievement and link in career order", () => {
      const { section, entry, selection } = detailed();
      expect(detailsForNewEntries(section, selection, [entry.id])).toEqual({
        fieldIds: entry.fields.map((field) => field.id),
        achievementIds: ["a1", "a3"],
        linkIds: ["l2"],
      });
    });

    it("keeps earlier choices when a hidden entry is selected again", () => {
      const { section, entry, selection } = detailed();
      const previous = {
        ...selection,
        entryIds: [entry.id],
        hiddenEntryIds: [entry.id],
        fieldIds: [entry.fields[0].id],
        achievementIds: ["a3"],
        linkIds: [],
      };
      expect(detailsForNewEntries(section, previous, [entry.id])).toEqual({
        fieldIds: [entry.fields[0].id],
        achievementIds: ["a3"],
        linkIds: [],
      });
    });

    it("appends after existing choices without duplicating or reordering them", () => {
      const { section, entry, selection } = detailed();
      const other = createEntry("experience");
      section.entries.push(other);
      const result = detailsForNewEntries(
        section,
        {
          ...selection,
          entryIds: [other.id],
          fieldIds: [other.fields[1].id, entry.fields[0].id],
          achievementIds: ["a3"],
        },
        [other.id, entry.id],
      );
      expect(result.fieldIds).toEqual([
        other.fields[1].id,
        entry.fields[0].id,
        ...entry.fields.slice(1).map((field) => field.id),
      ]);
      expect(result.achievementIds).toEqual(["a3", "a1"]);
      expect(result.linkIds).toEqual(["l2"]);
    });
  });
  it("round-trips current setups while rejecting earlier template/layout data", () => {
    const { document, resume } = fixture();
    document.presets = [
      {
        id: "preset",
        name: "Appearance",
        template: resume.template,
        layout: layoutAppearance(resume.layout),
      },
    ];
    const envelope = {
      format: "verso.workspace",
      template: "yabuki-reference@2.0.0",
      schemaVersion: 2,
      workspaceId: "workspace",
      exportedAt: "2026-11-05T12:00:00Z",
      document,
    };
    expect(parsePortable(JSON.stringify(envelope), "workspace")).toEqual(
      envelope,
    );
    const old = structuredClone(document);
    (old.resumes[0] as unknown as { template: string }).template =
      "yabuki-reference@1.0.2";
    expect(() => validateDocument(old)).toThrow();
  });
});

describe("field colors in reusable layouts", () => {
  const backup = (document: ReturnType<typeof fixture>["document"]) =>
    parsePortable(
      JSON.stringify({
        format: "verso.workspace",
        template: document.template,
        schemaVersion: 2,
        exportedAt: "2026-01-01T00:00:00.000Z",
        workspaceId: "workspace",
        document,
      }),
      "workspace",
    );
  const recovery = (
    document: ReturnType<typeof fixture>["document"],
    scope: string,
    values: unknown,
  ) =>
    parsePortable(
      JSON.stringify({
        format: "verso.recovery",
        schemaVersion: 1,
        template: document.template,
        exportedAt: "2026-12-11T00:00:00.000Z",
        sourceWorkspaceId: "workspace",
        drafts: [
          {
            draftId: "draft",
            draftVersion: 1,
            workspaceId: "workspace",
            generation: 0,
            baselineRevision: 1,
            scope,
            baseline: null,
            values,
          },
        ],
      }),
      "recovery",
    );

  it("carries Standard section colors through presets and defaults with frozen default colors", () => {
    const { document, resume, entry } = fixture();
    const section = document.sections[0];
    resume.layout.entryLayouts = {
      version: 1,
      sections: [
        {
          sectionId: section.id,
          rule: "standard",
          defaults: "standard",
          colors: { organization: "dark-navy" },
        },
      ],
      entries: [],
      entryColors: [
        {
          sectionId: section.id,
          entryId: entry.id,
          colors: { title: "black" },
        },
      ],
    };
    const preset = layoutAppearance(resume.layout, document.sections);
    expect(preset.entryRules?.rules).toEqual([
      {
        kind: section.kind,
        label: section.name || section.kind,
        rule: "standard",
        colors: { organization: "dark-navy" },
      },
    ]);
    const loaded = layoutFromPreset(preset, document.sections, resume.layout);
    expect(loaded.entryLayouts).toEqual({
      version: 1,
      sections: [
        {
          sectionId: section.id,
          rule: "standard",
          defaults: "standard",
          colors: { organization: "dark-navy" },
          defaultColors: { organization: "dark-navy" },
        },
      ],
      entries: [],
      entryColors: resume.layout.entryLayouts.entryColors,
    });
    loaded.entryLayouts!.sections[0].colors!.organization = "black";
    expect(loaded.entryLayouts!.sections[0].defaultColors).toEqual({
      organization: "dark-navy",
    });
    // Workspace defaults reuse the same reusable rules.
    document.defaults = preset;
    expect(
      layoutFromPreset(document.defaults, document.sections).entryLayouts
        ?.sections[0].defaultColors,
    ).toEqual({ organization: "dark-navy" });
    const copy = copyResume({ ...resume, layout: loaded });
    expect(copy.layout.entryLayouts?.entryColors).toEqual(
      resume.layout.entryLayouts.entryColors,
    );
    copy.layout.entryLayouts!.entryColors![0].colors.title = "dark-teal";
    expect(loaded.entryLayouts?.entryColors?.[0].colors.title).toBe("black");
    document.presets = [
      {
        id: "colors",
        name: "Colors",
        template: resume.template,
        layout: preset,
      },
    ];
    resume.layout = loaded;
    expect(backup(document)).toMatchObject({ document });
  });

  it("ignores hex case in field colors when comparing layouts and scopes", () => {
    const { document, resume } = fixture();
    const section = document.sections[0];
    const colored = (hex: string) => ({
      ...resume.layout,
      entryLayouts: {
        version: 1 as const,
        sections: [
          {
            sectionId: section.id,
            rule: "standard" as const,
            defaults: "standard" as const,
            colors: { organization: hex },
            defaultColors: { organization: hex },
          },
        ],
        entries: [],
        entryColors: [
          {
            sectionId: section.id,
            entryId: section.entries[0].id,
            colors: { title: hex },
          },
        ],
      },
    });
    expect(sameLayout(colored("#1e3a5f"), colored("#1E3A5F"))).toBe(true);
    expect(sameLayout(colored("#1e3a5f"), colored("#115E59"))).toBe(false);
    const scope = `resume-layout/${resume.id}`;
    expect(layoutScopeComparison(scope, colored("#1e3a5f"))).toEqual(
      layoutScopeComparison(scope, colored("#1E3A5F")),
    );
    const rules = (hex: string) => ({
      layout: {
        ...document.defaults,
        entryRules: {
          version: 1,
          rules: [
            {
              kind: "experience",
              label: "Experience",
              rule: "standard",
              colors: { title: hex },
            },
          ],
        },
      },
    });
    expect(layoutScopeComparison("preset/office", rules("#1e3a5f"))).toEqual(
      layoutScopeComparison("preset/office", rules("#1E3A5F")),
    );
  });

  it.each([
    ["a link", { url: "black" as const }],
    ["an unknown field", { details: "black" as const }],
  ])("rejects reusable colors for %s on Save and import", (_name, colors) => {
    const { document, resume } = fixture();
    const reusable = {
      ...document.defaults,
      entryRules: {
        version: 1,
        rules: [
          {
            kind: "experience",
            label: "Experience",
            rule: "standard",
            colors,
          },
        ],
      },
    };
    const saved = layoutSchema.safeParse(reusable);
    expect(saved.success).toBe(false);
    expect(saved.error?.issues[0].path).toEqual([
      "entryRules",
      "rules",
      0,
      "colors",
    ]);
    expect(() =>
      recovery(document, "preset/office", {
        name: "Office",
        template: resume.template,
        layout: reusable,
      }),
    ).toThrow();
  });

  it("accepts a supported reusable color map on Save and recovery import", () => {
    const { document, resume } = fixture();
    const layout = {
      ...document.defaults,
      entryRules: {
        version: 1,
        rules: [
          {
            kind: "experience",
            label: "Experience",
            rule: "standard",
            colors: { organization: "#1e3a5f", dateRange: "dark-teal" },
          },
        ],
      },
    };
    expect(layoutSchema.safeParse(layout).success).toBe(true);
    expect(() =>
      recovery(document, "preset/office", {
        name: "Office",
        template: resume.template,
        layout,
      }),
    ).not.toThrow();
  });
});
