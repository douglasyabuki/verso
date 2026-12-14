import { describe, expect, it } from "vitest";

import { draftChanges } from "@/lib/career/draft-changes";
import { setEvidenceDetail } from "@/lib/career/evidence-details";
import { detectLinkIcon, resolveLinkIcon } from "@/lib/career/link-icons";
import {
  applyScope,
  createCareerDocument,
  createEntry,
  parsePortable,
  readScope,
  validateDocument,
} from "@/lib/career/model";
import { assessResumeOutput } from "@/lib/career/readiness";
import { buildResumeComparison } from "@/lib/career/resume-comparison";
import {
  copyResume,
  removeEntryChoices,
  resumeWordingFields,
  resumeWordingGroups,
} from "@/lib/career/resumes";
import { detailsForNewEntries } from "@/lib/career/starters";
import { detailRowLabel, linkRowLabel } from "@/lib/career/terminology";
import { renderedInput, renderedText } from "@/tests/support/output";
import type {
  CareerDocument,
  CareerEntry,
  CareerResume,
} from "@/types-and-constants/career";

/** Workspace with a project, a TOEFL certification, and an English language entry. */
function fixture(language = "en-US") {
  const document = createCareerDocument(language);
  document.languages.push({
    tag: language === "en-US" ? "pt-BR" : "en-US",
    active: true,
  });
  document.profile.fields[0].wording[language] = "Ana Silva";
  const project = createEntry("projects");
  project.fields.find((field) => field.key === "title")!.wording[language] =
    "Field Notes";
  project.fields.find((field) => field.key === "url")!.fact =
    "https://example.com/project";
  project.links.push({
    id: "project-link",
    archived: false,
    name: "Demo link for product roles",
    url: "https://Example.com/project",
    label: { [language]: "Live demo" },
  });
  project.achievements.push({
    id: "project-detail",
    archived: false,
    name: "Pitch",
    wording: { [language]: "A small writing tool." },
  });
  const toefl = createEntry("certifications");
  toefl.id = "toefl";
  toefl.fields.find((field) => field.key === "title")!.wording[language] =
    "TOEFL iBT";
  toefl.fields.find((field) => field.key === "organization")!.wording[
    language
  ] = "ETS";
  toefl.fields.find((field) => field.key === "score")!.fact = "110/120";
  const english = createEntry("languages");
  english.id = "english";
  english.fields[0].wording[language] = "English";
  english.fields[1].wording[language] = "Advanced";
  english.evidence = [
    { id: "english-toefl", entryId: "toefl", archived: false },
  ];
  const sections = document.sections;
  const portuguese = language === "pt-BR";
  for (const section of sections)
    section.heading[language] = portuguese
      ? ({ projects: "Projetos", certifications: "Certificações" }[
          section.kind as string
        ] ?? "Seção")
      : section.kind[0].toUpperCase() + section.kind.slice(1);
  sections
    .find((section) => section.kind === "projects")!
    .entries.push(project);
  sections
    .find((section) => section.kind === "certifications")!
    .entries.push(toefl);
  sections.push({
    id: "languages",
    kind: "languages",
    icon: "languages",
    name: "Languages",
    heading: { [language]: language === "pt-BR" ? "Idiomas" : "Languages" },
    archived: false,
    entries: [english],
  });
  const select = (kind: string, entry: CareerEntry, extra = {}) => ({
    sectionId: sections.find((section) => section.kind === kind)!.id,
    entryIds: [entry.id],
    fieldIds: entry.fields.map((field) => field.id),
    achievementIds: entry.achievements.map((item) => item.id),
    linkIds: entry.links.map((item) => item.id),
    ...extra,
  });
  const resume: CareerResume = {
    id: "resume",
    name: "Application",
    language,
    template: "yabuki-reference@2.0.0",
    selection: [
      select("projects", project),
      select("languages", english, { evidenceIds: ["english-toefl"] }),
    ],
    profileSelection: [],
    overrides: {},
    layout: { ...document.defaults },
  };
  document.resumes.push(resume);
  return { document: validateDocument(document), project, toefl, english };
}

describe("link icons", () => {
  it.each([
    ["https://www.linkedin.com/in/ana", "linkedin"],
    ["https://LINKEDIN.com/in/ana", "linkedin"],
    ["https://github.com/ana", "github"],
    ["https://gist.github.com/ana", "github"],
    ["https://youtu.be/abc", "youtube"],
    ["https://x.com/ana", "x-twitter"],
    ["https://twitter.com/ana", "x-twitter"],
    ["https://scholar.google.com/citations?user=1", "google-scholar"],
    ["https://scholar.google.com.br/citations?user=1", "google-scholar"],
    ["https://ana.dev", "website"],
    ["https://github.com.evil.example", "website"],
    ["https://notgithub.com/ana", "website"],
    ["https://linkedin.co/in/ana", "website"],
    ["https://google.com/scholar", "website"],
    ["mailto:ana@github.com", "website"],
    ["not a url", "website"],
    ["", "website"],
  ])("detects %s as %s", (url, icon) => {
    expect(detectLinkIcon(url)).toBe(icon);
  });

  it("uses an explicit override over detection", () => {
    expect(
      resolveLinkIcon({ url: "https://github.com/ana", icon: "website" }),
    ).toBe("website");
    expect(resolveLinkIcon({ url: "https://ana.dev", icon: "medium" })).toBe(
      "medium",
    );
  });

  it("renders brand icons only while Contact icons is on", () => {
    const document = createCareerDocument();
    document.sections = [];
    document.profile.fields[0].wording["en-US"] = "Ana";
    document.profile.links.push(
      {
        id: "github",
        archived: false,
        url: "https://github.com/ana",
        label: { "en-US": "github.com/ana" },
      },
      {
        id: "site",
        archived: false,
        url: "https://linkedin.com/in/ana",
        icon: "website",
        label: {},
      },
    );
    document.resumes.push({
      id: "resume",
      name: "",
      language: "en-US",
      template: "yabuki-reference@2.0.0",
      selection: [],
      profileSelection: ["github", "site"],
      overrides: {},
      layout: { ...document.defaults, contactIcons: "on" },
    });
    const on = renderedInput(validateDocument(document), "resume");
    expect(on.settings.contactIcons).toBe("on");
    expect(on.contacts).toEqual([
      {
        kind: "link",
        text: "github.com/ana",
        url: "https://github.com/ana",
        icon: ["FontAwesome6Brands-Regular-400", 0xf09b],
      },
      // The override wins: the generic link icon, and a blank label shows the URL.
      { kind: "link", text: "", url: "https://linkedin.com/in/ana" },
    ]);
    document.resumes[0].layout.contactIcons = "off";
    expect(renderedInput(document, "resume").settings.contactIcons).toBe("off");
  });
});

describe("internal names", () => {
  it("label editor rows without reaching the PDF", () => {
    const { document } = fixture();
    const output = renderedText(document, "resume");
    expect(output).not.toContain("Demo link for product roles");
    expect(output).not.toContain("Pitch");
    expect(output).toContain("A small writing tool.");
    const rows = resumeWordingFields(document, "en-US");
    expect(rows.find((row) => row.id === "project-detail")?.shortLabel).toBe(
      "Pitch",
    );
    expect(rows.find((row) => row.id === "project-link")?.shortLabel).toBe(
      "Demo link for product roles label",
    );
  });

  it("falls back to wording and section-specific numbering", () => {
    expect(detailRowLabel("skills", {}, 1, "")).toEqual({
      title: "Skill detail 2",
      detail: "",
    });
    expect(
      detailRowLabel("experience", { name: "Launch" }, 0, "Led it"),
    ).toEqual({ title: "Launch", detail: "Led it" });
    expect(detailRowLabel("projects", {}, 0, "Built it")).toEqual({
      title: "Built it",
      detail: "",
    });
    expect(linkRowLabel({ url: "" }, 2, "")).toEqual({
      title: "Link 3",
      detail: "",
    });
    expect(
      linkRowLabel(
        { name: "Portfolio link for design roles", url: "https://a.dev" },
        0,
        "Portfolio",
      ),
    ).toEqual({
      title: "Portfolio link for design roles",
      detail: "Portfolio · https://a.dev",
    });
  });

  it("renaming keeps identities, selections, and rendered output", () => {
    const { document, project } = fixture();
    const before = renderedText(document, "resume");
    const renamed = applyScope(document, `entry/${project.id}`, {
      ...project,
      achievements: [{ ...project.achievements[0], name: "Renamed" }],
      links: [{ ...project.links[0], name: undefined }],
    });
    expect(renderedText(renamed, "resume")).toBe(before);
    expect(renamed.resumes[0].selection).toEqual(document.resumes[0].selection);
  });
});

describe("Website and entry-link duplicates", () => {
  const render = (
    url: string,
    linkSelected: boolean,
    websiteSelected = true,
  ) => {
    const { document, project } = fixture();
    const next = structuredClone(document) as CareerDocument;
    const entry = next.sections
      .flatMap((section) => section.entries)
      .find((item) => item.id === project.id)!;
    entry.links[0].url = url;
    const selection = next.resumes[0].selection[0];
    const website = entry.fields.find((field) => field.key === "url")!.id;
    if (!linkSelected) selection.linkIds = [];
    if (!websiteSelected)
      selection.fieldIds = selection.fieldIds.filter((id) => id !== website);
    return renderedText(validateDocument(next), "resume");
  };
  const hrefs = (source: string) =>
    [...source.matchAll(/"url":"([^"]*)"/g)].map((match) => match[1]);

  it("renders a shared destination once with its label", () => {
    const source = render("https://EXAMPLE.com/project", true);
    expect(hrefs(source)).toEqual(["https://EXAMPLE.com/project"]);
    expect(source).toContain('"label":"Live demo"');
  });

  it("renders whichever one is selected", () => {
    expect(hrefs(render("https://example.com/project", false))).toEqual([
      "https://example.com/project",
    ]);
    expect(hrefs(render("https://example.com/project", true, false))).toEqual([
      "https://example.com/project",
    ]);
  });

  it.each([
    "https://example.com/project/",
    "https://example.com/project?ref=cv",
    "https://example.com/project#demo",
    "https://example.com/other",
  ])("keeps both when the destination differs: %s", (url) => {
    expect(hrefs(render(url, true))).toEqual([
      "https://example.com/project",
      url,
    ]);
  });
});

describe("spoken languages and attached tests", () => {
  it("renders the language, proficiency, and attached result beneath it", () => {
    const { document } = fixture();
    const input = renderedInput(document, "resume");
    const languages = input.sections.find((section) => section.compact)!;
    expect(languages.heading.toLowerCase()).toBe("languages");
    expect(languages.entries[0]).toMatchObject({
      lead: "English",
      details: [{ text: "Advanced" }],
    });
    const notes = (resume: ReturnType<typeof renderedInput>) =>
      resume.sections
        .flatMap((section) => section.entries)
        .flatMap((entry) => entry.notes ?? [])
        .map((note) => note.map((run) => run.text).join(" · "));
    expect(notes(input)).toEqual(["TOEFL iBT · ETS · 110/120"]);
  });

  it("renders a language without proficiency or a test, and a test without a URL", () => {
    const { document, english } = fixture();
    const next = structuredClone(document) as CareerDocument;
    const entry = next.sections
      .flatMap((section) => section.entries)
      .find((item) => item.id === english.id)!;
    entry.fields[1].wording["en-US"] = "";
    next.resumes[0].selection[1].evidenceIds = [];
    const input = renderedInput(validateDocument(next), "resume");
    const languages = input.sections.find((section) => section.compact)!;
    expect(languages.entries[0]).toEqual({ lead: "English" });
    expect(JSON.stringify(input)).not.toContain("TOEFL");
  });

  it("uses Portuguese headings and wording on Portuguese resumes", () => {
    const { document } = fixture("pt-BR");
    expect(
      renderedInput(document, "resume").sections.map((section) =>
        section.heading.toLowerCase(),
      ),
    ).toContain("idiomas");
  });

  it("keeps Languages and Certifications selections independent", () => {
    const { document, toefl } = fixture();
    const certifications = document.sections.find(
      (section) => section.kind === "certifications",
    )!;
    const next = applyScope(document, "resume-content/resume", {
      selection: [
        ...document.resumes[0].selection,
        {
          sectionId: certifications.id,
          entryIds: [toefl.id],
          fieldIds: [toefl.fields.find((field) => field.key === "title")!.id],
          achievementIds: [],
          linkIds: [],
        },
      ],
      profileSelection: [],
      summaryIncluded: false,
    });
    const notes = (resume: ReturnType<typeof renderedInput>) =>
      resume.sections
        .flatMap((section) => section.entries)
        .flatMap((entry) => entry.notes ?? [])
        .map((note) => note.map((run) => run.text).join(" · "));
    const titles = (resume: ReturnType<typeof renderedInput>) =>
      resume.sections.flatMap((section) =>
        section.entries.map((entry) => entry.title),
      );
    const input = renderedInput(next, "resume");
    expect(
      input.sections.map((section) => section.heading.toLowerCase()),
    ).toContain("certifications");
    expect(titles(input)).toContain("TOEFL iBT");
    expect(notes(input)).toEqual(["TOEFL iBT · ETS · 110/120"]);
    // Removing it from Languages leaves the Certifications selection untouched.
    const withoutEvidence = applyScope(next, "resume-content/resume", {
      selection: next.resumes[0].selection.map((item) =>
        item.evidenceIds ? { ...item, evidenceIds: [] } : item,
      ),
      profileSelection: [],
      summaryIncluded: false,
    });
    const other = renderedInput(withoutEvidence, "resume");
    expect(titles(other)).toContain("TOEFL iBT");
    expect(notes(other)).toEqual([]);
  });

  it("reaches every resume after one shared edit", () => {
    const { document, toefl } = fixture();
    const edited = applyScope(document, `entry/${toefl.id}`, {
      ...toefl,
      fields: toefl.fields.map((field) =>
        field.key === "score" ? { ...field, fact: "112/120" } : field,
      ),
    });
    expect(renderedText(edited, "resume")).toContain("112/120");
  });

  it("blocks output when the attached test has no name in the resume language", () => {
    const { document, toefl } = fixture();
    const next = structuredClone(document) as CareerDocument;
    next.sections
      .flatMap((section) => section.entries)
      .find((item) => item.id === toefl.id)!
      .fields.find((field) => field.key === "title")!.wording = {};
    const issues = assessResumeOutput(validateDocument(next), "resume").issues;
    expect(issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining("attached test or certificate name"),
    ]);
  });

  it("validates attachments", () => {
    const { document, project, english } = fixture();
    const attach = (entryId: string) => {
      const next = structuredClone(document) as CareerDocument;
      next.sections
        .flatMap((section) => section.entries)
        .find((item) => item.id === english.id)!
        .evidence!.push({ id: "second", entryId, archived: false });
      return () => validateDocument(next);
    };
    expect(attach(project.id)).toThrow(/must be a certification/);
    expect(attach("toefl")).toThrow(/attached to a language once/);
    expect(attach("missing")).toThrow(/must be a certification/);
    const misplaced = structuredClone(document) as CareerDocument;
    misplaced.sections
      .flatMap((section) => section.entries)
      .find((item) => item.id === project.id)!.evidence = [
      { id: "misplaced", entryId: "toefl", archived: false },
    ];
    expect(() => validateDocument(misplaced)).toThrow(/Only language entries/);
  });

  it("detaches by archiving and blocks new selections of detached results", () => {
    const { document, english } = fixture();
    expect(() =>
      applyScope(document, `entry/${english.id}`, { ...english, evidence: [] }),
    ).toThrow(/Archive shared content/);
    const detached = applyScope(document, `entry/${english.id}`, {
      ...english,
      evidence: [{ ...english.evidence![0], archived: true }],
    });
    // Existing selections keep rendering.
    expect(renderedText(detached, "resume")).toContain("TOEFL iBT");
    const cleared = applyScope(detached, "resume-content/resume", {
      selection: detached.resumes[0].selection.map((item) => ({
        ...item,
        evidenceIds: [],
      })),
      profileSelection: [],
    });
    expect(() =>
      applyScope(cleared, "resume-content/resume", {
        selection: detached.resumes[0].selection,
        profileSelection: [],
      }),
    ).toThrow(/Archived content/);
    expect(() =>
      applyScope(document, `entry/${english.id}`, {
        ...english,
        evidence: [{ ...english.evidence![0], entryId: "other" }],
      }),
    ).toThrow(/cannot change its certification/);
  });

  it("selects active attachments when a language is first selected", () => {
    const { document, english } = fixture();
    const section = document.sections.find(
      (item) => item.kind === "languages",
    )!;
    const empty = {
      sectionId: section.id,
      entryIds: [],
      fieldIds: [],
      achievementIds: [],
      linkIds: [],
    };
    expect(
      detailsForNewEntries(section, empty, [english.id], document.sections)
        .evidenceIds,
    ).toEqual(["english-toefl"]);
    const archived = structuredClone(document.sections);
    archived
      .flatMap((item) => item.entries)
      .find((item) => item.id === "toefl")!.archived = true;
    expect(
      detailsForNewEntries(section, empty, [english.id], archived).evidenceIds,
    ).toEqual([]);
  });
});

describe("per-resume attachment details", () => {
  const attachment = "english-toefl";
  const scope = "resume-content/resume";
  const notes = (document: CareerDocument, resumeId = "resume") =>
    renderedInput(document, resumeId).sections.find(
      (section) => section.compact,
    )?.entries[0]?.notes?.[0];

  function withLinks() {
    const { document, toefl, english } = fixture();
    const owner = document.sections.find(
      ({ kind }) => kind === "certifications",
    )!;
    const record = owner.entries[0];
    record.fields.find(({ key }) => key === "issued")!.fact = "2024-04-09";
    record.fields.find(({ key }) => key === "url")!.fact =
      "https://example.com/website";
    record.links.push({
      id: "verification",
      archived: false,
      url: "https://example.com/verify",
      label: { "en-US": "Verify test" },
    });
    return {
      document: validateDocument(document),
      owner,
      record,
      english,
      toefl,
    };
  }

  it("keeps legacy defaults and resolves each resume's choices and wording independently", () => {
    const { document, record } = withLinks();
    const original = document.resumes[0];
    const other = copyResume(original);
    document.resumes.push(other);
    const issuer = record.fields.find(({ key }) => key === "organization")!;
    original.overrides[issuer.id] = "Custom issuer";
    original.overrides.verification = "Custom verification";
    expect(notes(document)?.map(({ text }) => text)).toEqual([
      "TOEFL iBT",
      "Custom issuer",
      "110/120",
      "2024-04-09",
      "https://example.com/website",
      "Custom verification",
    ]);
    const next = applyScope(document, scope, {
      selection: [
        original.selection[0],
        {
          ...original.selection[1],
          hiddenEvidenceDetails: {
            [attachment]: { organization: true, issued: true, links: true },
          },
        },
      ],
      profileSelection: [],
    });
    expect(notes(next)?.map(({ text }) => text)).toEqual([
      "TOEFL iBT",
      "110/120",
    ]);
    expect(notes(next, other.id)?.map(({ text, url }) => url ?? text)).toEqual([
      "TOEFL iBT",
      "ETS",
      "110/120",
      "2024-04-09",
      "https://example.com/website",
      "https://example.com/verify",
    ]);
    expect(next.resumes[0].overrides).toEqual(original.overrides);
  });

  it("retains omissions when hiding the attachment or language and removes them with the entry", () => {
    const { document, english } = fixture();
    const [projects, languages] = document.resumes[0].selection;
    const customized = setEvidenceDetail(languages, attachment, "score", false);
    const apply = (selection: typeof languages) =>
      applyScope(document, scope, {
        selection: [projects, selection],
        profileSelection: [],
      });
    for (const selection of [
      { ...customized, evidenceIds: [] },
      { ...customized, hiddenEntryIds: [english.id] },
      { ...customized, hidden: true },
    ]) {
      const hidden = apply(selection);
      expect(notes(hidden)).toBeUndefined();
      expect(hidden.resumes[0].selection[1].hiddenEvidenceDetails).toEqual({
        [attachment]: { score: true },
      });
    }
    expect(notes(apply(customized))?.map(({ text }) => text)).toEqual([
      "TOEFL iBT",
      "ETS",
    ]);
    const removed = apply(
      removeEntryChoices(
        { ...customized, hiddenEntryIds: [english.id] },
        english.id,
        english,
      ),
    );
    expect(removed.resumes[0].selection[1]).toMatchObject({
      entryIds: [],
      evidenceIds: [],
    });
    expect(
      removed.resumes[0].selection[1].hiddenEvidenceDetails,
    ).toBeUndefined();
  });

  it("rejects unknown, foreign, and unconfigured attachment references and empty omission records", () => {
    const { document, english, toefl } = fixture();
    const [projects, languages] = document.resumes[0].selection;
    const section = document.sections.find(({ kind }) => kind === "languages")!;
    const foreign = createEntry("languages");
    foreign.evidence = [
      { id: "another-attachment", entryId: toefl.id, archived: false },
    ];
    section.entries.push(foreign);
    for (const selection of [
      setEvidenceDetail(languages, "unknown", "score", false),
      setEvidenceDetail(languages, "another-attachment", "score", false),
      setEvidenceDetail(projects, attachment, "score", false),
      {
        ...setEvidenceDetail(languages, attachment, "score", false),
        entryIds: languages.entryIds.filter((id) => id !== english.id),
        fieldIds: [],
        evidenceIds: [],
      },
      { ...languages, hiddenEvidenceDetails: { [attachment]: {} } },
      { ...languages, hiddenEvidenceDetails: {} },
    ]) {
      expect(() =>
        applyScope(document, scope, {
          selection: [selection],
          profileSelection: [],
        }),
      ).toThrow();
    }
  });

  it("preserves a valid attachment ID that is also an object property name", () => {
    const { document } = fixture();
    const english = document.sections.find(({ kind }) => kind === "languages")!
      .entries[0];
    english.evidence![0].id = "__proto__";
    const [projects, languages] = document.resumes[0].selection;
    languages.evidenceIds = ["__proto__"];
    const customized = setEvidenceDetail(
      languages,
      "__proto__",
      "organization",
      false,
    );
    const saved = applyScope(document, scope, {
      selection: [projects, customized],
      profileSelection: [],
    });
    expect(
      Object.keys(saved.resumes[0].selection[1].hiddenEvidenceDetails!),
    ).toEqual(["__proto__"]);
    expect(notes(saved)?.map(({ text }) => text)).toEqual([
      "TOEFL iBT",
      "110/120",
    ]);
  });

  it("restores the sparse default and reports only the changed details in recovery", () => {
    const { document } = fixture();
    const baseline = readScope(document, scope);
    const [projects, languages] = document.resumes[0].selection;
    const omitIssuer = setEvidenceDetail(
      languages,
      attachment,
      "organization",
      false,
    );
    const customized = setEvidenceDetail(
      omitIssuer,
      attachment,
      "score",
      false,
    );
    const values = { selection: [projects, customized], profileSelection: [] };
    const saved = applyScope(document, scope, values);
    const reset = setEvidenceDetail(
      setEvidenceDetail(
        saved.resumes[0].selection[1],
        attachment,
        "score",
        true,
      ),
      attachment,
      "organization",
      true,
    );
    expect(reset).toEqual(languages);
    expect(reset).not.toHaveProperty("hiddenEvidenceDetails");
    expect(
      draftChanges(
        { scope, baseline, values },
        {
          language: "en-US",
          reference: (id) => (id === attachment ? "TOEFL" : "Languages"),
          evidenceOwner: () => "English",
        },
      ),
    ).toEqual(
      ["Issuer", "Score or result"].map((label) => ({
        label: `English · TOEFL · ${label}`,
        kind: "Changed",
        before: "Included",
        after: "Excluded",
      })),
    );
  });

  it("combines Wording inclusion across occurrences and compares details under the owning language", () => {
    const { document, owner, record, english } = withLinks();
    const first = document.resumes[0];
    const issuer = record.fields.find(({ key }) => key === "organization")!;
    const name = record.fields.find(({ key }) => key === "title")!;
    first.selection[1] = setEvidenceDetail(
      setEvidenceDetail(first.selection[1], attachment, "organization", false),
      attachment,
      "links",
      false,
    );
    const included = (id: string) =>
      resumeWordingGroups(document, first)
        .flatMap((group) => [
          ...group.rows,
          ...group.entries.flatMap(({ rows }) => rows),
        ])
        .find((row) => row.id === id)?.included;
    expect(included(name.id)).toBe(true);
    expect(included(issuer.id)).toBe(false);
    expect(included("verification")).toBe(false);
    const standalone = {
      sectionId: owner.id,
      entryIds: [record.id],
      fieldIds: [name.id, issuer.id],
      achievementIds: [],
      linkIds: ["verification"],
    };
    first.selection.push(standalone);
    expect(included(issuer.id)).toBe(true);
    expect(included("verification")).toBe(true);
    const other = copyResume(first);
    other.selection[1] = setEvidenceDetail(
      other.selection[1],
      attachment,
      "organization",
      true,
    );
    const groups = buildResumeComparison(document, [first, other]);
    const languageRows = groups
      .find(({ owner }) => owner === "languages")!
      .entries.find(({ id }) => id === english.id)!.rows;
    const issuerRow = languageRows.find(
      ({ id }) => id === `${attachment}:organization`,
    )!;
    expect(issuerRow.cells.map(({ included }) => included)).toEqual([
      false,
      true,
    ]);
    expect(issuerRow.changes).toEqual(["inclusion"]);
    const standaloneRow = groups
      .find(({ owner }) => owner === "certifications")!
      .entries[0].rows.find(({ id }) => id === issuer.id)!;
    expect(standaloneRow.cells.map(({ included }) => included)).toEqual([
      true,
      true,
    ]);
  });

  it("checks unsupported issuer text only where the issuer is selected for output", () => {
    const { document, owner, record } = withLinks();
    const issuer = record.fields.find(({ key }) => key === "organization")!;
    const [resume] = document.resumes;
    resume.overrides[issuer.id] = "Unsupported 🚀";
    const issues = () => assessResumeOutput(document, resume.id).issues;
    expect(issues()).toEqual([
      expect.objectContaining({
        code: "unsupported-text",
        target: expect.objectContaining({ fieldId: issuer.id }),
      }),
    ]);
    resume.selection[1] = setEvidenceDetail(
      resume.selection[1],
      attachment,
      "organization",
      false,
    );
    expect(issues()).toEqual([]);
    resume.selection.push({
      sectionId: owner.id,
      entryIds: [record.id],
      fieldIds: [issuer.id],
      achievementIds: [],
      linkIds: [],
    });
    expect(issues()).toEqual([
      expect.objectContaining({
        code: "unsupported-text",
        target: expect.objectContaining({ fieldId: issuer.id }),
      }),
    ]);
  });
});

describe("create and attach a test in one transaction", () => {
  const request = (document: CareerDocument, languageEntryId: string) => {
    const entry = createEntry("certifications");
    entry.fields.find((field) => field.key === "title")!.wording["en-US"] =
      "IELTS Academic";
    entry.fields.find((field) => field.key === "score")!.fact = "Band 8";
    return {
      languageEntryId,
      sectionId: document.sections.find(
        (section) => section.kind === "certifications",
      )!.id,
      attachmentId: crypto.randomUUID(),
      entry,
    };
  };

  it("creates, undoes, and redoes the certification and attachment together", () => {
    const { document, english } = fixture();
    const values = request(document, english.id);
    const scope = `language-evidence/${values.entry.id}`;
    expect(readScope(document, scope)).toBeNull();
    const created = applyScope(document, scope, values);
    expect(readScope(created, scope)).toEqual(values);
    const language = created.sections
      .flatMap((section) => section.entries)
      .find((item) => item.id === english.id)!;
    expect(language.evidence?.map((item) => item.entryId)).toEqual([
      "toefl",
      values.entry.id,
    ]);
    const undone = applyScope(created, scope, null);
    const archived = readScope(undone, scope) as typeof values;
    expect(archived.entry.archived).toBe(true);
    expect(
      undone.sections
        .flatMap((section) => section.entries)
        .find((item) => item.id === english.id)!
        .evidence!.find((item) => item.id === values.attachmentId)!.archived,
    ).toBe(true);
    expect(applyScope(undone, scope, values)).toEqual(created);
  });

  it("requires a saved language and an active Certifications section", () => {
    const { document } = fixture();
    expect(() =>
      applyScope(document, "language-evidence/new", {
        ...request(document, "unsaved"),
        entry: { ...createEntry("certifications"), id: "new" },
      }),
    ).toThrow(/Save the language/);
    const values = request(document, "english");
    expect(() =>
      applyScope(document, `language-evidence/${values.entry.id}`, {
        ...values,
        sectionId: document.sections.find(
          (section) => section.kind === "projects",
        )!.id,
      }),
    ).toThrow(/Certifications section/);
  });
});

describe("compatibility", () => {
  it("accepts certifications saved before Score or result existed", () => {
    const { document, toefl } = fixture();
    const next = structuredClone(document) as CareerDocument;
    const entry = next.sections
      .flatMap((section) => section.entries)
      .find((item) => item.id === toefl.id)!;
    entry.fields = entry.fields.filter((field) => field.key !== "score");
    expect(() => validateDocument(next)).not.toThrow();
    entry.fields = entry.fields.filter((field) => field.key !== "credential");
    expect(() => validateDocument(next)).toThrow(/built-in fields/);
  });

  it("round-trips names, icons, and evidence through a workspace backup", () => {
    const { document } = fixture();
    document.profile.links.push({
      id: "profile-link",
      archived: false,
      name: "Main profile",
      icon: "linkedin",
      url: "https://ana.dev",
      label: {},
    });
    const source = JSON.stringify({
      format: "verso.workspace",
      template: "yabuki-reference@2.0.0",
      schemaVersion: 2,
      exportedAt: new Date(0).toISOString(),
      workspaceId: "workspace",
      document,
    });
    const envelope = parsePortable(source, "workspace");
    if (envelope.format !== "verso.workspace") throw new Error("workspace");
    expect(envelope.document).toEqual(validateDocument(document));
  });
});

describe("Wording for attached results", () => {
  it("lists a certification shown beneath a language as included", () => {
    const { document, toefl } = fixture();
    const certifications = resumeWordingGroups(
      document,
      document.resumes[0],
    ).find((group) => group.owner === "certifications")!;
    expect(certifications.included).toBe(true);
    const entry = certifications.entries.find((item) => item.id === toefl.id)!;
    expect(entry.included).toBe(true);
    expect(entry.rows.find((row) => row.shortLabel === "Title")?.included).toBe(
      true,
    );
  });
});
