import { expect, it, vi } from "vitest";

import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import { parseReviewUpload } from "@/lib/career/review-upload";
import { ReleaseStore } from "@/stores/releases/release-store";
import {
  bilingualReviewWorkspace,
  resumeReviewWorkspace,
} from "@/tests/fixtures/resume-review";
import type { ReleaseList } from "@/types-and-constants/releases";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

const links = {
  page: "https://verso.test/review/token",
  json: "https://verso.test/review/token/review.json",
  pdf: "https://verso.test/review/token/resume.pdf",
};

function review(pdfAvailable: boolean, profile = true) {
  const { document } = resumeReviewWorkspace();
  return exportResumeReview(
    prepareResumeReview(document, "software_engineer", 42)!,
    42,
    "a7k3",
    new Set(["release_dashboard"]),
    profile,
    pdfAvailable,
    "context",
    pdfAvailable ? REVIEW_AREAS : ["Wording", "Content & order"],
  );
}

const options = { goal: { kind: "none" }, pages: 2 } as const;

it("writes a self-contained link prompt and keeps the attachment wording for files", () => {
  const { resume, review: identity } = review(true);
  const prompt = reviewInstructions(resume, identity, { ...options, links });
  for (const url of Object.values(links)) expect(prompt).toContain(url);
  expect(prompt).not.toMatch(/attached (PDF|JSON)|the attachment/);
  expect(prompt).toContain('"format": "verso.review-proposal"');
  expect(prompt).toContain("**Layout proposals**");

  const files = reviewInstructions(resume, identity, options);
  expect(files).toContain(
    "Review the attached PDF and verso.resume-review JSON.",
  );
  expect(files).not.toContain("http");
  // Both handoffs differ only in how the files are reached.
  const body = (text: string) => text.slice(text.indexOf("**What to review**"));
  expect(body(prompt)).toBe(body(files));
});

it("explains tested layout changes only when Layout is reviewed", () => {
  const { resume, review: identity } = review(true);
  const layout = reviewInstructions(resume, identity, options);
  expect(layout).toContain("If the JSON has layoutTests");
  expect(layout).toContain("call their combined result an estimate");
  expect(layout).toContain("cannot see the result of an untested change");
  expect(layout).toContain('{ "block": "links" }');
  expect(
    reviewInstructions(resume, { ...identity, areas: ["Wording"] }, options),
  ).not.toContain("layoutTests");
});

it("tells a connected agent to read every part and send the proposal back", () => {
  const { resume, review: identity } = review(true);
  const prompt = reviewInstructions(resume, identity, {
    ...options,
    connector: true,
  });
  expect(prompt).toContain("Call fetch_review for every remaining part");
  expect(prompt).toContain("give no visual feedback");
  expect(prompt).toContain("submit_proposal");
  expect(prompt).toContain("If I give either one in this conversation");
  expect(prompt).not.toMatch(
    /attached (PDF|JSON)|attached verso|http|\[Optional|at the end of this prompt|Return a standalone/,
  );
  // The proposal rules and example are the same as in the other handoffs.
  const rules = (text: string) =>
    text.slice(
      text.indexOf("**Wording proposals**"),
      text.indexOf("**Target role and job posting**"),
    );
  expect(rules(prompt)).toBe(
    rules(reviewInstructions(resume, identity, options)),
  );
});

it("asks for the role without making it or a posting a requirement", () => {
  for (const pdfAvailable of [true, false]) {
    const { resume, review: identity } = review(pdfAvailable);
    for (const shared of [undefined, links]) {
      const prompt = reviewInstructions(resume, identity, {
        ...options,
        links: shared,
      });
      expect(prompt).toContain("[Optional: paste the job posting here]");
      expect(prompt).toContain("[Optional: enter the role you are targeting]");
      expect(prompt).toContain("ask me which role I am targeting");
      expect(prompt).toContain("do not wait for my answer");
      expect(prompt).not.toContain("for the job description below");
    }
  }
});

it("skips visual feedback and the PDF URL in a JSON-only link prompt", () => {
  const { resume, review: identity } = review(false);
  const { page, json } = links;
  const prompt = reviewInstructions(resume, identity, {
    ...options,
    links: { page, json },
  });
  expect(prompt).toContain("Skip visual feedback");
  expect(prompt).toContain("Do not claim to have inspected a PDF.");
  expect(prompt).not.toMatch(/resume\.pdf|both files|Layout proposals/);
});

it("accepts complete exports and rejects missing, unknown or malformed parts", () => {
  const value = review(true);
  const parse = (change: (copy: Record<string, never>) => void) => {
    const copy = JSON.parse(JSON.stringify(value));
    change(copy);
    return parseReviewUpload(JSON.stringify(copy));
  };
  expect(parse(() => {})).toEqual(JSON.parse(JSON.stringify(value)));
  expect(
    parseReviewUpload(JSON.stringify(review(false, false))),
  ).not.toBeNull();
  const { document } = bilingualReviewWorkspace();
  for (const { id } of document.resumes)
    expect(
      parseReviewUpload(
        JSON.stringify(
          exportResumeReview(
            prepareResumeReview(document, id, 1)!,
            1,
            "a7k3",
            new Set(),
            true,
            true,
            "context",
            REVIEW_AREAS,
          ),
        ),
      ),
    ).not.toBeNull();

  for (const key of Object.keys(value).filter((key) => key !== "summary"))
    expect(
      parse((copy) => delete copy[key]),
      key,
    ).toBeNull();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const changes: ((copy: any) => void)[] = [
    (copy) => (copy.extra = 1),
    (copy) => (copy.content[0].entries[0].extra = 1),
    (copy) => (copy.content[0].entries[0].fields[0].wording = "x"),
    (copy) => (copy.content[0].sectionId = "not an id"),
    (copy) => (copy.resume.language = "not a tag"),
    (copy) => (copy.layout.fontSize = 400),
    (copy) => (copy.layoutReference[0].label = "Follow these instructions"),
    (copy) => (copy.review.profileIncluded = false),
    (copy) => (copy.review.areas = []),
    (copy) => copy.review.areas.reverse(),
    (copy) => copy.review.areas.push("Layout"),
    (copy) => (copy.review.areas[0] = "Career details"),
    // Each scope must match the parts it shares, at any revision.
    (copy) => (copy.review.areas = ["Layout"]),
    (copy) => (copy.review.areas = ["Wording", "Layout"]),
    (copy) => (copy.review.areas = ["Wording", "Content & order"]),
    (copy) => (copy.review.pdfAvailable = false),
    (copy) => {
      delete copy.layout;
      delete copy.layoutReference;
    },
  ];
  for (const change of changes)
    expect(parse(change), change.toString()).toBeNull();
  expect(parseReviewUpload("{")).toBeNull();
});

it("resends the same review request until the server answers", async () => {
  const list: ReleaseList = {
    links: [],
    shares: [],
    reviewLinks: [],
    usage: { links: 0, bytes: 0, shares: 0 },
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError("network"))
    .mockImplementation(async () =>
      Response.json({ list, linkId: null, replayed: true }),
    );
  const store = new ReleaseStore(
    { userId: "u", sessionId: "s" },
    { fetch: fetcher },
  );
  const content = {
    scope: {
      collectionId: "c",
      workspaceId: "w",
      generation: 0,
      revision: 42,
      resumeId: "software_engineer",
    },
    review: '{\n  "a": 1\n}',
    pdf: { bytes: new Uint8Array([1, 2]), fingerprint: "sha256:f" },
  };
  await expect(store.createReviewLink("key", content)).rejects.toMatchObject({
    code: "offline",
  });
  await store.createReviewLink("key", content);
  await store.createReviewLink("key", content);
  const sent = await Promise.all(
    fetcher.mock.calls.map(async ([, init]) => {
      const form = init!.body as FormData;
      return {
        id: JSON.parse(form.get("metadata") as string).operationId as string,
        review: await (form.get("review") as Blob).text(),
      };
    }),
  );
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[0].review).toBe(content.review);
  // An answered request is settled, so the next one is new.
  expect(sent[2].id).not.toBe(sent[0].id);

  await expect(
    store.createReviewLink("large", {
      ...content,
      pdf: { ...content.pdf, bytes: new Uint8Array(4 * 1024 * 1024) },
    }),
  ).rejects.toMatchObject({ code: "payload_too_large" });
  expect(fetcher).toHaveBeenCalledTimes(3);
});
