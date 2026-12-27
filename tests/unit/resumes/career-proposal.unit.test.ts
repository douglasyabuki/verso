import { expect, it } from "vitest";

import {
  type CareerImpact,
  reviewCareerImpact,
} from "@/lib/career/career-impact";
import { parseOriginalReview } from "@/lib/career/content-review";
import { applyScope, readScope } from "@/lib/career/model";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import {
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { bilingualReviewWorkspace } from "@/tests/fixtures/resume-review";
import type { CareerDocument, CareerEntry } from "@/types-and-constants/career";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

type Workspace = ReturnType<typeof bilingualReviewWorkspace>;

const scope = "entry/release_dashboard";
const link = {
  sectionId: "projects",
  entryId: "release_dashboard",
  fieldId: "release_dashboard_link",
};
const replace = (target: object, before: unknown, after: unknown) => ({
  area: "Career details",
  operation: "replace",
  target,
  before,
  after,
  reason: "Correct the shared value.",
});
const oldUrl = "https://example.org/release-dashboard";
const newUrl = "https://example.org/dashboard";
const url = replace({ ...link, property: "url" }, oldUrl, newUrl);
const label = replace(
  { ...link, property: "shared" },
  "Repository",
  "Source code",
);

function exported(
  { document, resume }: Workspace,
  edit?: (json: ReturnType<typeof exportResumeReview>) => void,
) {
  const json = exportResumeReview(
    prepareResumeReview(document, resume.id, 42)!,
    42,
    "a7k3",
    new Set(),
    true,
    true,
    "context",
    REVIEW_AREAS,
  );
  // Shared edits come only from reviews made before areas were recorded.
  delete (json.review as Partial<typeof json.review>).areas;
  edit?.(json);
  const original = parseOriginalReview(JSON.stringify(json));
  if (typeof original === "string") throw new Error(original);
  return original;
}

function review(
  { document, resume }: Workspace,
  original: ReturnType<typeof exported> | null,
  edits: unknown[],
  draft?: { scope: string; values: unknown },
) {
  const proposal = parseReviewProposal(
    JSON.stringify({
      format: "verso.review-proposal",
      schemaVersion: 1,
      resumeId: resume.id,
      language: "en-US",
      baseRevision: 42,
      reviewId: "a7k3",
      selectionContextId: "context",
      edits,
    }),
    resume.id,
  );
  if (typeof proposal === "string") throw new Error(proposal);
  return reviewProposalRows(proposal, document, resume, undefined, undefined, {
    original,
    ...(draft && {
      open: { ...draft, baseline: readScope(document, draft.scope) },
    }),
  });
}

const statuses = (rows: ReturnType<typeof review>) =>
  rows.map(({ status }) => status);
const project = (document: CareerDocument) =>
  document.sections
    .find(({ id }) => id === "projects")!
    .entries.find(({ id }) => id === "release_dashboard")!;

function impactOf(result: ReturnType<typeof reviewCareerImpact>): CareerImpact {
  if (!result || "error" in result) throw new Error(result?.error ?? "none");
  return result.impact;
}

it("matches stable IDs and the exact exported property", () => {
  const current = bilingualReviewWorkspace();
  current.document.sections[0].entries[0].fields.find(
    ({ key }) => key === "organization",
  )!.wording["en-US"] = "";
  const original = exported(current);
  const rows = review(current, original, [
    url,
    label,
    replace(
      { sectionId: "experience", fieldId: "experience" },
      "Experience",
      "Work",
    ),
    replace(
      { fieldId: "deployment_checks" },
      "Built automated deployment checks.",
      "Automated deployment checks.",
    ),
    replace({ fieldId: "northwind_start" }, "2023-04", "2023-05"),
    replace({ fieldId: "northwind_organization" }, "", "Northwind"),
    // The effective override is not the shared wording.
    replace(
      { fieldId: "deployment_checks" },
      "Automated deployment checks with GitHub Actions.",
      "Checks.",
    ),
    replace({ ...link, entryId: "northwind", property: "url" }, oldUrl, newUrl),
    replace(link, oldUrl, newUrl),
    replace({ fieldId: "northwind_start" }, "2023-04", "April"),
    replace({ fieldId: "private_project_title" }, "Private", "Public"),
    replace({ fieldId: "northwind_start" }, null, "2023-05"),
  ]);
  expect(statuses(rows)).toEqual([
    ...Array(6).fill("eligible"),
    "mismatch",
    "mismatch",
    "manual",
    "malformed",
    "manual",
    "manual",
  ]);
  expect(rows[0].location).toMatch(/Release dashboard .*Destination$/);
  expect(rows[1].location).toMatch(/Label$/);
  expect(new Set(statuses(review(current, null, [url, label])))).toEqual(
    new Set(["manual"]),
  );
});

it("keeps edits to properties the export omits manual", () => {
  const current = bilingualReviewWorkspace();
  const original = exported(current, ({ content }) => {
    for (const { entries } of content)
      for (const { links } of entries)
        for (const item of links ?? []) Reflect.deleteProperty(item, "url");
  });
  const [destination, name] = review(current, original, [url, label]);
  expect(destination).toMatchObject({
    status: "manual",
    message: "The original review does not include this property.",
  });
  expect(name.status).toBe("eligible");
});

it("follows archive and deletion rules and detects later changes", () => {
  const current = bilingualReviewWorkspace();
  const original = exported(current);
  const entry = project(current.document);
  entry.links[0].url = "https://example.org/other";
  expect(statuses(review(current, original, [url, label]))).toEqual([
    "stale",
    "eligible",
  ]);
  entry.links[0].url = newUrl;
  expect(statuses(review(current, original, [url]))).toEqual(["applied"]);
  entry.links[0].url = oldUrl;
  entry.archived = true;
  const [archived] = review(current, original, [url]);
  expect(archived.status).toBe("manual");
  expect(archived.message).toContain("is archived. Restore it");
  entry.archived = false;
  entry.links = [];
  expect(review(current, original, [url])[0]).toMatchObject({
    status: "stale",
    message: "This record was deleted.",
  });
});

it("attributes draft, proposal, and Save effects per resume and keeps overridden wording", () => {
  const current = bilingualReviewWorkspace();
  const { document } = current;
  const values = structuredClone(readScope(document, scope)) as CareerEntry;
  values.fields[0].wording["en-US"] = "Deploy dashboard";
  const rows = review(current, exported(current), [url, label], {
    scope,
    values,
  });
  expect(statuses(rows)).toEqual(["eligible", "eligible"]);
  const before = structuredClone(document);
  const result = reviewCareerImpact(document, rows, "en-US", values);
  const impact = impactOf(result);
  expect(document).toEqual(before);

  expect(impact.draft?.resumes).toMatchObject([
    {
      name: "Software Engineer",
      language: "en-US",
      items: [
        {
          kind: "text",
          before: ["Release dashboard"],
          after: ["Deploy dashboard"],
        },
      ],
    },
  ]);
  const destination = {
    kind: "destination",
    id: link.fieldId,
    before: [oldUrl],
    after: [newUrl],
  };
  const [english, portuguese] = impact.proposal.resumes;
  expect(impact.proposal.resumes).toHaveLength(2);
  expect(english.items).toHaveLength(2);
  expect(english.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining(destination),
      expect.objectContaining({
        kind: "text",
        before: ["Repository"],
        after: ["Source code"],
      }),
    ]),
  );
  expect(portuguese).toMatchObject({
    language: "pt-BR",
    items: [
      destination,
      { kind: "override", id: link.fieldId, value: "Código do painel" },
    ],
  });
  expect(impact.save.resumes[0].items).toHaveLength(3);
  expect(impact.save.resumes[1].items).toEqual(portuguese.items);

  if (!result || "error" in result) throw new Error("Expected values");
  const merged = project(applyScope(document, scope, result.values));
  expect(merged.fields[0].wording["en-US"]).toBe("Deploy dashboard");
  expect(merged.links[0]).toMatchObject({
    url: newUrl,
    label: { "en-US": "Source code", "pt-BR": "Repositório" },
  });
});

it("protects locally edited properties while leaving their neighbors available", () => {
  const current = bilingualReviewWorkspace();
  const values = structuredClone(
    readScope(current.document, scope),
  ) as CareerEntry;
  values.links[0].url = "https://example.org/local";
  const rows = review(current, exported(current), [url, label], {
    scope,
    values,
  });
  expect(statuses(rows)).toEqual(["local", "eligible"]);
  expect(rows[0].career?.draft).toBe("https://example.org/local");
});

it("reports new PDF blockers and reasons a merged draft cannot be saved", () => {
  const current = bilingualReviewWorkspace();
  const original = exported(current);
  const rows = review(current, original, [
    replace({ fieldId: "release_dashboard_title" }, "Release dashboard", ""),
  ]);
  const impact = impactOf(reviewCareerImpact(current.document, rows, "en-US"));
  expect(impact.draft).toBeNull();
  expect(impact.save.resumes).toHaveLength(1);
  expect(impact.save.resumes[0].ready).toEqual({ before: true, after: false });
  expect(impact.save.resumes[0].items).toContainEqual(
    expect.objectContaining({ kind: "issue", resolved: false }),
  );

  const values = structuredClone(
    readScope(current.document, scope),
  ) as CareerEntry;
  values.links.push({
    ...values.links[0],
    id: "new_link",
    url: "not a url",
  });
  const drafted = review(current, original, [label], { scope, values });
  expect(statuses(drafted)).toEqual(["eligible"]);
  expect(
    reviewCareerImpact(current.document, drafted, "en-US", values),
  ).toEqual({ error: expect.stringMatching(/./) });
});
