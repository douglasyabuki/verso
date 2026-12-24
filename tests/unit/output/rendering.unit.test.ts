import { expect, it } from "vitest";

import {
  applyScope,
  createCareerDocument,
  createEntry,
} from "@/lib/career/model";
import { keepOverflowMessage, outputFingerprint } from "@/lib/career/output";
import {
  resolveResumeOutput,
  resumeUsesHanForms,
} from "@/lib/career/render-input";
import { coloredField as colored } from "@/lib/output/field-color";
import { renderedInput, renderedText } from "@/tests/support/output";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type { CareerDocument } from "@/types-and-constants/career";

const headings: Record<string, string> = {
  "en-US": "Experience",
  "pt-BR": "Experiência",
};

export function outputFixture(language = "en-US") {
  const document = createCareerDocument(language);
  document.sections = [];
  document.profile.fields[0].wording[language] = "Ana São & Silva";
  const entry = createEntry("experience");
  entry.fields[0].wording[language] = "Engineering lead";
  entry.fields[1].wording[language] = "Example";
  entry.fields[3].fact = "2024-02";
  entry.achievements.push({
    id: "achievement",
    archived: false,
    wording: { [language]: "Built secure systems · ação" },
  });
  entry.links.push({
    id: "link",
    archived: false,
    url: "https://example.com/?a=1&b=2",
    label: { [language]: "Project" },
  });
  document.sections.push({
    id: "section",
    kind: "experience",
    icon: "briefcase-business",
    name: "Work",
    heading: { [language]: headings[language] ?? "Experience" },
    archived: false,
    entries: [entry],
  });
  document.resumes.push({
    id: "resume",
    name: "Application",
    language,
    template: "yabuki-reference@2.0.0",
    selection: [
      {
        sectionId: "section",
        entryIds: [entry.id],
        fieldIds: entry.fields.map((field) => field.id),
        achievementIds: ["achievement"],
        linkIds: ["link"],
      },
    ],
    overrides: {},
    layout: { ...document.defaults },
  });
  return document;
}

const fingerprint = async (document: CareerDocument, revision: number) => {
  const resolved = resolveResumeOutput(document, "resume", revision);
  return outputFingerprint(resolved.input!, resolved.packs, rendererLock);
};

it("fingerprints case-equivalent hex colors identically on the same renderer", async () => {
  const document = outputFixture();
  const { layout } = document.resumes[0];
  layout.linkColor = "#225ea8";
  const original = await fingerprint(document, 1);
  const { input, packs } = resolveResumeOutput(document, "resume", 1);
  expect(
    await outputFingerprint(
      { ...input!, settings: { ...input!.settings, linkColor: "#225ea8" } },
      packs,
      rendererLock,
    ),
  ).toBe(original);
  layout.linkColor = "#225EA8";
  expect(await fingerprint(document, 2)).toBe(original);
  layout.linkColor = "#1E3A5F";
  expect(await fingerprint(document, 2)).not.toBe(original);
});

it("colors exactly one field's text in its own group and rejects malformed hex", () => {
  expect(colored(undefined, "Northwind")).toBe("Northwind");
  expect(colored("#1E3A5F", "Northwind")).toBe(
    String.raw`{\color[HTML]{1E3A5F}Northwind}`,
  );
  const line = ["Recife", "2021"]
    .map((text, index) => colored(index ? undefined : "#115E59", text))
    .join(" · ");
  expect(line).toBe(String.raw`{\color[HTML]{115E59}Recife} · 2021`);
  for (const hex of ["#1e3a5f", "#123", "1E3A5F", "dark-navy", "#1E3A5F}"])
    expect(() => colored(hex, "Northwind")).toThrow(/Invalid field color/);
});

it("uses effective header alignment and item gap in saved output fingerprints", async () => {
  const document = outputFixture();
  const [resume] = document.resumes;
  const [, email, phone] = document.profile.fields;
  email.fact = "ana@example.com";
  phone.fact = "+1 (202) 555-0147";
  resume.profileSelection = [email.id, phone.id];
  const original = await fingerprint(document, 1);
  resume.layout.contactAlignment = "match-name";
  resume.layout.contactItemGap = "template-default";
  expect(await fingerprint(document, 1)).toBe(original);
  resume.layout.contactAlignment = "center";
  expect(await fingerprint(document, 1)).toBe(original);
  resume.layout.headerAlignment = "right";
  const independent = await fingerprint(document, 1);
  expect(independent).not.toBe(original);
  expect(renderedInput(document, resume.id)).toMatchObject({
    settings: { headerAlignment: "right" },
    layout: { contactAlignment: "center" },
  });
  resume.layout.contactAlignment = "space-between";
  resume.layout.contactItemGap = 0;
  expect(renderedInput(document, resume.id).layout).toMatchObject({
    contactAlignment: "space-between",
    contactItemGap: 0,
  });
  expect(await fingerprint(document, 1)).not.toBe(independent);

  resume.layout.contactRows = "1";
  const singletons = await fingerprint(document, 1);
  resume.layout.contactAlignment = "match-name";
  resume.layout.contactItemGap = 12;
  expect(await fingerprint(document, 1)).toBe(singletons);
});

it("fingerprints an active project link gap and ignores gaps without effect", async () => {
  const document = outputFixture();
  const [resume] = document.resumes;
  const [section] = document.sections;
  const entry = createEntry("projects");
  const title = entry.fields.find(({ key }) => key === "title")!;
  if (title.type === "text") title.wording["en-US"] = "Atlas";
  entry.links = ["website", "github"].map((id) => ({
    id,
    archived: false,
    url: `https://example.com/${id}`,
    label: { "en-US": id },
  }));
  Object.assign(section, { kind: "projects", entries: [entry] });
  const selection = resume.selection[0];
  Object.assign(selection, {
    entryIds: [entry.id],
    fieldIds: entry.fields.map(({ id }) => id),
    achievementIds: [],
    linkIds: ["website", "github"],
  });
  const store = (current?: object, frozen?: object) => {
    resume.layout.entryLayouts = {
      version: 1,
      sections: [
        {
          sectionId: section.id,
          rule: "standard",
          defaults: "standard",
          ...(current && { linkAppearance: current }),
          ...(frozen && { defaultLinkAppearance: frozen }),
        },
      ],
      entries: [],
    };
  };
  store({ arrangement: "side-by-side" });
  const automatic = await fingerprint(document, 1);
  store({ arrangement: "side-by-side" }, { gapPt: 6 });
  expect(await fingerprint(document, 1)).toBe(automatic);
  store({ arrangement: "side-by-side", gapPt: 6 });
  expect(renderedInput(document, resume.id).sections[0].linkGapPt).toBe(6);
  expect(await fingerprint(document, 1)).not.toBe(automatic);

  store();
  const stacked = await fingerprint(document, 1);
  store({ gapPt: 6 });
  expect(await fingerprint(document, 1)).toBe(stacked);

  selection.linkIds = ["website"];
  store({ arrangement: "side-by-side" });
  const single = await fingerprint(document, 1);
  store({ arrangement: "side-by-side", gapPt: 6 });
  expect(await fingerprint(document, 1)).toBe(single);
});

it("fingerprints a bold-only change to the same saved resume on one renderer build", async () => {
  const document = outputFixture();
  const resume = document.resumes[0];
  const span = {
    text: "Cafe\u0301",
    emphasis: true,
    href: "https://example.com/",
  };
  resume.overrides.achievement = [span];
  const regular = resolveResumeOutput(document, resume.id, 1);
  resume.overrides.achievement = [{ ...span, bold: true }];
  const bold = resolveResumeOutput(document, resume.id, 1);

  expect(regular.ready && bold.ready).toBe(true);
  expect(bold.packs).toEqual(regular.packs);
  const regularWord = { ...span, text: "Café" };
  expect(regular.input?.sections[0].entries[0].achievements).toEqual([
    [regularWord],
  ]);
  expect(bold.input?.sections[0].entries[0].achievements).toEqual([
    [{ ...regularWord, bold: true }],
  ]);
  expect(
    await outputFingerprint(bold.input!, bold.packs, rendererLock),
  ).not.toBe(
    await outputFingerprint(regular.input!, regular.packs, rendererLock),
  );
});

it.each([
  ["+1 (202) 555-0147", "12025550147"],
  ["55 11.91234-5678", "5511912345678"],
  ["12025550147", "12025550147"],
])("links the formatted phone %s to WhatsApp", (phone, digits) => {
  const document = outputFixture();
  const field = document.profile.fields.find((field) => field.key === "phone")!;
  field.fact = phone;
  const [resume] = document.resumes;
  resume.profileSelection = [field.id];
  resume.layout.phoneWhatsApp = "on";
  expect(renderedInput(document, resume.id).contacts).toEqual([
    {
      kind: "phone",
      text: phone,
      url: `https://api.whatsapp.com/send?phone=${digits}`,
      icon: ["FontAwesome6Brands-Regular-400", 0xf232],
    },
  ]);
});

it.each([
  "+1 (202) 555-0147 ext. 2",
  "+1 (202) 555-0147&text=hello",
  "0012025550147",
  "+",
  "1234567890123456",
])("keeps %s as a regular phone contact", (phone) => {
  const document = outputFixture();
  const field = document.profile.fields.find((field) => field.key === "phone")!;
  field.fact = phone;
  const [resume] = document.resumes;
  resume.profileSelection = [field.id];
  resume.layout.phoneWhatsApp = "on";
  expect(renderedInput(document, resume.id).contacts).toEqual([
    { kind: "phone", text: phone },
  ]);
});

it("defaults to regular phone output and links only selected, nonempty phones", async () => {
  const document = outputFixture();
  const field = document.profile.fields.find((field) => field.key === "phone")!;
  field.fact = "+1 (202) 555-0147";
  const [resume] = document.resumes;
  resume.profileSelection = [field.id];
  const original = await fingerprint(document, 1);
  expect(renderedInput(document, resume.id).contacts).toEqual([
    { kind: "phone", text: field.fact },
  ]);
  resume.layout.phoneWhatsApp = "off";
  expect(await fingerprint(document, 1)).toBe(original);
  resume.layout.phoneWhatsApp = "on";
  expect(await fingerprint(document, 1)).not.toBe(original);
  resume.profileSelection = [];
  expect(renderedInput(document, resume.id).contacts).toEqual([]);
  resume.profileSelection = [field.id];
  field.fact = "";
  expect(renderedInput(document, resume.id).contacts).toEqual([]);
});

it("sends one contact color only when it is explicit and contacts print", async () => {
  const document = outputFixture();
  const field = document.profile.fields.find((field) => field.key === "phone")!;
  field.fact = "+1 (202) 555-0147";
  const [resume] = document.resumes;
  resume.profileSelection = [field.id];
  const original = await fingerprint(document, 1);
  resume.layout.contactColor = "template-default";
  expect(await fingerprint(document, 1)).toBe(original);
  expect(renderedInput(document, resume.id).layout).not.toHaveProperty(
    "contactColor",
  );
  resume.layout.contactColor = "#225ea8";
  const colored = await fingerprint(document, 1);
  expect(colored).not.toBe(original);
  expect(renderedInput(document, resume.id).layout.contactColor).toBe(
    "#225EA8",
  );
  resume.layout.contactColor = "#225EA8";
  expect(await fingerprint(document, 1)).toBe(colored);
  resume.layout.contactColor = "dark-navy";
  expect(renderedInput(document, resume.id).layout.contactColor).toBe(
    "#1E3A5F",
  );
  resume.profileSelection = [];
  expect(renderedInput(document, resume.id).layout).not.toHaveProperty(
    "contactColor",
  );
});

it("selected archived content and inactive language retain exactly the same output", () => {
  const document = outputFixture();
  const source = renderedText(document, "resume");
  document.sections[0].archived = true;
  document.sections[0].entries[0].archived = true;
  document.sections[0].entries[0].achievements[0].archived = true;
  document.sections[0].entries[0].links[0].archived = true;
  document.languages[0].active = false;
  expect(renderedText(document, "resume")).toBe(source);
  const input = renderedInput(document, "resume");
  expect(input.name).toBe("Ana São & Silva");
  expect(input.sections[0].entries[0].title).toBe("Engineering lead");
  expect(input.sections[0].entries[0].links).toEqual([
    { url: "https://example.com/?a=1&b=2", label: "Project" },
  ]);
});

it("resolves Portuguese output from the exact tag and never falls back to another language", () => {
  const document = outputFixture("pt-BR");
  document.resumes[0].layout.sectionCasing = "uppercase";
  const input = renderedInput(document, "resume", 3);
  expect(input.language).toBe("pt-BR");
  expect(input.direction).toBe("ltr");
  expect(input.sections[0].heading).toBe("EXPERIÊNCIA");
  expect(input.sections[0].entries[0].details).toContainEqual({
    text: "2024-02",
    direction: "ltr",
    keepTogether: true,
  });
  document.sections[0].entries[0].fields[0].wording = {
    "en-US": "English only",
  };
  const blocked = resolveResumeOutput(document, "resume", 3);
  expect(blocked.ready).toBe(false);
  expect(blocked.issues.map((issue) => issue.message).join()).toMatch(/pt-BR/);
  // Any tag renders once its wording and headings exist in that exact tag.
  document.resumes[0].language = "fr-FR";
  document.languages.push({ tag: "fr-FR", active: true });
  expect(
    resolveResumeOutput(document, "resume", 3).issues.map(
      (issue) => issue.code,
    ),
  ).toEqual([
    "missing-wording",
    "missing-heading",
    "missing-wording",
    "missing-wording",
  ]);
});

it("preserves per-resume wording through shared edits and uses career wording after removing the override", () => {
  const document = outputFixture();
  const entry = document.sections[0].entries[0];
  const title = entry.fields[0];
  document.resumes[0].overrides[title.id] = "Tailored specialist";
  document.resumes[0].overrides.achievement = "Tailored achievement";
  const updated = applyScope(document, `entry/${entry.id}`, {
    ...entry,
    fields: entry.fields.map((field) =>
      field.id === title.id
        ? { ...field, wording: { "en-US": "Updated career title" } }
        : field,
    ),
    achievements: [
      {
        ...entry.achievements[0],
        wording: { "en-US": "Updated career achievement" },
      },
    ],
  });
  const tailored = renderedText(updated, "resume", 2);
  expect(tailored).toContain("Tailored specialist");
  expect(tailored).toContain("Tailored achievement");
  expect(tailored).not.toContain("Updated career title");
  expect(tailored).not.toContain("Updated career achievement");
  delete updated.resumes[0].overrides[title.id];
  delete updated.resumes[0].overrides.achievement;
  const shared = renderedText(updated, "resume", 3);
  expect(shared).toContain("Updated career title");
  expect(shared).toContain("Updated career achievement");
  expect(document.resumes[0].overrides[title.id]).toBe("Tailored specialist");
});

it("renders selected entry order and omits unselected content without changing career order", () => {
  const document = outputFixture();
  const first = document.sections[0].entries[0];
  const second = createEntry("experience");
  second.fields[0].wording["en-US"] = "Second selected role";
  const hidden = createEntry("experience");
  hidden.fields[0].wording["en-US"] = "Unselected secret role";
  document.sections[0].entries.push(second, hidden);
  const selection = document.resumes[0].selection[0];
  selection.entryIds = [second.id, first.id];
  selection.fieldIds.push(second.fields[0].id);
  selection.achievementIds = [];
  selection.linkIds = [];
  const input = renderedInput(document, "resume");
  expect(input.sections[0].entries.map((entry) => entry.title)).toEqual([
    "Second selected role",
    "Engineering lead",
  ]);
  const source = JSON.stringify(input);
  expect(source).not.toContain("Unselected secret role");
  expect(source).not.toContain("Built secure systems");
  expect(source).not.toContain("https://example.com/");
  expect(document.sections[0].entries.map((entry) => entry.id)).toEqual([
    first.id,
    second.id,
    hidden.id,
  ]);
});

it("keeps the output fingerprint across revisions and unrelated Saves but changes it for selected output", async () => {
  const document = outputFixture();
  const first = await fingerprint(document, 1);
  expect(first).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(renderedInput(document, "resume", 9).revision).toBe(9);
  expect(await fingerprint(document, 9)).toBe(first);
  const unrelated = structuredClone(document);
  unrelated.resumes[0].name = "Internal label 🚀";
  unrelated.sections[0].icon = "rocket";
  const hidden = createEntry("experience");
  hidden.fields[0].wording["en-US"] = "Unselected role";
  unrelated.sections[0].entries.push(hidden);
  unrelated.resumes.push({
    ...structuredClone(unrelated.resumes[0]),
    id: "other",
    name: "Other application",
  });
  unrelated.resumes[1].overrides[
    unrelated.sections[0].entries[0].fields[0].id
  ] = "Other resume wording";
  expect(await fingerprint(unrelated, 4)).toBe(first);
  const wording = structuredClone(document);
  wording.resumes[0].overrides[wording.sections[0].entries[0].fields[0].id] =
    "Tailored title";
  expect(await fingerprint(wording, 1)).not.toBe(first);
  const layout = structuredClone(document);
  layout.resumes[0].layout = { ...layout.resumes[0].layout, entryGap: 9 };
  expect(await fingerprint(layout, 1)).not.toBe(first);
  // A different renderer build is different output.
  const resolved = resolveResumeOutput(document, "resume", 1);
  expect(
    await outputFingerprint(resolved.input!, resolved.packs, {
      ...rendererLock,
      version: "other",
    }),
  ).not.toBe(first);
});

it("applies Han forms only to resumes whose setting, language, or visible text needs them", () => {
  const document = outputFixture();
  const [resume] = document.resumes;
  expect(resumeUsesHanForms(document, resume)).toBe(false);
  expect(resumeUsesHanForms(document, { ...resume, language: "ja-JP" })).toBe(
    true,
  );
  expect(resumeUsesHanForms(document, { ...resume, hanForms: "tc" })).toBe(
    true,
  );
  // Wording in another language is not part of this resume's output.
  document.profile.fields[0].wording["zh-CN"] = "漢字";
  expect(resumeUsesHanForms(document, resume)).toBe(false);
  document.profile.fields[0].wording["en-US"] = "Ana 漢字";
  expect(resumeUsesHanForms(document, resume)).toBe(true);
});

it("binds the digest to selected font bytes and keeps output normalization revision independent", async () => {
  const document = outputFixture();
  document.profile.fields[0].wording["en-US"] = "Ana 漢字";
  document.resumes[0].hanForms = "tc";
  document.profile.links.push(
    {
      id: "first",
      url: "https://example.com/",
      label: { "en-US": "Visible" },
      archived: false,
    },
    {
      id: "duplicate",
      url: "https://EXAMPLE.com:443/",
      label: { "en-US": "🚀" },
      archived: false,
    },
  );
  document.resumes[0].profileSelection = ["first", "duplicate"];
  const resolved = resolveResumeOutput(document, "resume", 1);
  expect(resolved.packs).toContain("tc");
  expect(resolved.input?.contacts.map(({ text }) => text)).toEqual(["Visible"]);
  const original = await outputFingerprint(
    resolved.input!,
    resolved.packs,
    rendererLock,
  );
  const unused = structuredClone(rendererLock);
  unused.packs.sc.fontSha256 = "another unused font";
  expect(await outputFingerprint(resolved.input!, resolved.packs, unused)).toBe(
    original,
  );
  const recompressed = structuredClone(rendererLock);
  recompressed.packs.tc.sha256 = "same font, different compression";
  expect(
    await outputFingerprint(resolved.input!, resolved.packs, recompressed),
  ).toBe(original);
  const used = structuredClone(rendererLock);
  used.packs.tc.fontSha256 = "different selected font";
  expect(
    await outputFingerprint(resolved.input!, resolved.packs, used),
  ).not.toBe(original);

  document.summary.wording["en-US"] = [
    { text: "Cafe", emphasis: true, href: "" },
    { text: "\u0301", emphasis: false, href: "" },
  ];
  expect(renderedInput(document, "resume").summary?.text).toEqual([
    { text: "Café", emphasis: true, href: "" },
  ]);
});

it("names oversized kept blocks by printed label, position or section, at most three", () => {
  expect(keepOverflowMessage(undefined)).toBe("");
  expect(keepOverflowMessage([])).toBe("");
  expect(
    keepOverflowMessage([
      { section: "Experience", position: 2, entry: "Senior Engineer" },
    ]),
  ).toBe(
    "\u201cSenior Engineer\u201d in Experience is taller than one page, so it continues on the next page.",
  );
  expect(keepOverflowMessage([{ section: "Projects", position: 3 }])).toBe(
    "Entry 3 in Projects is taller than one page, so it continues on the next page.",
  );
  expect(keepOverflowMessage([{ section: "Projects" }])).toBe(
    "Projects is taller than one page, so it breaks between entries.",
  );
  expect(
    keepOverflowMessage([
      { section: "Experience", position: 1, entry: "Lead" },
      { section: "Projects" },
      { section: "Education", position: 2 },
      { section: "Languages" },
      { section: "Awards" },
    ]),
  ).toBe(
    "These are taller than one page, so they break across pages: \u201cLead\u201d in Experience, Projects, Entry 2 in Education, and 2 more.",
  );
});
