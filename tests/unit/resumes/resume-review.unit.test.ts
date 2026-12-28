import { expect, it } from "vitest";

import { createEntry } from "@/lib/career/model";
import {
  availableReviewEntries,
  exportResumeReview,
  prepareResumeReview,
  reviewRecords,
  reviewRecordsExist,
  reviewReferences,
} from "@/lib/career/resume-review";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

it("projects only ordered saved content, explicit wording sources and the opted-in profile", () => {
  const { document, resume } = resumeReviewWorkspace();
  const role = document.sections[0].entries[0];
  role.ongoing = true;
  role.archived = true;
  role.fields.find(({ key }) => key === "end")!.fact = "2026-12";
  resume.selection[0].fieldIds.push(
    role.fields.find(({ key }) => key === "end")!.id,
  );
  resume.overrides["@current-role-label"] = "Present";
  role.achievements[0].wording["pt-BR"] = "OTHER_LANGUAGE_SENTINEL";
  role.achievements[0].wording["en-US"] = [
    {
      text: "Built deployment checks",
      emphasis: true,
      bold: true,
      href: "https://example.org/checks",
    },
  ];
  resume.overrides.deployment_checks = "";
  document.profile.fields[2].fact = "+1 555 555 0134";
  document.profile.fields[3].wording["en-US"] = "CONTACT_CITY_SENTINEL";
  document.profile.links.push({
    id: "profile_link",
    archived: false,
    url: "https://example.org/private-profile",
    label: { "en-US": "CONTACT_LINK_SENTINEL" },
  });
  resume.profileSelection!.push("profile_link");
  const hidden = createEntry("experience");
  hidden.name = "HIDDEN_ENTRY_SENTINEL";
  document.sections[0].entries.push(hidden);
  resume.selection[0].entryIds.push(hidden.id);
  resume.selection[0].hiddenEntryIds = [hidden.id];
  document.resumes.push({
    ...resume,
    id: "unrelated",
    name: "OTHER_RESUME_SENTINEL",
  });
  const firstProject = document.sections[1].entries[0];
  firstProject.links.push({
    id: "archived_link",
    archived: true,
    url: "https://example.org/archived-link-sentinel",
    label: { "en-US": "Old link" },
  });
  document.sections[1].entries[1].archived = true;
  resume.selection.reverse();

  const base = prepareResumeReview(document, resume.id, 42)!;
  const chosen = new Set(["release_dashboard"]);
  const output = exportResumeReview(
    base,
    42,
    "abcd",
    chosen,
    false,
    true,
    "context",
    REVIEW_AREAS,
  );
  expect(output.resume).toMatchObject({ revision: 42, language: "en-US" });
  expect(output.content.map(({ kind }) => kind)).toEqual([
    "skills",
    "education",
    "experience",
  ]);
  expect(output.content[2].entries.map(({ entryId }) => entryId)).toEqual([
    "northwind",
  ]);
  expect(output.content[2].entries[0].achievements[0]).toMatchObject({
    id: "deployment_checks",
    shared: [
      {
        text: "Built deployment checks",
        emphasis: true,
        bold: true,
        href: "https://example.org/checks",
      },
    ],
    override: "",
    effective: "",
  });
  expect(output.content[2].entries[0].fields).toContainEqual(
    expect.objectContaining({
      id: "@current-role-label",
      effective: "Present",
    }),
  );
  expect(base.choices.map(({ entryId }) => entryId)).toEqual([
    hidden.id,
    "release_dashboard",
    "private_project",
  ]);
  expect(output.additionalCareerDetails).toMatchObject([
    {
      entryId: "release_dashboard",
      links: [{ url: "https://example.org/release-dashboard" }],
    },
  ]);
  expect(JSON.stringify(output)).not.toMatch(
    /Alex Morgan|alex\.morgan|CONTACT_|private-profile|archived-link-sentinel|OTHER_|HIDDEN_ENTRY|Private finance|2026-12|defaults/,
  );
  const optedIn = exportResumeReview(
    base,
    42,
    "abcd",
    chosen,
    true,
    true,
    "context",
    REVIEW_AREAS,
  );
  expect(JSON.stringify(optedIn.profile)).toMatch(
    /Alex Morgan.*alex\.morgan.*CONTACT_LINK_SENTINEL/,
  );
  expect(JSON.stringify(optedIn.profile)).not.toMatch(
    /555 0134|CONTACT_CITY_SENTINEL/,
  );
});

it("checks certification, entry and section references and removes deleted unselected options", () => {
  const { document, resume } = resumeReviewWorkspace();
  const certification = createEntry("certifications");
  certification.name = "Language test";
  certification.fields[0].wording["en-US"] = "Language test";
  certification.fields.find(({ key }) => key === "organization")!.wording[
    "en-US"
  ] = "OMITTED_ISSUER";
  const certifications = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  certifications.entries = [certification];
  const language = createEntry("languages");
  language.name = "English";
  language.fields[0].wording["en-US"] = "English";
  language.evidence = [
    { id: "language_test", entryId: certification.id, archived: false },
  ];
  document.sections.push({
    id: "languages",
    name: "Languages",
    kind: "languages",
    icon: "languages",
    archived: false,
    heading: { "en-US": "Languages" },
    entries: [language],
  });
  resume.selection.push({
    sectionId: "languages",
    entryIds: [language.id],
    fieldIds: [language.fields[0].id],
    achievementIds: [],
    linkIds: [],
    evidenceIds: ["language_test"],
    hiddenEvidenceDetails: { language_test: { organization: true } },
  });
  const base = prepareResumeReview(document, resume.id, 42)!;
  const chosen = new Set(["release_dashboard"]);
  const references = reviewReferences(base, chosen);
  const exported = exportResumeReview(
    base,
    42,
    "abcd",
    chosen,
    false,
    true,
    "context",
    REVIEW_AREAS,
  );
  expect(exported.content.at(-1)?.entries[0].evidence?.[0]).toMatchObject({
    entryId: certification.id,
    attachmentId: "language_test",
    sectionId: certifications.id,
  });
  expect(JSON.stringify(exported)).not.toContain("OMITTED_ISSUER");
  expect(base.choices.some(({ entryId }) => entryId === certification.id)).toBe(
    false,
  );
  for (const target of [
    certification.id,
    "northwind",
    "release_dashboard",
    "experience",
  ]) {
    const next = structuredClone(document);
    next.sections = next.sections.filter(({ id }) => id !== target);
    for (const section of next.sections)
      section.entries = section.entries.filter(({ id }) => id !== target);
    expect(reviewRecordsExist(reviewRecords(next), references), target).toBe(
      false,
    );
  }
  const next = structuredClone(document);
  next.sections[1].entries = next.sections[1].entries.filter(
    ({ id }) => id !== "private_project",
  );
  next.sections[0].entries[0].archived = true;
  const records = reviewRecords(next);
  expect(reviewRecordsExist(records, references)).toBe(true);
  expect(
    availableReviewEntries(base, records).map(({ entryId }) => entryId),
  ).toEqual(["release_dashboard", "deployment_monitor"]);
});

it("keeps a heading blocker actionable without leaking raw link or contact values", () => {
  const { document, resume } = resumeReviewWorkspace();
  document.sections[0].heading["en-US"] = "";
  document.profile.links.push({
    id: "bad_contact",
    archived: false,
    url: "https://example.org/PRIVATE CONTACT",
    label: { "en-US": "PRIVATE_LINK_LABEL" },
  });
  resume.profileSelection!.push("bad_contact");
  const base = prepareResumeReview(document, resume.id, 42)!;
  const output = exportResumeReview(
    base,
    42,
    "abcd",
    new Set(),
    false,
    false,
    "context",
    REVIEW_AREAS,
  );
  expect(output.review.pdfAvailable).toBe(false);
  expect(output.readinessIssues).toContainEqual({
    code: "missing-heading",
    label: "Experience heading",
    fieldId: "experience",
    area: "Wording",
  });
  expect(JSON.stringify(output)).not.toMatch(
    /PRIVATE|bad_contact|resume-wording\//,
  );
});
